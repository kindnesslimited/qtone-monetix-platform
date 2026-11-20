import { qtoneMembershipAllocationsTable as membershipAllocations, qtoneMembershipOrdersTable as membershipOrders } from "@workspace/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { qtoneCreatorCashoutRequestsTable, qtoneRewardPeriodsTable } from "@workspace/db";
import { companyBalances, type FinanceTx } from "./company-policy-service";
import { MONEY_SCALE } from "./company-policy-model";
import { remainingFund } from "./qtone-reward-allocation";
import { convertedPoolReceiptsRwf, exchangeReservationSql } from "./fund-exchange";
import { fundExchangesTable as exchanges } from "@workspace/db";
export { remainingFund } from "./qtone-reward-allocation";

export async function creatorFundReceiptSourcesRwf(tx: FinanceTx) {
  const balances = await companyBalances(tx);
  const sources = [
    { kind: "utility_settlements", label: "Confirmed utility contributions", receivedMinor: Number(balances.paid.creator / MONEY_SCALE) },
    { kind: "converted_funds", label: "Completed fund conversions", receivedMinor: await convertedPoolReceiptsRwf(tx) },
    { kind: "membership_receipts", label: "Confirmed membership contributions",
      receivedMinor: Number((await tx.execute(sql`
        select coalesce(sum(a.amount_rwf),0)::text as total
        from ${membershipAllocations} a join ${membershipOrders} m on m.id=a.order_id
        where a.beneficiary='creator' and a.status='received' and a.receipt_reference is not null and a.receipt_reference<>'' and m.status='paid'
      `)).rows[0]?.total ?? 0) },
  ];
  if (sources.some(source => !Number.isSafeInteger(source.receivedMinor) || source.receivedMinor < 0)) {
    throw new Error("Unsafe Creator Fund receipt source.");
  }
  return sources;
}

export async function creatorFundReceivedRwf(tx: FinanceTx): Promise<number> {
  const received = (await creatorFundReceiptSourcesRwf(tx)).reduce((sum, source) => sum + source.receivedMinor, 0);
  if (!Number.isSafeInteger(received) || received < 0) throw new Error("Unsafe Creator Fund receipts.");
  return received;
}

export async function creatorFundCommittedRwf(tx: FinanceTx): Promise<number> {
  const [row] = await tx.select({
    amount: sql<string>`coalesce(sum(${qtoneRewardPeriodsTable.creatorPoolMinor} - ${qtoneRewardPeriodsTable.carriedForwardMinor}), 0)::text`,
  }).from(qtoneRewardPeriodsTable).where(and(
    eq(qtoneRewardPeriodsTable.countryCode, "RW"),
    eq(qtoneRewardPeriodsTable.currencyCode, "RWF"),
    inArray(qtoneRewardPeriodsTable.status, ["preview", "closed", "paid"]),
  ));
  const amount = Number(row?.amount ?? 0);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Unsafe Creator Fund commitments.");
  return amount;
}

export async function creatorFundCashoutAvailableRwf(tx: FinanceTx): Promise<number> {
  const received = await creatorFundReceivedRwf(tx);
  const [row] = await tx.select({
    amount: sql<string>`coalesce(sum(${qtoneCreatorCashoutRequestsTable.amountMinor}), 0)::text`,
  }).from(qtoneCreatorCashoutRequestsTable).where(and(
    eq(qtoneCreatorCashoutRequestsTable.currencyCode, "RWF"),
    inArray(qtoneCreatorCashoutRequestsTable.status,
      ["requested", "starting", "awaiting_debit", "processing", "review", "paid"]),
  ));
  const [converted] = await tx.select({ amount: sql<string>`coalesce(sum(${exchanges.sourceMinor}),0)::text` }).from(exchanges)
    .where(and(eq(exchanges.market, "qtone"), eq(exchanges.kind, "creator"),
      eq(exchanges.sourceCurrency, "RWF"), exchangeReservationSql()));
  return remainingFund(received, Number(row?.amount ?? 0) + Number(converted.amount));
}
