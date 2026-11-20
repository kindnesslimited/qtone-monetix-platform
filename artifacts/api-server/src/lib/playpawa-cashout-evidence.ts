import type { BatchSnapshot } from "./cashout-batch-evidence";
import {
  classifyPlayPawaStatus, classifyPlayPawaTransfer, playPawaCollectionPayer,
  type PlayPawaCombinedPayload,
} from "./qtone-playpawa";

const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const digits = (value: unknown) => typeof value === "string" ? value.replace(/^\+/, "") : "";
const numericId = (value: unknown) => /^[1-9]\d{0,14}$/.test(String(value)) ? String(value) : null;
const ref = (value: unknown) => typeof value === "string" && value.length <= 120 ? value : null;
const record = (body: unknown) => obj(obj(body).data ?? body);

export function playPawaCreatorPayload(snapshot: BatchSnapshot): PlayPawaCombinedPayload {
  if (!/^2507[89]\d{7}$/.test(snapshot.payer) || !Number.isSafeInteger(snapshot.total) || snapshot.total < 1 ||
      snapshot.credits.length < 1 || snapshot.credits.length > 20 ||
      new Set(snapshot.credits.map(row => row.requestId)).size !== snapshot.credits.length ||
      new Set(snapshot.credits.map(row => row.key)).size !== snapshot.credits.length ||
      snapshot.credits.reduce((sum, row) => sum + row.amountMinor, 0) !== snapshot.total ||
      snapshot.credits.some(row => !/^2507\d{8}$/.test(row.payee) || row.payee === snapshot.payer ||
        !Number.isSafeInteger(row.amountMinor) || row.amountMinor < 1 || !row.key || row.key.length > 120)) {
    throw new Error("Invalid approved creator payout.");
  }
  return {
    collection: { phoneNumber: snapshot.payer, amount: snapshot.total, message: snapshot.debitKey },
    // Creator earnings are revenue share, not customer cashback.
    transfers: snapshot.credits.map(row => ({
      phoneNumber: row.payee, typeId: 1, amount: row.amountMinor, message: row.key,
    })),
  };
}

function transferInfo(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return obj(value);
  try { return obj(JSON.parse(value)); } catch { return {}; }
}

/** Match by frozen message or unambiguous recipient+amount, never response order. */
export function playPawaCreatorReferences(snapshot: BatchSnapshot, body: unknown, collectionId: string) {
  const root = record(body);
  const collection = obj(root.collection ?? root);
  const transfers = Array.isArray(root.transfers) ? root.transfers.map(obj) : [];
  if (transfers.length !== snapshot.credits.length) throw new Error("Incomplete payout transfer references.");
  const credits: NonNullable<BatchSnapshot["playpawa"]>["credits"] = {};
  const used = new Set<string>();
  for (const credit of snapshot.credits) {
    const matches = transfers.filter(row => {
      const info = transferInfo(row.transferInfo);
      return digits(obj(row.payee).payeeNumber) === credit.payee &&
        Number(row.amount) === credit.amountMinor && obj(row.type).id === 1 &&
        (info.collectionId === undefined || String(info.collectionId) === collectionId) &&
        (info.transferInfo === undefined || info.transferInfo === credit.key);
    });
    const id = matches.length === 1 ? numericId(matches[0].id) : null;
    if (!id || used.has(id)) throw new Error("Creator credit cannot be uniquely correlated.");
    used.add(id);
    credits[credit.requestId] = { id, transactionId: ref(matches[0].transactionId) };
  }
  return { collectionReference: ref(collection.transactionId), credits, hasFee: hasFees(body) };
}

function hasFees(value: unknown, depth = 0): boolean {
  if (depth > 15 || !value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, item]) =>
    /^(fee|fees|fee_amount|feeAmount|charge_percent|chargePercent|totalFee|totalFees)$/i.test(key)
      ? (item !== null && (typeof item === "object" ? hasFees(item, depth + 1) || Object.values(item).some(v => Number(v) !== 0) : !Number.isFinite(Number(item)) || Number(item) !== 0))
      : hasFees(item, depth + 1));
}

export function playPawaCreatorEvidence(snapshot: BatchSnapshot, responses: unknown[]) {
  const collection = classifyPlayPawaStatus(responses[0], snapshot.debitReference ?? "");
  const debitValid = collection.collectedAmount === snapshot.total &&
    playPawaCollectionPayer(responses[0]) === snapshot.payer &&
    !!snapshot.playpawa && collection.transactionId === snapshot.playpawa.collectionReference;
  const state = (value: string) => value === "succeeded" ? "paid" : value === "failed" ? "failed" : value === "pending" ? "pending" : "unknown";
  const credits = snapshot.credits.map(credit => {
    const saved = snapshot.playpawa?.credits[credit.requestId];
    const bodies = saved ? responses.slice(1).filter(body => numericId(record(body).id) === saved.id) : [];
    const result = saved && bodies.length === 1 ? classifyPlayPawaTransfer(bodies[0], {
      id: saved.id, transactionId: saved.transactionId, phone: credit.payee, amount: credit.amountMinor,
    }) : null;
    const info = bodies.length === 1 ? transferInfo(record(bodies[0]).transferInfo) : {};
    const linked = info.collectionId === undefined || String(info.collectionId) === snapshot.debitReference;
    return { ...credit, state: result && linked ? state(result.state) : "unknown",
      reference: saved?.transactionId ?? saved?.id ?? null };
  });
  return { debit: { state: debitValid ? state(collection.state) : "unknown", reference: collection.transactionId },
    credits, hasFee: !!snapshot.playpawa?.hasFee || responses.some(body => hasFees(body)) };
}
