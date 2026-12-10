export const UTILITY_UNAVAILABLE_MESSAGE = "This service is temporarily unavailable. We'll be back soon.";

/** Supplier float covers service value, not any separately collected service charge. */
export function utilitySupplierBalanceAvailable(balance: number, serviceAmount: number): boolean {
  return Number.isFinite(balance) && Number.isSafeInteger(serviceAmount) &&
    serviceAmount > 0 && balance >= serviceAmount;
}

/** Missing names are allowed; only a changed, previously displayed name requires review. */
export function utilityRecipientNameChanged(quoted?: string | null, fresh?: string | null): boolean {
  return !!quoted?.trim() && !!fresh?.trim() && quoted.trim() !== fresh.trim();
}

export function utilitySelectedBundle<T extends { bundleId?: string; amount: number }>(
  options: T[], bundleId: string | undefined, amount: number,
): T | null {
  if (!bundleId || !Number.isSafeInteger(amount) || amount <= 0) return null;
  return options.find(option => option.bundleId === bundleId && option.amount === amount) ?? null;
}

export type StarTimesDuration = "daily" | "weekly" | "monthly";
export function isStarTimesService(...labels: Array<string | null | undefined>): boolean {
  return labels.some(label => typeof label === "string" && /star[\s_-]?times/i.test(label));
}
export function normalizeStarTimesDuration(value: string | undefined): StarTimesDuration | null {
  const duration = value?.trim().toLowerCase() ?? "";
  if (/\b(monthly|month|months)\b/.test(duration)) return "monthly";
  if (/\b(weekly|week|weeks)\b/.test(duration)) return "weekly";
  if (/\bdaily\b/.test(duration) || /^\s*day\s*$/.test(duration)) return "daily";
  const dayCount = duration.match(/\b(\d+)\s*days?\b/);
  if (dayCount) {
    const days = Number(dayCount[1]);
    if (days === 1) return "daily";
    if (days >= 6 && days <= 8) return "weekly";
    if (days >= 28 && days <= 31) return "monthly";
  }
  return null;
}
export function isSafeUtilityExtraInfoKey(value: string | undefined): value is string {
  return !!value && /^[a-z][a-z0-9_]{0,63}$/i.test(value) &&
    !["__proto__", "constructor", "prototype"].includes(value.toLowerCase());
}
export function starTimesBouquetDuration(option: {
  duration?: string; label?: string; description?: string;
}): StarTimesDuration | "other" {
  return normalizeStarTimesDuration(option.duration) ??
    normalizeStarTimesDuration(option.description) ??
    normalizeStarTimesDuration(option.label) ??
    "other";
}
export function isStarTimesBouquetOption(option: {
  bundleId?: string; label?: string; duration?: string; extraInfoKey?: string;
} | null | undefined): boolean {
  return !!option?.bundleId?.trim() && !!option.label?.trim() &&
    isSafeUtilityExtraInfoKey(option.extraInfoKey) && !!option.duration?.trim();
}
export function utilityRequiresBundleSelection(verticalId: string, serviceName: string): boolean {
  return verticalId === "ers" || isStarTimesService(verticalId, serviceName);
}

export function utilityAmountAllowed(
  rule: { pricingType: "fixed" | "flexible"; minAmount: number; maxAmount: number; amountOptions: Array<{ amount: number }> },
  amount: number,
  requireListedOption = false,
): boolean {
  if (!Number.isSafeInteger(amount) || amount <= 0) return false;
  if (requireListedOption && rule.amountOptions.length > 0) {
    return rule.amountOptions.some(option => option.amount === amount);
  }
  return rule.pricingType === "fixed"
    ? rule.amountOptions.some(option => option.amount === amount)
    : amount >= rule.minAmount && amount <= rule.maxAmount;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** An API envelope's "success" is not payment proof: match the transaction, amount and currency. */
export function utilityCollectionStatus(body: unknown, expectedId: string, expectedAmount: number, expectedCurrency = "RWF"): "succeeded" | "failed" | "pending" | null {
  const root = record(body);
  const data = record(root?.data);
  const candidates = [record(data?.transaction), record(data?.debit), data, root];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.status !== "string") continue;
    const id = candidate.transaction_id ?? candidate.id;
    if (id !== expectedId) continue;
    const amount = typeof candidate.amount === "string" ? Number(candidate.amount) : candidate.amount;
    const currency = typeof candidate.currency === "string" ? candidate.currency.toUpperCase() : "";
    if (amount !== expectedAmount || currency !== expectedCurrency) return null;
    const status = candidate.status.toLowerCase();
    if (["success", "succeeded", "successful", "completed"].includes(status)) return "succeeded";
    if (["failed", "rejected", "cancelled", "canceled"].includes(status)) return "failed";
    if (["pending", "processing", "initiated", "queued"].includes(status)) return "pending";
  }
  return null;
}
