import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const cache = new Map<string, { allowed: boolean; expiresAt: number }>();
const strip = (host: string) => host.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");

export function isPublicIpAddress(raw: string): boolean {
  const ip = strip(raw), match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (match) {
    const [a, b, c, d] = match.slice(1).map(Number);
    if ([a, b, c, d].some(n => n > 255)) return false;
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254 ||
      a === 172 && b >= 16 && b <= 31 ||
      a === 192 && (b === 0 || b === 168 || b === 2 && c === 0 || b === 88 && c === 99) ||
      a === 198 && (b === 18 || b === 19 || b === 51 && c === 100) ||
      a === 203 && b === 0 && c === 113);
  }
  if (ip.includes(":")) {
    if (isIP(ip) !== 6) return false;
    const canonical = strip(new URL(`http://[${ip}]`).hostname);
    const mapped = canonical.match(/^::ffff:([a-f0-9]+):([a-f0-9]+)$/);
    if (mapped) {
      const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
      return isPublicIpAddress(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
    }
    // Only global unicast; deny transition/tunnel and documentation ranges.
    const prefix = parseInt(canonical.split(":")[0], 16);
    return prefix >= 0x2000 && prefix <= 0x3fff &&
      !/^(2002:|2001:(0:|db8:|2:|1[0-9a-f]:|2[0-9a-f]:)|3fff:)/.test(canonical);
  }
  return false;
}

export function validateRemoteBrowserAddress(raw: string): string | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const url = new URL(raw), host = strip(url.hostname);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        !host || /(?:^|\.)(localhost|local|internal|home\.arpa|test|invalid)$/.test(host)) return null;
    if (isIP(host) ? !isPublicIpAddress(host) : !host.includes(".")) return null;
    return url.toString();
  } catch { return null; }
}

export async function isSafeRemoteBrowserRequest(raw: string): Promise<boolean> {
  if (/^(blob:|data:|about:blank$)/.test(raw)) return true;
  const valid = validateRemoteBrowserAddress(raw);
  if (!valid) return false;
  const host = strip(new URL(valid).hostname);
  if (isIP(host)) return isPublicIpAddress(host);
  const saved = cache.get(host);
  if (saved && saved.expiresAt > Date.now()) return saved.allowed;
  let allowed = false;
  try {
    const addresses = await lookup(host, { all: true, verbatim: true });
    allowed = addresses.length > 0 && addresses.every(a => isPublicIpAddress(a.address));
  } catch { /* DNS failures are denied, never silently allowed. */ }
  if (cache.size > 512) cache.clear();
  cache.set(host, { allowed, expiresAt: Date.now() + (allowed ? 60_000 : 5_000) });
  return allowed;
}

export function normalizeNavigationAddress(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > 2048 || /^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//i.test(value)) return null;
  const direct = validateRemoteBrowserAddress(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  if (direct) return direct;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.includes("@") || value.includes("\\")) return null;
  return `https://www.google.com/search?q=${encodeURIComponent(value)}`;
}
