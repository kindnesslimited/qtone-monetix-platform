/** PayPal money strings are parsed exactly; do not accept rounded provider totals. */
export function paypalMinor(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,10}\.\d{2}$/.test(value)) return null;
  const [whole, cents] = value.split(".");
  const amount = Number(whole) * 100 + Number(cents);
  return Number.isSafeInteger(amount) ? amount : null;
}

export function paypalUtilityPrice(localAmount: number, rwfPerUsd: number) {
  if (!Number.isSafeInteger(localAmount) || localAmount <= 0 || !Number.isFinite(rwfPerUsd) || rwfPerUsd <= 0) {
    throw new Error("Invalid currency quote.");
  }
  // Round up to the cent, ensuring the displayed USD amount covers the local service price.
  const minor = Math.ceil(localAmount * 100 / rwfPerUsd);
  if (!Number.isSafeInteger(minor) || minor < 1 || minor > 100_000_000) throw new Error("Amount outside PayPal checkout limits.");
  return minor;
}

export function safePaypalApproval(links?: { rel: string; href: string }[]) {
  const value = links?.find(link => link.rel === "approve" || link.rel === "payer-action")?.href;
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== "www.paypal.com" || url.username || url.password) {
    throw new Error("Unexpected PayPal approval address.");
  }
  return url.href;
}

export function subscriptionPaidUntil(paidAt: string): Date {
  const start = new Date(paidAt);
  if (!Number.isFinite(start.getTime()) || start.getTime() > Date.now() + 5 * 60_000) throw new Error("Invalid payment date.");
  const next = new Date(start);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, last));
  return next;
}
