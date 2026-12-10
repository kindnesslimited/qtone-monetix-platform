import type { UtilityPaymentCredit } from "./company-policy-model";

/** Whole-RWF payout: round cashback down, retaining the remainder in collection. */
export function monetixUtilityCredits(amount: number, payer: string, collection: string, cashbackBps = 200): UtilityPaymentCredit[] {
  if (!Number.isSafeInteger(amount) || amount < 50) {
    throw new Error("Monetix utilities require at least 50 RWF for a whole-RWF 2% cashback.");
  }
  if (![payer, collection].every(phone => /^2507\d{8}$/.test(phone))) {
    throw new Error("Rwanda Mobile Money receiving accounts are required.");
  }
  if (!Number.isSafeInteger(cashbackBps) || cashbackBps < 0 || cashbackBps > 10_000) {
    throw new Error("Cashback must be between 0% and 100% in whole basis points.");
  }
  const cashback = Number(BigInt(amount) * BigInt(cashbackBps) / 10_000n);
  return [
    { beneficiary: "cashback", phone: payer, amount: cashback, typeId: 2, message: "MONETIX utility cashback" },
    { beneficiary: "main", phone: collection, amount: amount - cashback, typeId: 1, message: "MONETIX utility collection" },
  ];
}

export type MonetixUtilitySnapshot = {
  market: "monetix"; country: "RW"; cashbackBps: number; collection: string;
  cashbackPolicyVersion?: number;
  rewardDestination?: "cashback" | "ejoheza";
  rewardReceiver?: string;
  savingsSettingsVersion?: number;
};

export type ExpectedUtilityCredit = {
  beneficiary: string;
  phone: string;
  amount: number;
  typeId: 1 | 2;
};

export type ObservedUtilityCredit = ExpectedUtilityCredit & {
  state: string;
  providerReference?: string | null;
  providerDisbursementConfirmed?: boolean;
  recipientWalletConfirmed?: boolean;
};

/** A receipt needs a separate GET-confirmed transfer and provider reference for every split leg. */
export function utilitySplitCreditsConfirmed(
  expected: ExpectedUtilityCredit[],
  observed: ObservedUtilityCredit[],
): boolean {
  if (expected.length !== observed.length) return false;
  return expected.every(leg => {
    const matches = observed.filter(proof =>
      proof.beneficiary === leg.beneficiary &&
      proof.phone === leg.phone &&
      proof.amount === leg.amount &&
      proof.typeId === leg.typeId,
    );
    return matches.length === 1 && matches[0].state === "succeeded" &&
      matches[0].providerDisbursementConfirmed === true &&
      !!matches[0].providerReference?.trim();
  });
}

/** Provider status and its reference do not independently prove the receiving wallet was credited. */
export function monetixCashbackState(
  providerTransferState: "pending" | "succeeded" | "failed" | "review" | null,
  mobileMoneyTransactionId: string | null | undefined,
  recipientWalletConfirmed = false,
): "pending" | "paid" | "review" {
  const hasNetworkReference = typeof mobileMoneyTransactionId === "string" && !!mobileMoneyTransactionId.trim();
  if (providerTransferState === "succeeded" && hasNetworkReference && recipientWalletConfirmed) return "paid";
  if (!hasNetworkReference && (providerTransferState === null || providerTransferState === "pending")) return "pending";
  return "review";
}

export function monetixCustomerCashbackEvidence(evidence: {
  amount: number;
  collectionAmount: number;
  state: "pending" | "paid" | "review";
  mobileMoneyTransactionId?: string | null;
  providerTransferState?: "pending" | "succeeded" | "failed" | "review" | null;
  rewardDestination?: "cashback" | "ejoheza";
  recipientWalletConfirmed?: boolean;
  providerDisbursementConfirmed?: boolean;
  providerTransferReference?: string | null;
} | null | undefined) {
  if (!evidence || evidence.amount <= 0) return null;
  const mobileMoneyTransactionId = evidence.mobileMoneyTransactionId?.trim() || null;
  const providerReference = evidence.providerTransferReference?.trim() || null;
  const verifiedPaid = evidence.recipientWalletConfirmed === true &&
    evidence.providerTransferState === "succeeded" && !!mobileMoneyTransactionId;
  return {
    amount: evidence.amount,
    collectionAmount: evidence.collectionAmount,
    state: verifiedPaid ? "paid" as const
      : evidence.state === "pending" && evidence.providerTransferState !== "succeeded" &&
        evidence.providerTransferState !== "failed" && evidence.providerTransferState !== "review"
        ? "pending" as const : "review" as const,
    reference: verifiedPaid ? mobileMoneyTransactionId : null,
    providerReference,
    providerDisbursementConfirmed: evidence.providerDisbursementConfirmed === true && !!providerReference,
    recipientWalletConfirmed: verifiedPaid,
    ...(evidence.rewardDestination ? { rewardDestination: evidence.rewardDestination } : {}),
  };
}
