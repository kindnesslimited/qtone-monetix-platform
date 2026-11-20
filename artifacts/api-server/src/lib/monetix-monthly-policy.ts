import { createHash } from "node:crypto";

export const MONETIX_MONTHLY_SHARES = { creator: 5000, besoft: 2500, dm: 2500 } as const;
export function monthlyWindow(month: string) {
  if (!/^(20[0-9]{2})-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Choose a valid month.");
  const start = new Date(`${month}-01T00:00:00.000Z`);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  return { start, end };
}
export function monthReleaseAt(month: string, receivedAt: string[]) {
  const { end } = monthlyWindow(month);
  return new Date(Math.max(end.getTime(), ...receivedAt.map(date => new Date(date).getTime() + 30 * 86400_000)));
}
export function splitMonetixRevenue(total: number) {
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid received amount.");
  const shares = proportionalMonetixShares(total, [
    { id: "creator", views: 5000 }, { id: "besoft", views: 2500 }, { id: "dm", views: 2500 },
  ]);
  return { creator: shares[0].amountMinor, besoft: shares[1].amountMinor, dm: shares[2].amountMinor };
}
export function proportionalMonetixShares(pool: number, views: Array<{ id: string; views: number }>) {
  const total = views.reduce((sum, row) => sum + row.views, 0);
  if (!Number.isSafeInteger(pool) || pool < 0 || !Number.isSafeInteger(total) ||
    views.some(row => !Number.isSafeInteger(row.views) || row.views <= 0)) throw new Error("Invalid fund allocation.");
  if (!total) return [];
  const rows = views.map(row => {
    const product = BigInt(pool) * BigInt(row.views);
    return { ...row, amountMinor: Number(product / BigInt(total)), remainder: product % BigInt(total) };
  });
  let left = pool - rows.reduce((sum, row) => sum + row.amountMinor, 0);
  for (const row of [...rows].sort((a,b) => a.remainder === b.remainder ? a.id.localeCompare(b.id) : a.remainder > b.remainder ? -1 : 1)) {
    if (left-- > 0) row.amountMinor++;
  }
  return rows.map(({ remainder: _remainder, ...row }) => row);
}
export const monthlyHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
