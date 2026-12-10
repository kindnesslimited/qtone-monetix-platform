const EMBED_HOSTS = new Set([
  "www.youtube-nocookie.com",
  "www.youtube.com",
  "youtube.com",
  "www.instagram.com",
  "instagram.com",
  "www.tiktok.com",
  "tiktok.com",
  "www.facebook.com",
  "facebook.com",
  "platform.twitter.com",
  "www.snapchat.com",
  "snapchat.com",
]);

const SOURCE_HOSTS: Record<string, Set<string>> = {
  youtube: new Set(["youtube.com", "youtu.be"]),
  instagram: new Set(["instagram.com"]),
  tiktok: new Set(["tiktok.com"]),
  facebook: new Set(["facebook.com", "fb.watch", "m.facebook.com", "web.facebook.com"]),
  x: new Set(["x.com", "twitter.com"]),
  snapchat: new Set(["snapchat.com"]),
};

function parseHttpsUrl(value: string | null | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

function validatedEmbedUrl(value: string | null | undefined): string | null {
  const url = parseHttpsUrl(value);
  if (!url || !EMBED_HOSTS.has(url.hostname.toLowerCase())) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (["youtube.com", "youtube-nocookie.com"].includes(host) && !/^\/embed\/[\w-]{6,20}$/.test(url.pathname)) return null;
  if (host === "tiktok.com" && !/^\/embed\/v2\/\d+$/.test(url.pathname)) return null;
  if (host === "facebook.com") {
    if (!/^\/plugins\/(?:video|post)\.php$/.test(url.pathname)) return null;
    const source = parseHttpsUrl(url.searchParams.get("href"));
    if (!source || !SOURCE_HOSTS.facebook.has(source.hostname.toLowerCase().replace(/^www\./, ""))) return null;
  }
  if (host === "platform.twitter.com" && (url.pathname !== "/embed/Tweet.html" || !/^\d+$/.test(url.searchParams.get("id") ?? ""))) return null;
  if (host === "instagram.com" && !/^\/(?:p|reel|tv)\/[\w-]+\/embed\/?$/.test(url.pathname)) {
    return null;
  }
  if (host === "snapchat.com" && !/^\/spotlight\/[A-Za-z0-9_-]+\/embed\/?$/.test(url.pathname)) return null;
  return url.toString();
}

export function getQtoneSocialEmbedUrl({
  provider,
  embedUrl,
  sourceUrl,
  contentType,
}: {
  provider?: string | null;
  embedUrl?: string | null;
  sourceUrl?: string | null;
  contentType: string;
}): string | null {
  const savedEmbed = validatedEmbedUrl(embedUrl);
  if (savedEmbed) return savedEmbed;

  const source = parseHttpsUrl(sourceUrl);
  if (!source) return null;
  const host = source.hostname.toLowerCase().replace(/^www\./, "");
  const expectedHosts = provider ? SOURCE_HOSTS[provider] : undefined;
  if (expectedHosts && !expectedHosts.has(host)) return null;
  const pathParts = source.pathname.split("/").filter(Boolean);

  if (provider === "youtube" || host === "youtube.com" || host === "youtu.be") {
    const videoId = host === "youtu.be"
      ? pathParts[0]
      : source.searchParams.get("v") ??
        source.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
    return videoId && /^[\w-]{6,20}$/.test(videoId)
      ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0&playsinline=1`
      : null;
  }

  if (provider === "instagram" || host === "instagram.com") {
    const post = source.pathname.match(/^\/(p|reel|tv)\/([^/]+)/);
    return post
      ? `https://www.instagram.com/${post[1]}/${encodeURIComponent(post[2])}/embed/`
      : null;
  }

  if (provider === "tiktok" || host === "tiktok.com") {
    const videoId = source.pathname.match(/\/video\/(\d+)/)?.[1];
    return videoId ? `https://www.tiktok.com/embed/v2/${videoId}` : null;
  }

  if (provider === "facebook" || host === "facebook.com") {
    const isPost = /^\/[^/]+\/(?:posts|videos)\/[\w.-]+/.test(source.pathname)
      || /^\/(?:reel|videos)\/\d+/.test(source.pathname)
      || (/^\/(?:watch\/?|permalink\.php|story\.php|photo\.php)$/.test(source.pathname)
        && ["v", "story_fbid", "fbid"].some(key => /^\d+$/.test(source.searchParams.get(key) ?? "")));
    if (!isPost) return null;
    const isVideo = contentType === "video" || contentType === "short_video";
    const plugin = new URL(`https://www.facebook.com/plugins/${isVideo ? "video" : "post"}.php`);
    plugin.searchParams.set("href", source.toString());
    if (isVideo) plugin.searchParams.set("show_text", "false");
    return plugin.toString();
  }

  if (["x.com", "twitter.com"].includes(host)) {
    const postId = source.pathname.match(/^\/(?:[A-Za-z0-9_]+\/status|i\/web\/status)\/(\d+)\/?$/)?.[1];
    return postId ? `https://platform.twitter.com/embed/Tweet.html?id=${postId}&dnt=true` : null;
  }

  if (provider === "snapchat" || host === "snapchat.com") {
    const spotlightId = source.pathname.match(/^\/spotlight\/([A-Za-z0-9_-]+)\/?$/)?.[1];
    return spotlightId ? `https://www.snapchat.com/spotlight/${encodeURIComponent(spotlightId)}/embed` : null;
  }

  return null;
}
