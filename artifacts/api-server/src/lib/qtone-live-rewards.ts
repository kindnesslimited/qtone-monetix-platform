import { and, count, eq, gte, inArray, lt, sql } from "drizzle-orm";
import {
  qtoneAdminAuditTable, qtoneCreatorPeriodRewardsTable, qtoneCreatorsTable,
  qtoneRewardPeriodsTable, qtoneUsersTable, qtoneViewEventsTable,
} from "@workspace/db";
import type { FinanceTx } from "./company-policy-service";
import { creatorFundCommittedRwf, creatorFundReceiptSourcesRwf, remainingFund } from "./qtone-creator-fund";
import { allocateCreatorPool } from "./qtone-reward-allocation";

/** Only actual received RWF not already committed to any reward period. */
export async function liveCreatorRewards(tx: FinanceTx, now = new Date()) {
  const sources = await creatorFundReceiptSourcesRwf(tx);
  const receivedMinor = sources.reduce((sum, source) => sum + source.receivedMinor, 0);
  const committedMinor = await creatorFundCommittedRwf(tx);
  const pool = remainingFund(receivedMinor, committedMinor);
  const start = new Date(now.getTime() - 30 * 86_400_000);
  const views = await tx.select({
    creatorId: qtoneViewEventsTable.creatorId, views: count(),
  }).from(qtoneViewEventsTable)
    .innerJoin(qtoneCreatorsTable, eq(qtoneViewEventsTable.creatorId, qtoneCreatorsTable.id))
    .innerJoin(qtoneUsersTable, eq(qtoneViewEventsTable.viewerUserId, qtoneUsersTable.clerkUserId))
    .where(and(
      // Eligibility was verified when the visit was recorded. A paid member's
      // nationality must not invalidate their visit to a Rwanda creator.
      eq(qtoneCreatorsTable.countryCode, "RW"),
      eq(qtoneCreatorsTable.status, "active"),
      inArray(qtoneViewEventsTable.targetType, ["creator", "channel", "content"]),
      eq(qtoneViewEventsTable.rewardQualified, true),
      sql`${qtoneViewEventsTable.viewerUserId} <> ${qtoneCreatorsTable.userId}`,
      gte(qtoneViewEventsTable.createdAt, start), lt(qtoneViewEventsTable.createdAt, now),
    )).groupBy(qtoneViewEventsTable.creatorId);
  return {
    pool, start, end: now, receivedMinor, committedMinor, sources,
    allocations: allocateCreatorPool(pool, views.map(row => ({ creatorId: row.creatorId, views: Number(row.views) }))),
  };
}

/** Caller holds cashouts + rewards locks. Freeze all creators' shares together,
 * never just the requesting creator's share, so one request cannot spend others' funds.
 */
export async function releaseLiveCreatorRewards(
  tx: FinanceTx,
  snapshot: Pick<Awaited<ReturnType<typeof liveCreatorRewards>>, "pool" | "start" | "end" | "allocations">,
  actorId: string,
) {
  if (snapshot.pool < 1 || !snapshot.allocations.length) return [];
  const totalViews = snapshot.allocations.reduce((sum, row) => sum + row.views, 0);
  const [period] = await tx.insert(qtoneRewardPeriodsTable).values({
    countryCode: "RW", currencyCode: "RWF", currencyExponent: 0,
    periodStart: snapshot.start, periodEnd: snapshot.end, status: "closed",
    creatorPoolMinor: snapshot.pool, createdBy: actorId, closedBy: actorId, closedAt: snapshot.end,
    policySnapshot: {
      source: "cashout_live_click_allocation", qualifiedViewCount: totalViews,
      confirmedFundAvailableMinor: snapshot.pool, minimumWatchSeconds: 0, repeatWindowDays: 30,
    },
    calculationNote: "Automatic release of confirmed, unallocated RWF funds on cash-out request. All eligible creators receive their proportional shares. No provider transfer is made by this allocation.",
  }).returning();
  const rewards = await tx.insert(qtoneCreatorPeriodRewardsTable).values(snapshot.allocations.map(row => ({
    periodId: period.id, creatorId: row.creatorId, qualifiedViews: row.views,
    shareBps: Math.floor(row.views * 10_000 / totalViews), amountMinor: row.amountMinor,
    status: "available" as const, updatedBy: actorId,
  }))).returning();
  await tx.insert(qtoneAdminAuditTable).values({
    actorId, action: "creator_click_rewards_released", entityType: "reward_period", entityId: period.id,
    beforeState: null, afterState: { period, allocations: snapshot.allocations },
    note: "Confirmed RWF Creator Fund committed once, under shared financial locks. Cash-out still requires administrator approval and provider-confirmed credits.",
  });
  return rewards;
}
