import { and, eq, gte, sql } from "drizzle-orm";
import { qtoneCreatorsTable, qtoneViewEventsTable } from "@workspace/db";
import type { FinanceTx } from "./company-policy-service";
import { CLICK_REWARD_POLICY } from "./qtone-click-rewards";

/** Existing 30-day profile/channel policy; access, market, bot/admin/self checks are caller responsibilities. */
export async function recordProfileOrChannelVisit(tx: FinanceTx, input: {
  userId: string; creatorId: string; channel?: string; viewId: string; rewardEligible?: boolean;
}) {
  const type = input.channel ? "channel" : "creator";
  const target = input.channel ? `${input.creatorId}:${input.channel}` : input.creatorId;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-view-30d:${input.userId}:${target}`}))`);
  const [recent] = input.rewardEligible === false ? [] : await tx.select({ id: qtoneViewEventsTable.id }).from(qtoneViewEventsTable).where(and(
    eq(qtoneViewEventsTable.targetType, type), eq(qtoneViewEventsTable.targetId, target),
    eq(qtoneViewEventsTable.viewerUserId, input.userId),
    eq(qtoneViewEventsTable.rewardQualified, true),
    gte(qtoneViewEventsTable.createdAt, new Date(Date.now() - CLICK_REWARD_POLICY.repeatWindowDays * 86_400_000)),
  )).limit(1);
  const qualifies = input.rewardEligible !== false && !recent;
  const [inserted] = await tx.insert(qtoneViewEventsTable).values({
    viewId: input.viewId, targetType: type, targetId: target, creatorId: input.creatorId,
    rewardQualified: qualifies, contentId: null, viewerUserId: input.userId,
  }).onConflictDoNothing({ target: qtoneViewEventsTable.viewId }).returning({ id: qtoneViewEventsTable.id });
  const counted = !!inserted && qualifies;
  if (counted && type === "creator") await tx.update(qtoneCreatorsTable)
    .set({ profileViews: sql`${qtoneCreatorsTable.profileViews} + 1` }).where(eq(qtoneCreatorsTable.id, input.creatorId));
  const [latest] = await tx.select({ views: qtoneCreatorsTable.profileViews })
    .from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, input.creatorId)).limit(1);
  return { counted, views: latest?.views ?? 0, qualifiedViews: counted ? 1 : 0 };
}
