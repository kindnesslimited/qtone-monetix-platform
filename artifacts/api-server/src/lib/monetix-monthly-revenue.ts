import { and, eq, gte, lt, ne, or, sql } from "drizzle-orm";
import { db, monetixCardPassesTable, monetixMobilePassesTable, monetixMonthlyStatementsTable,
  monetixMonthlyPaymentsTable, monetixOtherIncomeTable, qtoneCreatorsTable, qtoneViewEventsTable,
  qtoneRewardPeriodsTable, fundExchangesTable } from "@workspace/db";
import type { MonetixMonthlyReport, MonetixRevenueGroup, MonetixRevenueTransaction } from "@workspace/api-zod";
import { monthlyHash, monthlyWindow, monthReleaseAt, proportionalMonetixShares, splitMonetixRevenue } from "./monetix-monthly-policy";

export type MonthlyDb = Pick<typeof db, "select" | "execute">;
export async function monthlyRevenueReport(month: string, database: MonthlyDb = db): Promise<MonetixMonthlyReport> {
  const { start, end } = monthlyWindow(month);
  // Read original pass tables, not their mirrored eligible-sale rows. Each
  // verified collection contributes exactly once; pending/refunds remain visible.
  const [cards, mobile, other, views, statements, payments, legacy, exchanges] = await Promise.all([
    database.select().from(monetixCardPassesTable).where(or(
      and(gte(monetixCardPassesTable.paidAt, start), lt(monetixCardPassesTable.paidAt, end)),
      and(sql`${monetixCardPassesTable.paidAt} IS NULL`, gte(monetixCardPassesTable.createdAt, start), lt(monetixCardPassesTable.createdAt, end)))),
    database.select().from(monetixMobilePassesTable).where(or(
      and(gte(monetixMobilePassesTable.paidAt, start), lt(monetixMobilePassesTable.paidAt, end)),
      and(sql`${monetixMobilePassesTable.paidAt} IS NULL`, gte(monetixMobilePassesTable.createdAt, start), lt(monetixMobilePassesTable.createdAt, end)))),
    database.select().from(monetixOtherIncomeTable).where(and(gte(monetixOtherIncomeTable.receivedAt, start), lt(monetixOtherIncomeTable.receivedAt, end))),
    database.select({ id: qtoneCreatorsTable.id, name: qtoneCreatorsTable.displayName,
      countryCode: qtoneCreatorsTable.countryCode, views: sql<number>`count(*)::int` })
      .from(qtoneViewEventsTable).innerJoin(qtoneCreatorsTable, eq(qtoneViewEventsTable.creatorId, qtoneCreatorsTable.id))
      .where(and(eq(qtoneViewEventsTable.rewardQualified, true), eq(qtoneCreatorsTable.status, "active"),
        ne(qtoneCreatorsTable.countryCode, "RW"),
        sql`${qtoneViewEventsTable.targetType} IN ('creator', 'channel', 'content')`,
        sql`${qtoneViewEventsTable.viewerUserId} <> ${qtoneCreatorsTable.userId}`,
        gte(qtoneViewEventsTable.createdAt, start), lt(qtoneViewEventsTable.createdAt, end)))
      .groupBy(qtoneCreatorsTable.id),
    database.select().from(monetixMonthlyStatementsTable).where(eq(monetixMonthlyStatementsTable.month, month)),
    database.select().from(monetixMonthlyPaymentsTable).where(eq(monetixMonthlyPaymentsTable.month, month)),
    database.select({ id: qtoneRewardPeriodsTable.id }).from(qtoneRewardPeriodsTable).where(and(
      ne(qtoneRewardPeriodsTable.countryCode, "RW"), sql`${qtoneRewardPeriodsTable.status} IN ('closed', 'paid')`,
      lt(qtoneRewardPeriodsTable.periodStart, end), gte(qtoneRewardPeriodsTable.periodEnd, start))),
    database.select({ countryCode: fundExchangesTable.countryCode, currency: fundExchangesTable.sourceCurrency })
      .from(fundExchangesTable).where(and(eq(fundExchangesTable.market, "monetix"),
        sql`${fundExchangesTable.status} IN ('requested','approved','completed')`)),
  ]);
  const transactions: MonetixRevenueTransaction[] = [
    ...cards.map(row => ({ id: `pass:${row.id}`, countryCode: row.countryCode, currency: row.currency.toUpperCase(),
      paymentMethod: row.checkoutSessionId?.startsWith("paypal:") ? "paypal" : "stripe", category: "membership",
      amountMinor: row.amountMinor, reference: row.paymentIntentId ?? row.checkoutSessionId ?? row.id,
      status: row.status, receivedAt: (row.paidAt ?? row.createdAt).toISOString() })),
    ...mobile.map(row => ({ id: `mobile:${row.id}`, countryCode: row.countryCode, currency: row.currency.toUpperCase(),
      paymentMethod: "besoft", category: "membership", amountMinor: row.amount * (row.currency === "RWF" ? 1 : 100),
      reference: row.providerTransactionId ?? row.id, status: row.status, receivedAt: (row.paidAt ?? row.createdAt).toISOString() })),
    ...other.map(row => ({ id: `income:${row.id}`, countryCode: row.countryCode, currency: row.currency,
      paymentMethod: row.paymentMethod, category: row.category, amountMinor: row.amountMinor, reference: row.reference,
      status: "received", receivedAt: row.receivedAt.toISOString() })),
  ].sort((a,b) => a.id.localeCompare(b.id));
  const eligible = transactions.filter(row => ["paid", "received"].includes(row.status));
  const groupMap = new Map<string, MonetixRevenueGroup>();
  for (const row of eligible) {
    const key = `${row.countryCode}:${row.currency}`;
    const group = groupMap.get(key) ?? { countryCode: row.countryCode, currency: row.currency,
      exponent: row.currency === "RWF" ? 0 : 2, totalMinor: 0, creatorFundMinor: 0, besoftMinor: 0, dmMinor: 0,
      videoMinor: 0, otherMinor: 0, recipients: [] };
    group.totalMinor += row.amountMinor;
    if (row.category === "video") group.videoMinor += row.amountMinor;
    if (row.category === "other") group.otherMinor += row.amountMinor;
    if (!Number.isSafeInteger(group.totalMinor)) throw new Error("Monthly balance exceeds safe range.");
    groupMap.set(key, group);
  }
  for (const [key, group] of groupMap) {
    const split = splitMonetixRevenue(group.totalMinor);
    group.creatorFundMinor = split.creator; group.besoftMinor = split.besoft; group.dmMinor = split.dm;
    // Member country is a collection reporting dimension, not a nationality
    // restriction on a qualified Monetix creator visit. QTONE creators stay out.
    const marketViews = views;
    const shares = proportionalMonetixShares(split.creator, marketViews.map(v => ({ id: v.id, views: Number(v.views) })));
    group.recipients = [
      { key: `${key}:besoft`, name: "BESOFT", role: "besoft", qualifiedViews: 0, amountMinor: split.besoft, paidMinor: 0, outstandingMinor: split.besoft },
      { key: `${key}:dm`, name: "DM BRODCUST", role: "dm", qualifiedViews: 0, amountMinor: split.dm, paidMinor: 0, outstandingMinor: split.dm },
      ...shares.map(row => ({ key: `${key}:creator:${row.id}`, name: marketViews.find(v => v.id === row.id)!.name,
        role: "creator" as const, qualifiedViews: row.views, amountMinor: row.amountMinor, paidMinor: 0, outstandingMinor: row.amountMinor })),
      ...(!shares.length ? [{ key: `${key}:unallocated`, name: "Creator Fund — held (no qualified visits)", role: "unallocated" as const,
        qualifiedViews: 0, amountMinor: split.creator, paidMinor: 0, outstandingMinor: split.creator }] : []),
    ];
  }
  const groups = [...groupMap.values()].sort((a,b) => `${a.countryCode}:${a.currency}`.localeCompare(`${b.countryCode}:${b.currency}`));
  const eligibleAt = monthReleaseAt(month, eligible.map(row => row.receivedAt)).toISOString();
  const hash = monthlyHash({ month, eligibleAt, groups, transactions: eligible });
  const statement = statements[0];
  const reconciliationRequired = Boolean(legacy.length ||
    exchanges.some(x => groups.some(g => g.countryCode === x.countryCode && g.currency === x.currency)) ||
    statement && statement.statementHash !== hash);
  const frozen = statement ? structuredClone(statement.snapshot.groups as MonetixRevenueGroup[]) : groups;
  for (const group of frozen) for (const recipient of group.recipients) {
    recipient.paidMinor = payments.filter(p => p.recipientKey === recipient.key).reduce((sum,p) => sum+p.amountMinor, 0);
    recipient.outstandingMinor = recipient.amountMinor - recipient.paidMinor;
  }
  return { month, status: statement ? "approved" : "holding", eligibleAt,
    canApprove: !statement && !reconciliationRequired && eligible.length > 0 && new Date() >= new Date(eligibleAt),
    statementHash: hash, reconciliationRequired, approvedBy: statement?.approvedBy ?? null,
    approvedAt: statement?.approvedAt.toISOString() ?? null, groups: frozen, transactions,
    payments: payments.map(p => ({ ...p, recordedAt: p.recordedAt.toISOString() })) };
}
