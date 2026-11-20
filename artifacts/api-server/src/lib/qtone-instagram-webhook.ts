import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_PREFIX = "sha256=";

export function getInstagramWebhookVerifyToken(
  env: Record<string, string | undefined> = process.env,
): string {
  return env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim()
    || env.QTONE_INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim()
    || "";
}

function safeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, "utf8");
  const rightBytes = Buffer.from(right, "utf8");
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export function verifyInstagramHubToken(configuredToken: string, suppliedToken: string): boolean {
  if (configuredToken.length < 32 || suppliedToken.length > 512) return false;
  return safeEqual(configuredToken, suppliedToken);
}

export function verifyInstagramWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader?.startsWith(SIGNATURE_PREFIX) || !appSecret) return false;
  const supplied = signatureHeader.slice(SIGNATURE_PREFIX.length);
  if (!/^[a-f0-9]{64}$/i.test(supplied)) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  return safeEqual(expected, supplied.toLowerCase());
}

const SUPPORTED_EVENT_FIELDS = new Set([
  "comments",
  "mentions",
  "live_comments",
  "messages",
  "messaging_postbacks",
  "messaging_seen",
  "messaging_referrals",
  "messaging_optins",
  "messaging_policy_enforcement",
]);

export type InstagramWebhookSummary = {
  entryCount: number;
  eventTypeCounts: Record<string, number>;
};

export function parseInstagramWebhookSummary(rawBody: Buffer): InstagramWebhookSummary | null {
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  if (data.object !== "instagram" || !Array.isArray(data.entry) || data.entry.length > 1000) return null;

  const eventTypeCounts: Record<string, number> = {};
  const count = (field: unknown) => {
    const normalized = typeof field === "string" && SUPPORTED_EVENT_FIELDS.has(field)
      ? field
      : "other";
    eventTypeCounts[normalized] = (eventTypeCounts[normalized] ?? 0) + 1;
  };

  for (const rawEntry of data.entry) {
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) return null;
    const entry = rawEntry as Record<string, unknown>;
    if (entry.changes !== undefined) {
      if (!Array.isArray(entry.changes)) return null;
      for (const change of entry.changes) {
        if (!change || typeof change !== "object" || Array.isArray(change)) return null;
        count((change as Record<string, unknown>).field);
      }
    }
    if (entry.messaging !== undefined) {
      if (!Array.isArray(entry.messaging)) return null;
      for (const message of entry.messaging) {
        if (!message || typeof message !== "object" || Array.isArray(message)) return null;
        const event = message as Record<string, unknown>;
        const field = event.message ? "messages"
          : event.postback ? "messaging_postbacks"
            : event.read ? "messaging_seen"
              : event.referral ? "messaging_referrals"
                : event.optin ? "messaging_optins"
                  : "other";
        count(field);
      }
    }
  }

  return { entryCount: data.entry.length, eventTypeCounts };
}
