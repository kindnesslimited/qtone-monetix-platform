import { createHash, createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import https from "node:https";

export const creatorApiHash = (value: string) => createHash("sha256").update(value).digest("hex");
export function creatorApiSecret(appId: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("API signing is not configured.");
  return createHmac("sha256", secret).update(`creator-api-webhook:${appId}`).digest("hex");
}
export function newCreatorApiKey(environment: "sandbox" | "live") {
  const secret = `creator_${environment}_${randomBytes(32).toString("hex")}`;
  return { secret, keyHash: creatorApiHash(secret), prefix: secret.slice(0, environment === "sandbox" ? 24 : 21) };
}
export function validateCreatorWebsite(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port
    || isIP(url.hostname.replace(/^\[|\]$/g, "")) || !url.hostname.includes(".")
    || url.hostname === "localhost" || /\.(localhost|local|internal|test)$/.test(url.hostname)) {
    throw new Error("Use a public HTTPS website without credentials or a custom port.");
  }
  url.hash = "";
  return url.toString();
}
function publicV4(value: string) {
  const parts = value.split(".").map(Number);
  const [a, b] = parts;
  return isIP(value) === 4 && a !== 0 && a !== 10 && a !== 127 && a < 224
    && !(a === 169 && b === 254) && !(a === 172 && b >= 16 && b <= 31)
    && !(a === 192 && (b === 168 || b === 0)) && !(a === 100 && b >= 64 && b <= 127)
    && !(a === 198 && (b === 18 || b === 19 || b === 51)) && !(a === 203 && b === 0);
}
export async function deliverCreatorWebhook(urlValue: string, appId: string, event: unknown) {
  const url = new URL(validateCreatorWebsite(urlValue));
  const addresses = await lookup(url.hostname, { all: true, family: 4 });
  if (!addresses.length || addresses.some(item => !publicV4(item.address))) throw new Error("Webhook destination is not public.");
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify(event);
  const signature = createHmac("sha256", creatorApiSecret(appId)).update(`${timestamp}.${body}`).digest("hex");
  const eventId = event && typeof event === "object" && "id" in event && typeof event.id === "string" ? event.id : "";
  // Pin the validated address to prevent DNS-rebinding; HTTPS still verifies the original hostname.
  await new Promise<void>((resolve, reject) => {
    const req = https.request(url, {
      method: "POST", servername: url.hostname, family: 4,
      lookup: (_hostname, _options, callback) => callback(null, addresses[0].address, 4),
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body),
        "X-Creator-API-Timestamp": timestamp, "X-Creator-API-Signature": signature, "X-Creator-API-Event-Id": eventId },
      timeout: 8000,
    }, response => {
      response.destroy(); // The status is sufficient; never download an unbounded receiver body.
      // Never follow redirects to a private address.
      if (response.statusCode && response.statusCode >= 200 && response.statusCode < 300) resolve();
      else reject(new Error("Webhook receiver did not accept the event."));
    });
    req.on("timeout", () => req.destroy(new Error("Webhook timed out.")));
    req.on("error", reject);
    req.end(body);
  });
}
