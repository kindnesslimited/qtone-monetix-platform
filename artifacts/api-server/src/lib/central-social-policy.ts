import type { CentralOperatorAuthorization } from "./browser-launch-ticket";

export const CENTRAL_SOCIAL_PLATFORMS = ["instagram", "facebook", "tiktok", "x"] as const;
export type CentralSocialPlatform = typeof CENTRAL_SOCIAL_PLATFORMS[number];
export const CENTRAL_SOCIAL_HOME: Record<CentralSocialPlatform, string> = {
  instagram: "https://www.instagram.com/",
  facebook: "https://www.facebook.com/",
  tiktok: "https://www.tiktok.com/",
  x: "https://x.com/",
};

/** This namespace deliberately has no product, member, account or device key.
 * Only a verified operator may acquire it. Existing personal profiles never use it. */
export function centralOperatorProfileScope(revision: string): string {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(revision)) throw new Error("Invalid central profile revision");
  return `central-social-operator-v1:${revision}`;
}

export function centralOperatorOwnerId(authorization: CentralOperatorAuthorization): string {
  return `central-admin:${authorization.administratorSessionId}`;
}

export function isCentralSocialNavigation(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    const host = url.hostname.toLowerCase();
    return ["instagram.com", "facebook.com", "tiktok.com", "x.com", "twitter.com", "accountscenter.meta.com"]
      .some(domain => host === domain || host.endsWith(`.${domain}`));
  } catch { return false; }
}

/** The address bar and popups stay restricted to social providers. Embedded
 * authentication/challenge documents are site resources, not member navigation.
 * They retain Chromium's origin/CSP protections and the DNS-pinned public-only
 * egress proxy. Applying the address-bar list to these frames breaks sign-in.
 */
export function isCentralSocialDocumentNavigation(value: string, topLevel: boolean): boolean {
  if (topLevel) return isCentralSocialNavigation(value);
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port;
  } catch { return false; }
}

/** No runtime switch or client flag can grant shared member authority. Adding an
 * enabled platform requires a reviewed privacy boundary and provider acceptance. */
export const centralSocialProviders = [
  { platform: "instagram", name: "Instagram", memberAccess: "disabled", reason: "Shared access permission and account privacy have not been verified." },
  { platform: "facebook", name: "Facebook", memberAccess: "disabled", reason: "Shared account access requires Meta permission and a verified privacy boundary." },
  { platform: "tiktok", name: "TikTok", memberAccess: "disabled", reason: "Shared authenticated member access has not been approved or verified." },
  { platform: "x", name: "X", memberAccess: "disabled", reason: "X restricts non-API website automation; shared access has not been verified." },
] as const;
