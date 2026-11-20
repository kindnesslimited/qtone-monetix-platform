const domains = [
  "instagram.com", "facebook.com", "m.facebook.com", "tiktok.com",
  "youtube.com", "youtu.be", "x.com", "twitter.com", "snapchat.com",
];

const searchUrls = {
  instagram: query => `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(query)}`,
  facebook: query => `https://www.facebook.com/search/top/?q=${encodeURIComponent(query)}`,
  tiktok: query => `https://www.tiktok.com/search?q=${encodeURIComponent(query)}`,
  youtube: query => `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
  x: query => `https://x.com/search?q=${encodeURIComponent(query)}`,
};

const profileUrls = {
  instagram: handle => `https://www.instagram.com/${encodeURIComponent(handle)}/`,
  facebook: handle => `https://www.facebook.com/${encodeURIComponent(handle)}`,
  tiktok: handle => `https://www.tiktok.com/@${encodeURIComponent(handle)}`,
  youtube: handle => `https://www.youtube.com/@${encodeURIComponent(handle)}`,
  x: handle => `https://x.com/${encodeURIComponent(handle)}`,
  snapchat: handle => `https://www.snapchat.com/add/${encodeURIComponent(handle)}`,
};

const providers = new Set(Object.keys(profileUrls));
const providerHosts = {
  instagram: ["instagram.com"],
  facebook: ["facebook.com", "fb.watch"],
  tiktok: ["tiktok.com"],
  youtube: ["youtube.com", "youtu.be"],
  x: ["x.com", "twitter.com"],
  snapchat: ["snapchat.com"],
};

export function providerForUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    return Object.entries(providerHosts).find(([, hosts]) =>
      hosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))
    )?.[0] ?? null;
  } catch { return null; }
}

export function navigationPolicy(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "blocked";
    if (url.hostname === "accounts.google.com") return "system-auth";
    return domains.some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`))
      ? "allowed" : "blocked";
  } catch { return "blocked"; }
}

export function addressDestination(value, provider = "youtube") {
  const text = value.trim();
  if (!text) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  if (navigationPolicy(candidate) === "allowed") return new URL(candidate).href;
  // A rejected address must not silently become a search query.
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) || /^[^\s/]+\.[^\s/]+/.test(text)) return null;
  const targetProvider = providers.has(provider) ? provider : "youtube";
  const handle = text.replace(/^@/, "");
  if (text.startsWith("@") && /^[A-Za-z0-9._-]{1,80}$/.test(handle)) {
    return profileUrls[targetProvider](handle);
  }
  return searchUrls[targetProvider]?.(text) ?? null;
}

export function historyAddress(value) {
  if (navigationPolicy(value) !== "allowed") return null;
  const url = new URL(value);
  if (/(login|signin|sign-in|oauth|authorize|callback|challenge|checkpoint|password|account|session)/i.test(url.pathname)) return null;
  // Retain only a validated public YouTube video ID; never OAuth codes,
  // tokens, searches, arbitrary query values, or fragments.
  const video = url.searchParams.get("v");
  const videoQuery = (url.hostname === "youtube.com" || url.hostname.endsWith(".youtube.com"))
    && url.pathname === "/watch" && video && /^[A-Za-z0-9_-]{11}$/.test(video)
    ? `?v=${video}` : "";
  return `${url.origin}${url.pathname}${videoQuery}`;
}

export function appendHistory(previous, value) {
  const safe = historyAddress(value);
  if (!safe || previous[0] === safe) return previous;
  return [safe, ...previous.filter(item => item !== safe)].slice(0, 50);
}
