import type { QtoneSocialLinkRecord } from "@workspace/db";

const hosts: Record<string, string[]> = {
  youtube: ["youtube.com", "youtu.be"], instagram: ["instagram.com"],
  facebook: ["facebook.com", "fb.com"], tiktok: ["tiktok.com"], x: ["x.com", "twitter.com"],
  snapchat: ["snapchat.com"], vimeo: ["vimeo.com"], dailymotion: ["dailymotion.com", "dai.ly"],
  spotify: ["open.spotify.com"], apple_music: ["music.apple.com"],
  youtube_music: ["music.youtube.com"], amazon_music: ["music.amazon.com", "music.amazon.co.uk", "music.amazon.de", "music.amazon.fr"],
  deezer: ["deezer.com"], soundcloud: ["soundcloud.com"], tidal: ["tidal.com"],
  pandora: ["pandora.com"], audiomack: ["audiomack.com"],
};

export function safeDirectoryUrl(platform: string, value: string): boolean {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    // No fetching/proxying occurs here; also reject local destinations in public links.
    if (!host.includes(".") || host === "localhost" || /^[\d.]+$/.test(host) || host.includes(":") ||
      /\.(local|internal|localhost|test|invalid)$/.test(host)) return false;
    return hosts[platform]?.some(domain => host === domain || host.endsWith(`.${domain}`)) ??
      (platform === "website" || platform === "other");
  } catch { return false; }
}

/** Profile input never controls approval. Unchanged links retain their server review. */
export function reconcileDirectoryLinks(
  previous: QtoneSocialLinkRecord[],
  incoming: Pick<QtoneSocialLinkRecord, "platform" | "url">[],
): QtoneSocialLinkRecord[] {
  return incoming.map(link => {
    const same = previous.find(old => old.platform === link.platform && old.url === link.url);
    if (same) return { platform: link.platform, url: link.url, directoryReview: same.directoryReview };
    const prior = previous.find(old => old.platform === link.platform)?.directoryReview;
    return {
      platform: link.platform, url: link.url,
      directoryReview: { status: "pending", ...(prior?.approvedUrl ? { approvedUrl: prior.approvedUrl } : {}) },
    };
  });
}

export function approvedDirectoryLinks(links: QtoneSocialLinkRecord[]) {
  return links.flatMap(link => {
    const review = link.directoryReview;
    if (review?.status === "rejected" || review?.status === "revoked") return [];
    // A provider-matching HTTPS URL is live immediately; an administrator can
    // still hide it by rejecting or revoking the entry.
    const url = safeDirectoryUrl(link.platform, link.url)
      ? link.url
      : review?.approvedUrl;
    return url && safeDirectoryUrl(link.platform, url) ? [{ platform: link.platform, url }] : [];
  });
}

/** Removal of approval must work even if a pending replacement is invalid. */
export function reviewDirectoryLink(
  link: QtoneSocialLinkRecord,
  action: "submit" | "approve" | "reject" | "revoke",
  note: string,
): QtoneSocialLinkRecord {
  if ((action === "submit" || action === "approve") && !safeDirectoryUrl(link.platform, link.url)) {
    throw new Error("Use the provider's HTTPS public link.");
  }
  const before = link.directoryReview ?? { status: "pending" as const };
  return {
    ...link,
    directoryReview: action === "submit"
      ? { ...before, status: "pending", evidence: note }
      : {
        ...before, status: action === "approve" ? "approved" : action === "reject" ? "rejected" : "revoked",
        note, reviewedAt: new Date().toISOString(),
        approvedUrl: action === "approve" ? link.url : action === "revoke" ? undefined : before.approvedUrl,
      },
  };
}
