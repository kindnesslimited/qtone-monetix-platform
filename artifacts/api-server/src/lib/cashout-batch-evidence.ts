/** Reconcile provider evidence only. No network calls, debits, synthetic settlements or retries. */
export interface BatchCredit {
  requestId: string;
  amountMinor: number;
  payee: string;
  key: string;
  reference?: string | null;
}
export interface BatchSnapshot {
  /** Missing provider means a historical BeSoft approval. Never reroute it. */
  provider?: "besoft" | "playpawa";
  /** Retain original provider evidence encrypted, including incomplete mappings. */
  playpawaSubmission?: unknown;
  playpawa?: {
    collectionReference: string | null;
    credits: Record<string, { id: string; transactionId: string | null }>;
    hasFee?: boolean;
  };
  payer: string;
  debitKey: string;
  total: number;
  credits: BatchCredit[];
  debitReference?: string | null;
}
type RecordValue = Record<string, unknown>;
const object = (value: unknown): value is RecordValue => !!value && typeof value === "object" && !Array.isArray(value);
const digits = (value: unknown) => typeof value === "string" ? value.replace(/\D/g, "") : "";
const status = (value: unknown) => {
  if (typeof value !== "string") return "unknown";
  if (["success", "succeeded", "completed", "settled", "paid"].includes(value.toLowerCase())) return "paid";
  if (["failed", "rejected", "cancelled", "canceled", "expired"].includes(value.toLowerCase())) return "failed";
  if (["pending", "initiated", "processing", "queued", "created"].includes(value.toLowerCase())) return "pending";
  return "unknown";
};

export function batchEvidence(snapshot: BatchSnapshot, responses: unknown[]) {
  const records: RecordValue[] = [];
  function visit(value: unknown, depth = 0, parentKey?: string) {
    if (depth > 18 || records.length >= 5000) return;
    if (Array.isArray(value)) { value.forEach(item => visit(item, depth + 1, parentKey)); return; }
    if (!object(value)) return;
    const legKey = typeof value.idempotency_key === "string" ? value.idempotency_key : parentKey;
    records.push({ ...value, ...(legKey ? { idempotency_key: legKey } : {}) });
    Object.values(value).forEach(item => { if (item && typeof item === "object") visit(item, depth + 1, legKey); });
  }
  responses.forEach(value => visit(value));
  const hasFee = records.some(row => ["fee_amount", "charge_percent"].some(key =>
    row[key] !== undefined && (!Number.isFinite(Number(row[key])) || Number(row[key]) !== 0)));
  function leg(key: string, amount: number, phone: string, direction: "debit" | "credit", knownReference?: string | null) {
    const rows = records.filter(row =>
      (knownReference ? row.id === knownReference : row.idempotency_key === key) &&
      Number(row.amount) === amount && row.currency === "RWF" &&
      (!row.transaction_type || row.transaction_type === direction) &&
      (direction === "debit"
        ? (row.payer_identifier === undefined || digits(row.payer_identifier) === phone)
        : (row.payee_identifier === undefined || digits(row.payee_identifier) === phone)));
    const states = rows.map(row => status(row.status));
    // Conflicting records never release or settle a reservation.
    const conflicting = states.includes("paid") && states.includes("failed");
    const state = conflicting ? "unknown"
      : states.includes("paid") ? "paid" : states.includes("failed") ? "failed"
        : states.includes("pending") ? "pending" : "unknown";
    const ids = [...new Set(rows.map(row => typeof row.id === "string" ? row.id : null).filter(Boolean))];
    return { state, reference: ids.length === 1 ? ids[0] : null };
  }
  const debit = leg(snapshot.debitKey, snapshot.total, snapshot.payer, "debit", snapshot.debitReference);
  const credits = snapshot.credits.map(credit => ({
    ...credit, ...leg(credit.key, credit.amountMinor, credit.payee, "credit", credit.reference),
  }));
  return { debit, credits, hasFee };
}
