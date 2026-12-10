import { detectSocialBrowserProvider, validateSocialBrowserUrl } from "./social-browser";
import { getQtoneSocialEmbedUrl } from "./social-embed";

export type CreatorSocialResolution =
  | { kind: "post"; platform: string; sourceUrl: string; embedUrl: string }
  | { kind: "profile"; platform: string; sourceUrl: string }
  | { kind: "unavailable"; platform: string; sourceUrl: string; reason: string }
  | { kind: "invalid"; reason: string };

/** One decision point for creator/admin-saved links. Never navigates or fetches HTML. */
export function resolveCreatorSocialContent(platform: string, candidate: string): CreatorSocialResolution {
  let url: URL;
  try { url = new URL(candidate); } catch { return { kind: "invalid", reason: "This saved link is invalid." }; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.port
    || !host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":")
    || host.endsWith(".local") || host.endsWith(".internal")) {
    return { kind: "invalid", reason: "A public HTTPS link is required." };
  }
  const detected = detectSocialBrowserProvider(url.toString());
  const known = ["youtube", "instagram", "facebook", "tiktok", "x", "snapchat"];
  if (known.includes(platform) && detected !== platform) {
    return { kind: "invalid", reason: "This link does not match its saved platform." };
  }
  const provider = detected ?? platform;
  const sourceUrl = url.toString();
  const embedUrl = getQtoneSocialEmbedUrl({ provider, sourceUrl, contentType: "video" });
  if (embedUrl) return { kind: "post", platform: provider, sourceUrl, embedUrl };
  if (detected && validateSocialBrowserUrl(detected, sourceUrl)) {
    const path = url.pathname;
    const profile = detected === "youtube" ? /^\/(?:@[\w.-]+|channel\/[\w-]+|c\/[\w.-]+|user\/[\w.-]+)\/?$/.test(path)
      : detected === "tiktok" ? /^\/@[\w.-]+\/?$/.test(path)
        : detected === "snapchat" ? /^\/(?:add\/|@)[\w.-]+\/?$/.test(path)
          : /^\/[\w.-]+\/?$/.test(path) && !/^\/(?:accounts|login|signup|explore|search|home|watch)\/?$/.test(path);
    if (profile && host !== "fb.watch") return { kind: "profile", platform: detected, sourceUrl };
  }
  return {
    kind: "unavailable", platform: provider, sourceUrl,
    reason: detected ? "This link has no supported public player. Private posts and login-only pages stay protected."
      : "This website has no supported in-app integration. Ask the creator for an official public post.",
  };
}
