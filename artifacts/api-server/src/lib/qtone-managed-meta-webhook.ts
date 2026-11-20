const SUPPORTED_EVENT_FIELDS = new Set(["migration_expire_time"]);

export type ManagedMetaWebhookSummary = {
  entryCount: number;
  eventTypeCounts: Record<string, number>;
};

export function parseManagedMetaWebhookSummary(rawBody: Buffer): ManagedMetaWebhookSummary | null {
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  if (
    data.object !== "managed_meta_account"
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
