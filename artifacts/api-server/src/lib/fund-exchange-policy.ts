export const RESERVED_EXCHANGE_STATES = ["requested", "approved", "completed"] as const;
export function currencyDigits(currency: string): number {
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Use an ISO currency code.");
  // Existing Mobile Money and reward ledgers use whole Tanzanian shillings.
  if (currency === "TZS") return 0;
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits!;
}
export function exchangeAmount(sourceMinor: number, feeMinor: number, source: string, target: string, rate: string,
  sourceExponent = currencyDigits(source), targetExponent = currencyDigits(target)) {
  if (!Number.isSafeInteger(sourceMinor) || sourceMinor < 1 || !Number.isSafeInteger(feeMinor) ||
    feeMinor < 0 || feeMinor >= sourceMinor || source === target || !/^\d+\.\d{12}$/.test(rate) ||
    ![0, 1, 2, 3, 4].includes(sourceExponent) || ![0, 1, 2, 3, 4].includes(targetExponent)) {
    throw new Error("Check the amount, fee and currencies.");
  }
  const numerator = BigInt(rate.replace(".", ""));
  const result = BigInt(sourceMinor - feeMinor) * numerator * 10n ** BigInt(targetExponent) /
    (10n ** 12n * 10n ** BigInt(sourceExponent));
  if (result < 1n || result > 2_147_483_647n) throw new Error("The local amount is outside the supported limit.");
  return Number(result);
}
export function canApproveExchange(status: string, expiresAt: Date, now: Date) {
  return status === "requested" && expiresAt > now;
}
export function canCompleteExchange(kind: string, status: string, quoted: number, actual: number, proofVerified: boolean) {
  return status === "approved" && Number.isSafeInteger(actual) && actual > 0 && proofVerified
    && (kind === "pool" || actual >= quoted);
}
