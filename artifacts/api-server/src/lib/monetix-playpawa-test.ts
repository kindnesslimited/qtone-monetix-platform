import type { PlayPawaPaymentState, PlayPawaTransferEvidence } from "./qtone-playpawa";

export type MonetixPlayPawaTestStatus = "starting" | "awaiting_payer" | "processing" | "paid" | "failed" | "review";

export function aggregateMonetixPlayPawaTestStatus(input: {
  collection: PlayPawaPaymentState;
  collectionMatches: boolean;
  collectionPayerMatches: boolean;
  collectionTransfer: PlayPawaTransferEvidence;
  cashbackTransfer: PlayPawaTransferEvidence;
}): MonetixPlayPawaTestStatus {
  const { collection, collectionMatches, collectionPayerMatches, collectionTransfer, cashbackTransfer } = input;
  if (!collectionMatches || !collectionPayerMatches || collection === "review" ||
      collectionTransfer.state === "review" || cashbackTransfer.state === "review") return "review";
  if (collection === "failed") {
    return collectionTransfer.state === "failed" && cashbackTransfer.state === "failed" ? "failed" : "review";
  }
  if (collection === "pending") return "awaiting_payer";
  if (collectionTransfer.state === "failed" || cashbackTransfer.state === "failed") return "review";
  if (collectionTransfer.state === "succeeded" && cashbackTransfer.state === "succeeded" &&
      collectionTransfer.mobileMoneyTransactionId && cashbackTransfer.mobileMoneyTransactionId &&
      collectionTransfer.providerDisbursementConfirmed === true &&
      cashbackTransfer.providerDisbursementConfirmed === true) return "paid";
  if (collectionTransfer.state === "succeeded" && cashbackTransfer.state === "succeeded") return "review";
  return "processing";
}
