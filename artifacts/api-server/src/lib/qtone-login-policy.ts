/** Launch terms confirmed by the operator. These do not enable collection. */
export const qtonePhoneLoginPolicy = {
  accessDays: 30,
  poolPercent: 60,
  adminPercent: 40,
  processingFeeBearer: "admin" as const,
  spendableCredit: false,
  enabled: false,
  countries: [
    { countryCode: "RW", currencyCode: "RWF", amount: 100 },
    { countryCode: "TZ", currencyCode: "TZS", amount: 100 },
  ],
};

/**
 * Accounting calculation only, not a transfer or settled balance.
 * Null fees remain unknown rather than being silently treated as zero.
 * A fee above 40 creates an admin shortfall; it never reduces the pool share.
 */
export function calculateQtoneLoginAllocation(countryCode: string, providerFee: number | null) {
  const rule = qtonePhoneLoginPolicy.countries.find(rule => rule.countryCode === countryCode);
  if (!rule) throw new Error("Unsupported QTONE phone-login country");
  if (providerFee !== null && (!Number.isSafeInteger(providerFee) || providerFee < 0)) {
    throw new Error("Processing fee must be a nonnegative integer or unknown");
  }
  const poolAmount = rule.amount * qtonePhoneLoginPolicy.poolPercent / 100;
  const adminGrossAmount = rule.amount - poolAmount;
  return {
    currencyCode: rule.currencyCode,
    customerAmount: rule.amount,
    poolAmount,
    adminGrossAmount,
    providerFee,
    adminNetAmount: providerFee === null ? null : adminGrossAmount - providerFee,
  };
}

export function qtoneLoginAccessExpiresAt(confirmedAt: Date): Date {
  if (!Number.isFinite(confirmedAt.getTime())) throw new Error("Invalid payment confirmation time");
  return new Date(confirmedAt.getTime() + qtonePhoneLoginPolicy.accessDays * 86_400_000);
}
