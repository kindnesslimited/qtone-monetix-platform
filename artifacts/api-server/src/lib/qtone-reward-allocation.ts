export function remainingFund(received: number, committed: number): number {
  if (![received, committed].every(value => Number.isSafeInteger(value) && value >= 0)) {
    throw new Error("Invalid Creator Fund balance.");
  }
  return Math.max(0, received - committed);
}

/** Allocate every whole currency unit without inventing funds.
 * Largest remainders receive leftover units; ties use stable creator IDs.
 */
export function allocateCreatorPool(pool: number, rows: { creatorId: string; views: number }[]) {
  if (!Number.isSafeInteger(pool) || pool < 0) throw new Error("Invalid creator pool.");
  const ids = new Set<string>();
  for (const row of rows) {
    if (!Number.isSafeInteger(row.views) || row.views <= 0 || ids.has(row.creatorId)) {
      throw new Error("Invalid creator views.");
    }
    ids.add(row.creatorId);
  }
  const total = rows.reduce((sum, row) => sum + BigInt(row.views), 0n);
  if (!total) return [];
  const allocated = rows.map(row => {
    const numerator = BigInt(pool) * BigInt(row.views);
    return { ...row, amountMinor: Number(numerator / total), remainder: numerator % total };
  });
  let remaining = pool - allocated.reduce((sum, row) => sum + row.amountMinor, 0);
  const ranked = [...allocated].sort((a, b) =>
    a.remainder === b.remainder ? a.creatorId.localeCompare(b.creatorId) : a.remainder > b.remainder ? -1 : 1);
  for (const row of ranked) {
    if (remaining-- <= 0) break;
    row.amountMinor++;
  }
  return allocated.map(({ remainder: _remainder, ...row }) => row);
}
