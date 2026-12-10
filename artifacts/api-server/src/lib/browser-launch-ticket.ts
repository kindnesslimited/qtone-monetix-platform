import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

/** Encrypted, first-party launch authorization, not an already-running worker.
 * Any API instance can render the viewer. Chromium starts only on the instance
 * which accepts its WebSocket, removing the need for load-balancer affinity.
 */
export interface CentralOperatorAuthorization {
  revision: string;
  administratorId: string;
  administratorSessionId: string;
}
export interface BrowserLaunchTicket {
  sessionId: string;
  ownerId: string;
  origin: string;
  market: "qtone" | "monetix";
  url: string;
  viewport: { width: number; height: number; mobile?: boolean };
  expires: number;
  centralOperator?: CentralOperatorAuthorization;
}
function key(secret = process.env.SESSION_SECRET) {
  if (!secret) throw new Error("Private browser encryption is not configured");
  return Buffer.from(hkdfSync("sha256", secret, "qtone-monetix-browser", "launch-ticket-v1", 32));
}
const equal = (a: string, b: string) => {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
export function sealBrowserLaunch(ticket: BrowserLaunchTicket, secret?: string): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(secret), iv);
  const bytes = Buffer.concat([cipher.update(JSON.stringify(ticket)), cipher.final()]);
  return `launch1.${Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString("base64url")}`;
}
export function openBrowserLaunch(value: string, sessionId: string, origin?: string, secret?: string): BrowserLaunchTicket | null {
  try {
    if (!value.startsWith("launch1.") || value.length > 3900) return null;
    const bytes = Buffer.from(value.slice(8), "base64url");
    if (bytes.length < 30) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(secret), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const ticket = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
    if (ticket.sessionId !== sessionId || (origin && ticket.origin !== origin) ||
      !Number.isFinite(ticket.expires) || ticket.expires < Date.now() ||
      typeof ticket.ownerId !== "string" || !ticket.ownerId || ticket.ownerId.length > 500 ||
      !["qtone", "monetix"].includes(ticket.market) || typeof ticket.url !== "string" || ticket.url.length > 2200 ||
      !Number.isFinite(ticket.viewport?.width) || !Number.isFinite(ticket.viewport?.height)) return null;
    const app = new URL(ticket.origin), url = new URL(ticket.url);
    if (!["http:", "https:"].includes(app.protocol) || app.origin !== ticket.origin ||
      !["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    if (ticket.centralOperator !== undefined) {
      const central = ticket.centralOperator;
      if (!central || typeof central !== "object" ||
        typeof central.revision !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(central.revision) ||
        ![central.administratorId, central.administratorSessionId].every(
          value => typeof value === "string" && value.length > 0 && value.length <= 200) ||
        ticket.ownerId !== `central-admin:${central.administratorSessionId}`) return null;
    }
    return ticket as BrowserLaunchTicket;
  } catch { return null; }
}
export function browserLaunchSocketTicket(value: string, origin: string, secret?: string, expires = Date.now() + 60_000): string {
  const signature = createHmac("sha256", key(secret)).update(`${expires}:${origin}:${value}`).digest("base64url");
  return `${expires}.${signature}`;
}
export function validBrowserLaunchSocketTicket(ticket: string, value: string, origin: string, secret?: string): boolean {
  const expires = Number(ticket.split(".")[0]);
  return Number.isSafeInteger(expires) && expires >= Date.now() && expires <= Date.now() + 65_000 &&
    equal(ticket, browserLaunchSocketTicket(value, origin, secret, expires));
}
