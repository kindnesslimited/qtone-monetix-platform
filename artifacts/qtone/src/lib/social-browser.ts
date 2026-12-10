export const SOCIAL_BROWSER_PROVIDERS = [
  "youtube",
  "instagram",
  "facebook",
  "tiktok",
  "x",
  "snapchat",
] as const;

export type SocialBrowserProvider = typeof SOCIAL_BROWSER_PROVIDERS[number];

const PROVIDER_HOSTS: Record<SocialBrowserProvider, ReadonlySet<string>> = {
  youtube: new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]),
  instagram: new Set(["instagram.com", "www.instagram.com"]),
  facebook: new Set(["facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com", "fb.watch"]),
  tiktok: new Set(["tiktok.com", "www.tiktok.com", "m.tiktok.com"]),
  x: new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com"]),
  snapchat: new Set(["snapchat.com", "www.snapchat.com"]),
};

const SEARCH_URLS: Partial<Record<SocialBrowserProvider, (query: string) => string>> = {
  youtube: query => `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
  instagram: query => `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(query)}`,
  facebook: query => `https://www.facebook.com/search/top/?q=${encodeURIComponent(query)}`,
  tiktok: query => `https://www.tiktok.com/search?q=${encodeURIComponent(query)}`,
  x: query => `https://x.com/search?q=${encodeURIComponent(query)}`,
};

export function validateSocialBrowserUrl(
  provider: SocialBrowserProvider,
  candidate: string,
): string | null {
  try {
    const url = new URL(candidate);
    if (
      url.protocol !== "https:"
      || url.username
      || url.password
      || url.port
      || !PROVIDER_HOSTS[provider].has(url.hostname.toLowerCase())
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function detectSocialBrowserProvider(candidate: string): SocialBrowserProvider | null {
  return SOCIAL_BROWSER_PROVIDERS.find(provider => validateSocialBrowserUrl(provider, candidate) !== null) ?? null;
}

export function socialBrowserSearchUrl(
  provider: SocialBrowserProvider,
  rawQuery: string,
): string | null {
  const trimmedQuery = rawQuery.trim();
  const isHandle = trimmedQuery.startsWith("@");
  const query = isHandle ? trimmedQuery.slice(1) : trimmedQuery;
  if (!query) return null;

  const profilePath = encodeURIComponent(query);
  const profileUrl: Record<SocialBrowserProvider, string> = {
    youtube: `https://www.youtube.com/@${profilePath}`,
    instagram: `https://www.instagram.com/${profilePath}/`,
    facebook: `https://www.facebook.com/${profilePath}`,
    tiktok: `https://www.tiktok.com/@${profilePath}`,
    x: `https://x.com/${profilePath}`,
    snapchat: `https://www.snapchat.com/add/${profilePath}`,
  };

  if (isHandle && /^[A-Za-z0-9._-]{1,80}$/.test(query)) return profileUrl[provider];
  return SEARCH_URLS[provider]?.(trimmedQuery) ?? null;
}

/**
 * Resolve a starting address or search phrase without limiting the destination
 * to social providers. The remote browser applies independent URL and network
 * safety checks before opening it.
 */
export function resolveSocialBrowserAddress(
  input: string,
  preferredProvider?: SocialBrowserProvider,
): string | null {
  const raw = input.trim();
  if (!raw) return null;

  if (raw.startsWith("@") && preferredProvider) {
    const profile = socialBrowserSearchUrl(preferredProvider, raw);
    if (profile) return profile;
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
  const looksLikeHost = /^(?:\/\/)?(?:localhost|(?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?(?:[/:?#]|$)/i.test(raw);
  const candidate = hasScheme
    ? raw
    : looksLikeHost
      ? raw.startsWith("//") ? `https:${raw}` : `https://${raw}`
      : `https://www.google.com/search?q=${encodeURIComponent(raw)}`;

  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    // QTONE is served over HTTPS; upgrade explicit HTTP input to avoid
    // browsers silently blocking it as mixed content.
    if (url.protocol === "http:") url.protocol = "https:";
    return url.toString();
  } catch {
    return null;
  }
}

export function isSocialBrowserProvider(value: string): value is SocialBrowserProvider {
  return SOCIAL_BROWSER_PROVIDERS.includes(value as SocialBrowserProvider);
}

/** Every registered channel uses Chromium, including Website and Other. */
export function resolveCreatorBrowserLink(platform: string, url: string): {
  platform: SocialBrowserProvider | "web"; url: string;
} | null {
  const address = resolveSocialBrowserAddress(url, isSocialBrowserProvider(platform) ? platform : undefined);
  return address ? { url: address, platform: detectSocialBrowserProvider(address) ?? "web" } : null;
}

/**
 * Website profiles can be shown in a sandboxed iframe only when they use a
 * public HTTPS hostname. Social platforms continue to use their provider flow.
 */
export function resolveCreatorWebsiteEmbedUrl(candidate: string): string | null {
  const address = resolveSocialBrowserAddress(candidate);
  if (!address) return null;
  try {
    const url = new URL(address);
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const isIpLiteral = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":");
    const isLocalName = hostname === "localhost"
      || hostname.endsWith(".localhost")
      || hostname.endsWith(".local")
      || hostname.endsWith(".internal")
      || hostname.endsWith(".test");
    if (url.protocol !== "https:" || !hostname.includes(".") || isIpLiteral || isLocalName) return null;
    return url.toString();
  } catch {
    return null;
  }
}
