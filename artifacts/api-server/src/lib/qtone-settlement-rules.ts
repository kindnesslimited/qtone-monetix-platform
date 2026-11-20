export type BeSoftSettlementStatus = "paid" | "failed" | "pending" | "processing" | null;
export type BeSoftPaymentStatus = "succeeded" | "failed" | "pending" | null;
export type QtoneUtilitySettlementState =
  | "requested"
  | "starting"
  | "awaiting_debit"
  | "processing"
  | "paid"
  | "failed"
  | "review"
  | "cancelled";

export function calculateAvailableUtilityCollections(
  confirmedCollected: number,
  paidOut: number,
  reserved: number,
): number {
  const available = confirmedCollected - paidOut - reserved;
  return Number.isFinite(available) ? Math.max(0, Math.floor(available)) : 0;
}

export function classifyBeSoftSettlement(
  paymentStatus: BeSoftPaymentStatus,
  settlementStatus: BeSoftSettlementStatus,
): Exclude<QtoneUtilitySettlementState, "requested" | "starting" | "cancelled"> {
  if (paymentStatus === "succeeded" && settlementStatus === "paid") return "paid";
  if (paymentStatus === "failed" && (!settlementStatus || settlementStatus === "failed")) return "failed";
  if (settlementStatus === "failed" && (!paymentStatus || paymentStatus === "failed")) return "failed";
  if (paymentStatus === "failed" || settlementStatus === "failed") return "review";
  if (paymentStatus === "pending" || settlementStatus === "pending") return "awaiting_debit";
  if (paymentStatus === "succeeded" || settlementStatus === "processing") return "processing";
  return "review";
}
