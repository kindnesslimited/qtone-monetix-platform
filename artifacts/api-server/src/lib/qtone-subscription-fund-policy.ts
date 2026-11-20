export const QTONE_SUBSCRIPTION_SUPPLIER = "stripe_subscription";

export function subscriptionFundShare(netMinor: number, shareBps: number): number {
  if (!Number.isSafeInteger(netMinor) || netMinor < 0 ||
    !Number.isInteger(shareBps) || shareBps < 0 || shareBps > 10000) {
    throw new Error("Invalid net subscription contribution.");
  }
  return Number(BigInt(netMinor) * BigInt(shareBps) / 10000n);
}

export function isQtoneSubscription(metadata: Record<string, string> | null | undefined): boolean {
  return metadata?.market === "qtone" && metadata?.product === "creator_content_api_monthly" &&
    typeof metadata.creator_id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(metadata.creator_id);
}

/** Normalize Stripe's own settlement FX back to USD accounting units, never RWF. */
export function subscriptionNetUsd(grossUsdMinor: number, taxUsdMinor: number,
  settlementNetMinor: number, settlementCurrency: string, exchangeRate: number | null): number {
  if (![grossUsdMinor, taxUsdMinor, settlementNetMinor].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error("Invalid subscription net amounts.");
  }
  if (!["usd", "eur", "gbp"].includes(settlementCurrency)) {
    throw new Error("Subscription settlement currency needs reconciliation.");
  }
  if (settlementCurrency !== "usd" && (!exchangeRate || !Number.isFinite(exchangeRate) || exchangeRate <= 0)) {
    throw new Error("Stripe settlement exchange rate is required.");
  }
  const beforeTax = settlementCurrency === "usd" ? settlementNetMinor : Math.floor(settlementNetMinor / exchangeRate!);
  if (!Number.isSafeInteger(beforeTax) || beforeTax > grossUsdMinor || taxUsdMinor > grossUsdMinor) {
    throw new Error("Subscription net exceeds collected revenue.");
  }
  return Math.max(0, beforeTax - taxUsdMinor);
}
