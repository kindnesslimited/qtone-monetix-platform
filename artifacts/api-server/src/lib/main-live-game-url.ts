import { isIP } from "node:net";

/**
 * Only accept public HTTPS hostnames for a sandboxed player frame.
 * This validates URL shape, not whether the provider permits framing.
 */
export function isSafeMainLiveGamePlayerUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      (url.port !== "" && url.port !== "443")
    ) return false;

    const hostname = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
    if (!hostname.includes(".") || isIP(hostname) !== 0) return false;
    if (/\.(localhost|local|internal|test|example|invalid)$/.test(hostname)) return false;
    return true;
  } catch {
    return false;
  }
}
