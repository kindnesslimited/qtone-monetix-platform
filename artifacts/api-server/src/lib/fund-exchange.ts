import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  db, fundExchangesTable as exchanges, fundExchangeProofsTable as proofs,
  qtoneEligibleSalesTable as sales, qtoneRewardPeriodsTable as periods,
  qtoneCreatorPeriodRewardsTable as rewards, qtoneCreatorCashoutAllocationsTable as allocations,
  qtoneCreatorCashoutRequestsTable as cashouts,
} from "@workspace/db";
import { type FinanceTx, openFinance } from "./company-policy-service";
import { exchangeAmount } from "./fund-exchange-policy";

let rateCache: { base: string; at: number; data: RateFeed } | undefined;
interface RateFeed { result: string; base_code: string; time_last_update_unix: number; rates: Record<string, number> }
export async function exchangeQuote(source: string, target: string, amount: number, fee: number, sourceExponent?: number, targetExponent?: number) {
  const now = Date.now();
  let feed = rateCache?.base === source && now - rateCache.at < 3_600_000 ? rateCache.data : undefined;
  if (!feed) {
    const response = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(source)}`, { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error("The online exchange-rate service is unavailable. No conversion was created.");
    feed = await response.json() as RateFeed;
    if (feed.result !== "success" || feed.base_code !== source || !feed.rates) throw new Error("No verified online rate is available.");
    rateCache = { base: source, at: now, data: feed };
  }
  const timestamp = feed.time_last_update_unix * 1000;
  const value = feed.rates[target];
  if (!Number.isFinite(timestamp) || now - timestamp > 48 * 3_600_000 || timestamp > now + 300_000 ||
    !Number.isFinite(value) || value <= 0) throw new Error("A fresh online rate for these currencies is unavailable.");
  const rate = value.toFixed(12);
  return { rate, targetMinor: exchangeAmount(amount, fee, source, target, rate, sourceExponent, targetExponent),
    rateDate: new Date(timestamp).toISOString(), rateFetchedAt: new Date(now),
    rateSource: "https://www.exchangerate-api.com", expiresAt: new Date(now + 15 * 60_000) };
}
export function exchangeReservationSql() {
  // Unapproved quotes release their reservation on expiry. Approved/completed
  // records never release funds simply because the reference quote has aged.
  return sql`(${exchanges.status} in ('approved','completed') or (${exchanges.status}='requested' and ${exchanges.expiresAt}>now()))`;
}
export async function reservedCreatorExchange(tx: Pick<FinanceTx, "select">, creatorId: string, currency: string) {
  const [sum] = await tx.select({ amount: sql<string>`coalesce(sum(${exchanges.sourceMinor}),0)::text` }).from(exchanges)
    .where(and(eq(exchanges.creatorId, creatorId), eq(exchanges.sourceCurrency, currency),
      eq(exchanges.kind, "creator"), exchangeReservationSql()));
  return Number(sum.amount);
}
export async function completedCreatorExchange(tx: Pick<FinanceTx, "select">, creatorId: string, currency: string) {
  const [sum] = await tx.select({ amount: sql<string>`coalesce(sum(${exchanges.sourceMinor}),0)::text` }).from(exchanges)
    .where(and(eq(exchanges.creatorId, creatorId), eq(exchanges.sourceCurrency, currency),
      eq(exchanges.kind, "creator"), eq(exchanges.status, "completed")));
  return Number(sum.amount);
}
export async function convertedPoolReceiptsRwf(tx: Pick<FinanceTx, "select">) {
  const [sum] = await tx.select({ amount: sql<string>`coalesce(sum(${exchanges.actualTargetMinor}),0)::text` }).from(exchanges)
    .where(and(eq(exchanges.market, "qtone"), eq(exchanges.kind, "pool"), eq(exchanges.countryCode, "RW"),
      eq(exchanges.targetCurrency, "RWF"), eq(exchanges.status, "completed")));
  return Number(sum.amount);
}
export async function sourceExchangeReservations(tx: Pick<FinanceTx, "select">, country: string, currency: string) {
  const [sum] = await tx.select({ amount: sql<string>`coalesce(sum(${exchanges.sourceMinor}),0)::text` }).from(exchanges)
    .where(and(eq(exchanges.countryCode, country), eq(exchanges.sourceCurrency, currency),
      eq(exchanges.kind, "pool"), exchangeReservationSql()));
  return Number(sum.amount);
}
export async function poolExchangeBalances(tx: Pick<FinanceTx, "select">, market: string) {
  // This is a source contribution ledger, not a claim about a bank balance.
  const rows = await tx.select({
    countryCode: sales.countryCode, currencyCode: sales.currencyCode,
    amount: sql<string>`sum(floor(coalesce(${sales.commissionAmountMinor},0)::numeric * coalesce(${sales.creatorAllocationBps},0) / 10000))::text`,
  }).from(sales).where(and(eq(sales.saleStatus, "eligible"), eq(sales.commissionStatus, "confirmed"),
    market === "qtone" ? eq(sales.countryCode, "RW") : sql`${sales.countryCode}<>'RW'`,
    sql`${sales.currencyCode} in ('USD','EUR')`, sql`${sales.supplierCode}<>'fund_exchange'`,
  )).groupBy(sales.countryCode, sales.currencyCode);
  return Promise.all(rows.map(async row => {
    const [committed] = await tx.select({ amount: sql<string>`coalesce(sum(${periods.creatorPoolMinor}-${periods.carriedForwardMinor}),0)::text` })
      .from(periods).where(and(eq(periods.countryCode, row.countryCode), eq(periods.currencyCode, row.currencyCode),
        inArray(periods.status, ["preview", "closed", "paid"])));
    return { countryCode: row.countryCode, currencyCode: row.currencyCode, currencyExponent: 2,
      availableMinor: Number(row.amount) - Number(committed.amount) -
        await sourceExchangeReservations(tx, row.countryCode, row.currencyCode) };
  }));
}
export async function creatorExchangeBalances(tx: Pick<FinanceTx, "select">, creatorId: string, countryCode: string) {
  const rows = await tx.select({ currencyCode: periods.currencyCode, currencyExponent: periods.currencyExponent,
    amount: sql<string>`sum(${rewards.amountMinor})::text` }).from(rewards)
    .innerJoin(periods, eq(periods.id, rewards.periodId)).where(and(eq(rewards.creatorId, creatorId),
      eq(rewards.status, "available"), inArray(periods.status, ["closed", "paid"]))).groupBy(periods.currencyCode, periods.currencyExponent);
  return Promise.all(rows.map(async row => {
    const [reserved] = await tx.select({ amount: sql<string>`coalesce(sum(${allocations.amountMinor}),0)::text` }).from(allocations)
      .innerJoin(cashouts, eq(cashouts.id, allocations.cashoutRequestId)).where(and(eq(cashouts.creatorId, creatorId),
        eq(cashouts.currencyCode, row.currencyCode), sql`${cashouts.status}<>'failed'`));
    return { countryCode, currencyCode: row.currencyCode, currencyExponent: row.currencyExponent, availableMinor:
      Number(row.amount) - Number(reserved.amount) - await reservedCreatorExchange(tx, creatorId, row.currencyCode) };
  }));
}
export async function publicExchange(row: typeof exchanges.$inferSelect) {
  const attachments = await db.select().from(proofs).where(eq(proofs.exchangeId, row.id)).orderBy(desc(proofs.createdAt));
  return {
    id: row.id, kind: row.kind as "pool" | "creator", creatorId: row.creatorId, countryCode: row.countryCode,
    sourceCurrency: row.sourceCurrency, targetCurrency: row.targetCurrency, sourceMinor: row.sourceMinor,
    sourceExponent: row.sourceExponent, targetExponent: row.targetExponent,
    feeMinor: row.feeMinor, targetMinor: row.targetMinor, actualTargetMinor: row.actualTargetMinor,
    rate: row.rate, rateDate: row.rateDate, rateSource: row.rateSource, rateFetchedAt: row.rateFetchedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(), status: row.status === "requested" && row.expiresAt < new Date() ? "expired" : row.status,
    recipient: openFinance<string>(row.recipientCipher), transferReference: row.transferReference,
    approvedBy: row.approvedBy, completedBy: row.completedBy, approvedAt: row.approvedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null, note: row.note, createdAt: row.createdAt.toISOString(),
    proofs: attachments.map(p => ({ id: p.id, fileName: p.fileName, verified: !!p.verifiedAt, sha256: p.sha256 })),
  };
}
