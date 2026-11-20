import { getInstagramWebhookVerifyToken } from "./qtone-instagram-webhook";

const SUPPORTED_EVENT_FIELDS = new Set([
  "account_alerts",
  "account_update",
  "messages",
  "message_template_status_update",
  "phone_number_name_update",
  "phone_number_quality_update",
  "security",
  "smb_app_state_sync",
]);

export type WhatsAppWebhookSummary = {
  entryCount: number;
  eventTypeCounts: Record<string, number>;
};

export function getWhatsAppWebhookVerifyToken(
  env: Record<string, string | undefined> = process.env,
): string {
  return env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim()
    || getInstagramWebhookVerifyToken(env)
    || "";
}

export function parseWhatsAppWebhookSummary(rawBody: Buffer): WhatsAppWebhookSummary | null {
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  if (
    data.object !== "whatsapp_business_account"
    || !Array.isArray(data.entry)
    || data.entry.length > 1000
  ) return null;

  const eventTypeCounts: Record<string, number> = {};
  for (const rawEntry of data.entry) {
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) return null;
    const entry = rawEntry as Record<string, unknown>;
    if (!Array.isArray(entry.changes) || entry.changes.length > 1000) return null;
    for (const rawChange of entry.changes) {
      if (!rawChange || typeof rawChange !== "object" || Array.isArray(rawChange)) return null;
      const field = (rawChange as Record<string, unknown>).field;
      const normalized = typeof field === "string" && SUPPORTED_EVENT_FIELDS.has(field)
        ? field
        : "other";
      eventTypeCounts[normalized] = (eventTypeCounts[normalized] ?? 0) + 1;
    }
  }

  return { entryCount: data.entry.length, eventTypeCounts };
}

export function getWhatsAppOptOutPhones(rawBody: Buffer): string[] {
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return [];
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const entries = (payload as Record<string, unknown>).entry;
  if (!Array.isArray(entries)) return [];
  const phones = new Set<string>();
  for (const rawEntry of entries) {
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) continue;
    const changes = (rawEntry as Record<string, unknown>).changes;
    if (!Array.isArray(changes)) continue;
    for (const rawChange of changes) {
      if (!rawChange || typeof rawChange !== "object" || Array.isArray(rawChange)) continue;
      const change = rawChange as Record<string, unknown>;
      if (change.field !== "messages" || !change.value || typeof change.value !== "object" || Array.isArray(change.value)) continue;
      const messages = (change.value as Record<string, unknown>).messages;
      if (!Array.isArray(messages)) continue;
      for (const rawMessage of messages) {
        if (!rawMessage || typeof rawMessage !== "object" || Array.isArray(rawMessage)) continue;
        const message = rawMessage as Record<string, unknown>;
        const text = message.text;
        const body = text && typeof text === "object" && !Array.isArray(text)
          ? (text as Record<string, unknown>).body
          : null;
        if (message.type !== "text" || typeof body !== "string" || !/^\s*(stop|unsubscribe|cancel|end|quit)(\s+all)?\s*$/i.test(body)) continue;
        if (typeof message.from !== "string") continue;
        const digits = message.from.replace(/\D/g, "");
        if (digits.length >= 8 && digits.length <= 15) phones.add(`+${digits}`);
      }
    }
  }
  return [...phones];
}
