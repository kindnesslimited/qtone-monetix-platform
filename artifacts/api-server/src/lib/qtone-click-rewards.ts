import { and, eq, gte, sql } from "drizzle-orm";
import { qtoneContentTable, qtoneViewEventsTable } from "@workspace/db";
import type { FinanceTx } from "./company-policy-service";

export const CLICK_REWARD_POLICY = {
  minimumWatchSeconds: 0,
  repeatViewLimit: 1,
  repeatWindowDays: 30,
} as const;

/** Both page opens and playback starts use this same locked reward record. */
export async function recordContentClick(
  tx: FinanceTx,
  input: { userId: string; contentId: string; creatorId: string; viewId: string; rewardEligible?: boolean },
) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-content-view-30d:${input.userId}:${input.contentId}`}))`);
  const [recent] = input.rewardEligible === false ? [] : await tx.select({ id: qtoneViewEventsTable.id })
    .from(qtoneViewEventsTable).where(and(
      eq(qtoneViewEventsTable.targetType, "content"),
      eq(qtoneViewEventsTable.contentId, input.contentId),
      eq(qtoneViewEventsTable.viewerUserId, input.userId),
      eq(qtoneViewEventsTable.rewardQualified, true),
      gte(qtoneViewEventsTable.createdAt, new Date(Date.now() - 30 * 86_400_000)),
    )).limit(1);
  const qualifies = input.rewardEligible !== false && !recent;
  const [inserted] = await tx.insert(qtoneViewEventsTable).values({
    viewId: input.viewId,
    targetType: "content",
    targetId: input.contentId,
    contentId: input.contentId,
    creatorId: input.creatorId,
    viewerUserId: input.userId,
    rewardQualified: qualifies,
  }).onConflictDoNothing({ target: qtoneViewEventsTable.viewId })
    .returning({ id: qtoneViewEventsTable.id });
  const recorded = Boolean(inserted);
  const counted = recorded && qualifies;
  if (recorded) {
    await tx.update(qtoneContentTable).set({
      views: sql`${qtoneContentTable.views} + 1`,
      qualifiedViews: sql`${qtoneContentTable.qualifiedViews} + ${qualifies ? 1 : 0}`,
    }).where(eq(qtoneContentTable.id, input.contentId));
  }
  const [latest] = await tx.select({ views: qtoneContentTable.views })
    .from(qtoneContentTable).where(eq(qtoneContentTable.id, input.contentId)).limit(1);
  return { counted, views: latest?.views ?? 0, qualifiedViews: counted ? 1 : 0 };
}
