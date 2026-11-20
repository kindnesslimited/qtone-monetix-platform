import { and, eq } from "drizzle-orm";
import { db, qtoneMembershipAllocationsTable as allocations } from "@workspace/db";
import { openFinance } from "./company-policy-service";

export const MEMBERSHIP_ALLOCATION_RWF = { creator: 500, besoft: 500, siga: 500 } as const;
export function membershipCredits(rows: { beneficiary: string; amountRwf: number; phone: string }[]) {
  if (!rows.length) return [];
  if (rows.length !== 3 || rows.reduce((sum, r) => sum + r.amountRwf, 0) !== 1500 ||
    new Set(rows.map(r => r.beneficiary)).size !== 3 ||
    rows.some(r => !["creator", "besoft", "siga"].includes(r.beneficiary) || r.amountRwf !== 500 || !/^2507\d{8}$/.test(r.phone))) {
    throw new Error("The membership routing must allocate 500 RWF to each beneficiary.");
  }
  const wallets = new Map<string, number>();
  for (const row of rows) wallets.set(row.phone, (wallets.get(row.phone) ?? 0) + row.amountRwf);
  // One physical credit per destination; distinct ledger entitlements remain
  // separate even if SIGA, BESOFT and the fund use the same wallet.
  return [...wallets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([payee, amount], i) => ({
    beneficiary: `membership-wallet-${i}`, payee, amount, description: "QTONE membership allocation",
  }));
}
export async function membershipAllocationRows(orderId: string) {
  const rows = await db.select().from(allocations).where(eq(allocations.orderId, orderId));
  return rows.map(row => ({ ...row, phone: openFinance<string>(row.destinationCipher) }));
}
export async function verifiedMembershipReceipts(orderId: string, proof: {
  status: string | null; creditEvidence?: { beneficiary: string; reference: string | null; status: string | null }[];
}) {
  if (proof.status !== "succeeded") return [];
  const rows = await membershipAllocationRows(orderId);
  const credits = membershipCredits(rows);
  return rows.flatMap(row => {
    const wallet = credits.find(credit => credit.payee === row.phone);
    const evidence = proof.creditEvidence?.find(item => item.beneficiary === wallet?.beneficiary &&
      item.status === "succeeded" && item.reference);
    return evidence?.reference ? [{ beneficiary: row.beneficiary, reference: evidence.reference }] : [];
  });
}
