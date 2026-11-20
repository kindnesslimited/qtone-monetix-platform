export type PublicYoutubeVideo = {
  videoId: string;
  title: string;
  description: string;
  publishedAt: Date | null;
};

type YoutubeSnippet = {
  title?: string;
  description?: string;
  publishedAt?: string;
  liveBroadcastContent?: "live" | "upcoming" | "none";
  resourceId?: { videoId?: string };
};
type YoutubeList = {
  items?: Array<{
    id?: string;
    snippet?: YoutubeSnippet;
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
    status?: { privacyStatus?: string; embeddable?: boolean };
  }>;
  nextPageToken?: string;
  error?: { errors?: Array<{ reason?: string }> };
};

const YOUTUBE_CHANNEL_ID_CACHE_MS = 24 * 60 * 60 * 1000;
const youtubeChannelIdCache = new Map<string, { id: string; expiresAt: number }>();

export function youtubeChannelFilter(channelUrl: string): Record<string, string> {
  let url: URL;
  let path: string;
  try {
    url = new URL(channelUrl);
    path = decodeURIComponent(url.pathname).replace(/\/$/, "");
  } catch {
    throw new Error("Enter a valid public YouTube channel link.");
  }
  if (url.protocol !== "https:" || !["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname) ||
      url.port || url.username || url.password) {
    throw new Error("Use an official HTTPS YouTube channel link.");
  }
  path = path.replace(/\/(?:videos|shorts|streams|featured|playlists|live)$/, "");
  const id = path.match(/^\/channel\/(UC[\w-]{22})$/)?.[1];
  if (id) return { id };
  const handle = path.match(/^\/@([^/\s]{1,100})$/)?.[1];
  if (handle) return { forHandle: `@${handle}` };
  const username = path.match(/^\/user\/([\w.-]{1,100})$/)?.[1];
  if (username) return { forUsername: username };
  throw new Error("Use the channel's /@handle or /channel/UC… link, not a video or legacy /c/ link. No Google sign-in is needed.");
}

async function youtubeList(
  resource: "channels" | "playlistItems" | "videos",
  params: Record<string, string>,
  apiKey: string,
): Promise<YoutubeList> {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${resource}`);
  url.search = new URLSearchParams(params).toString();
  let response: Response;
  try {
    // A platform-owned key reads public metadata only. No creator token, cookies, or email.
    response = await fetch(url, {
      headers: { "X-Goog-Api-Key": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
  } catch {
    throw new Error("YouTube is temporarily unavailable. Retry the public import; existing posts are kept.");
  }
  let data: YoutubeList;
  try { data = await response.json() as YoutubeList; }
  catch { throw new Error("YouTube returned an unreadable response. Retry the public import."); }
  if (!response.ok || data.error) {
    const reasons = data.error?.errors?.map(error => error.reason) ?? [];
    if (reasons.some(reason => ["quotaExceeded", "dailyLimitExceeded"].includes(reason ?? ""))) {
      throw new Error("QTONE's YouTube API quota has been reached. Already imported videos stay available. Retry when the quota resets.");
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new Error("QTONE's public YouTube API access was rejected. An administrator must check the API key, its restrictions, and that YouTube Data API v3 is enabled. Creator Google login is not required.");
    }
    throw new Error("YouTube could not read this public channel. Already imported videos are kept; retry later.");
  }
  if (!Array.isArray(data.items)) throw new Error("YouTube did not return a valid public video list.");
  return data;
}

/** Walk the official uploads playlist, one bounded page at a time; never fetch video files. */
export async function* publicYoutubePages(channelUrl: string, apiKey: string) {
  const filter = youtubeChannelFilter(channelUrl);
  if (!apiKey) throw new Error("An administrator must configure QTONE's YouTube Data API key for public imports. Creators do not need to sign in to Google.");
  const channels = await youtubeList("channels", { part: "snippet,contentDetails", ...filter }, apiKey);
  const channel = channels.items?.[0];
  const playlistId = channel?.contentDetails?.relatedPlaylists?.uploads;
  if (!channel || !playlistId) throw new Error("This public YouTube channel was not found or has no uploads playlist.");
  const channelTitle = channel.snippet?.title?.slice(0, 180) || "YouTube channel";
  const seenPages = new Set<string>();
  const seenVideos = new Set<string>();
  let pageToken = "";
  do {
    if (seenPages.has(pageToken)) throw new Error("YouTube repeated a video page. Already imported posts are kept; retry later.");
    seenPages.add(pageToken);
    const page = await youtubeList("playlistItems", {
      part: "snippet", playlistId, maxResults: "50", ...(pageToken ? { pageToken } : {}),
    }, apiKey);
    const ids = [...new Set((page.items ?? []).map(item => item.snippet?.resourceId?.videoId)
      .filter((id): id is string => Boolean(id && /^[\w-]{11}$/.test(id) && !seenVideos.has(id))))];
    const entries: PublicYoutubeVideo[] = [];
    if (ids.length) {
      const videos = await youtubeList("videos", { part: "snippet,status", id: ids.join(",") }, apiKey);
      for (const video of videos.items ?? []) {
        if (!video.id || !ids.includes(video.id) || seenVideos.has(video.id) || !video.snippet?.title ||
            video.status?.privacyStatus !== "public" || video.status.embeddable !== true) continue;
        seenVideos.add(video.id);
        const published = new Date(video.snippet.publishedAt ?? "");
        entries.push({
          videoId: video.id, title: video.snippet.title.slice(0, 180),
          description: (video.snippet.description ?? "").slice(0, 5000),
          publishedAt: Number.isFinite(published.getTime()) ? published : null,
        });
      }
    }
    yield { channelTitle, entries };
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
}

/**
 * Check known, public live video IDs in one quota-light videos.list request.
 * A creator adds the scheduled/current URL once; QTONE then detects start/end
 * without requiring that creator to sign in to Google.
 */
export async function publicYoutubeLiveStatuses(
  videoIds: string[],
  apiKey: string,
): Promise<Map<string, "live" | "monitoring" | "ended">> {
  const ids = [...new Set(videoIds.filter((id) => /^[\w-]{11}$/.test(id)))].slice(0, 50);
  if (!ids.length) return new Map();
  if (!apiKey) throw new Error("QTONE's YouTube Data API key is not configured.");
  const result = await youtubeList("videos", { part: "snippet,status", id: ids.join(",") }, apiKey);
  const byId = new Map((result.items ?? []).flatMap((item) => item.id ? [[item.id, item] as const] : []));
  return new Map(ids.map((id) => {
    const video = byId.get(id);
    const isPlayablePublicVideo = video?.status?.privacyStatus === "public" && video.status.embeddable === true;
    const state = !isPlayablePublicVideo
      ? "ended"
      : video?.snippet?.liveBroadcastContent === "live"
        ? "live"
        : video?.snippet?.liveBroadcastContent === "upcoming"
          ? "monitoring"
          : "ended";
    return [id, state];
  }));
}

export type PublicYoutubeLiveVideo = {
  videoId: string;
  title: string;
  status: "live" | "monitoring" | "ended";
};

/** Read the channel's recent public feed, then resolve those IDs through videos.list. */
export async function publicYoutubeChannelVideoIds(
  channelUrl: string,
  apiKey: string,
  maxResults = 5,
): Promise<string[]> {
  if (!apiKey) throw new Error("QTONE's YouTube Data API key is not configured.");
  const normalizedUrl = channelUrl.trim();
  let channelId = youtubeChannelIdCache.get(normalizedUrl);
  if (!channelId || channelId.expiresAt <= Date.now()) {
    const filter = youtubeChannelFilter(normalizedUrl);
    const result = await youtubeList("channels", { part: "snippet", ...filter }, apiKey);
    const resolvedId = result.items?.[0]?.id;
    if (!resolvedId || !/^UC[\w-]{22}$/.test(resolvedId)) {
      throw new Error("QTONE could not resolve this public YouTube channel.");
    }
    channelId = { id: resolvedId, expiresAt: Date.now() + YOUTUBE_CHANNEL_ID_CACHE_MS };
    youtubeChannelIdCache.set(normalizedUrl, channelId);
  }

  let response: Response;
  try {
    const feedUrl = new URL("https://www.youtube.com/feeds/videos.xml");
    feedUrl.searchParams.set("channel_id", channelId.id);
    response = await fetch(feedUrl, {
      headers: { Accept: "application/atom+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
  } catch {
    throw new Error("YouTube's public channel feed is temporarily unavailable.");
  }
  if (!response.ok) throw new Error("YouTube's public channel feed could not be read.");
  const xml = await response.text();
  const limit = Math.max(1, Math.min(10, Math.floor(maxResults)));
  const ids = [...xml.matchAll(/<yt:videoId>([\w-]{11})<\/yt:videoId>/g)]
    .map(match => match[1])
    .filter((id): id is string => Boolean(id));
  return [...new Set(ids)].slice(0, limit);
}

/** Check up to 50 recent public video IDs in one quota-light videos.list request. */
export async function publicYoutubeLiveVideoDetails(
  videoIds: string[],
  apiKey: string,
): Promise<Map<string, PublicYoutubeLiveVideo>> {
  const ids = [...new Set(videoIds.filter(id => /^[\w-]{11}$/.test(id)))].slice(0, 50);
  if (!ids.length) return new Map();
  if (!apiKey) throw new Error("QTONE's YouTube Data API key is not configured.");
  const result = await youtubeList("videos", { part: "snippet,status", id: ids.join(",") }, apiKey);
  return new Map((result.items ?? []).flatMap(item => {
    if (!item.id || !ids.includes(item.id) || item.status?.privacyStatus !== "public" || item.status.embeddable !== true) {
      return [];
    }
    const liveBroadcastContent = item.snippet?.liveBroadcastContent;
    const status: PublicYoutubeLiveVideo["status"] = liveBroadcastContent === "live"
      ? "live"
      : liveBroadcastContent === "upcoming"
        ? "monitoring"
        : "ended";
    return [[item.id, {
      videoId: item.id,
      title: item.snippet?.title?.slice(0, 180) || "YouTube live broadcast",
      status,
    }] as const];
  }));
}
