import { Router } from "express";
import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { db, qtoneCreatorsTable as creators, qtoneAdminAuditTable as audit,
  qtoneViewEventsTable as views, qtoneContentObservationsTable as observations,
  qtoneContentTable as content, qtoneCreatorPresenceTable as presence } from "@workspace/db";
import { GetQtoneCreatorActivityResponse } from "@workspace/api-zod";
import { requireQtoneAuth, getQtoneUserId, isQtoneAdmin } from "../lib/qtone-auth";
import { publicCreatorMarketFilter } from "../lib/monetix-broadcaster-profiles";
import { resolvePlatformMarket } from "../lib/platform-market";
import { ensureNativeObservationSchema } from "../lib/qtone-native-observations";
import { ensureQtoneCreatorPresenceSchema } from "../lib/qtone-creator-presence";

const router = Router();
router.get("/qtone/creator-activity/:handle", requireQtoneAuth, async (req, res): Promise<void> => {
  const [creator] = await db.select().from(creators).where(and(
    eq(creators.handle, String(req.params.handle).toLowerCase()),
    await publicCreatorMarketFilter(resolvePlatformMarket(req)),
  )).limit(1);
  if (!creator) { res.status(404).json({ error: "Creator unavailable." }); return; }
  if (creator.userId !== await getQtoneUserId(req) && !await isQtoneAdmin(req)) {
    res.status(403).json({ error: "Owner or administrator access required." }); return;
  }
  const since = new Date(Date.now() - 30 * 86_400_000);
  const scope = and(eq(audit.entityType, "creator_directory_referral"), eq(audit.entityId, creator.id), gte(audit.createdAt, since));
  const platform = sql<string>`${audit.afterState}->>'platform'`;
  try {
    await Promise.all([ensureNativeObservationSchema(), ensureQtoneCreatorPresenceSchema()]);
    const activityScope = and(
      eq(views.creatorId, creator.id),
      sql`${views.targetType} in ('creator', 'channel', 'content')`,
      gte(views.createdAt, since),
      sql`${views.viewerUserId} <> ${creator.userId}`,
    );
    const activeSince = new Date(Date.now() - 60_000);
    const [[raw], [qualified], [totals], [postTotals], [native], platforms, posts, [active], recent] = await Promise.all([
      db.select({ total: count(), verified: sql<number>`count(*) filter(where ${audit.afterState}->>'verifiedQtoneLinkVisit' = 'true')::int` }).from(audit).where(scope),
      db.select({ total: count() }).from(views).where(and(activityScope, eq(views.rewardQualified, true))),
      db.select({
        total: count(),
        uniqueVisitors: sql<number>`count(distinct ${views.viewerUserId})::int`,
        eligibleViews: sql<number>`count(*) filter (where ${views.rewardQualified})::int`,
        eligibleMembers: sql<number>`count(distinct ${views.viewerUserId}) filter (where ${views.rewardQualified})::int`,
      }).from(views).where(activityScope),
      db.select({
        views: count(),
        uniqueVisitors: sql<number>`count(distinct ${views.viewerUserId})::int`,
      }).from(views).where(and(
        eq(views.creatorId, creator.id),
        eq(views.targetType, "content"),
        gte(views.createdAt, since),
        sql`${views.viewerUserId} <> ${creator.userId}`,
      )),
      db.select({ sessions: count(), seconds: sql<number>`coalesce(sum(${observations.observedSeconds}),0)::int`,
        completed: sql<number>`count(*) filter(where ${observations.completed})::int`,
      }).from(observations).where(and(eq(observations.creatorId, creator.id), gte(observations.startedAt, since))),
      db.select({ platform, referrals: count(), verifiedQtoneLinkVisits: sql<number>`count(*) filter(where ${audit.afterState}->>'verifiedQtoneLinkVisit' = 'true')::int` }).from(audit).where(scope).groupBy(platform),
      db.select({
        contentId: content.id,
        title: content.title,
        contentType: content.contentType,
        views: sql<number>`count(${views.id})::int`,
        uniqueVisitors: sql<number>`count(distinct ${views.viewerUserId})::int`,
        eligibleViews: sql<number>`count(*) filter (where ${views.rewardQualified})::int`,
      }).from(content).leftJoin(views, and(
        eq(views.contentId, content.id),
        eq(views.targetType, "content"),
        gte(views.createdAt, since),
        sql`(${views.viewerUserId} is null or ${views.viewerUserId} <> ${creator.userId})`,
      )).where(and(eq(content.creatorId, creator.id), eq(content.status, "published")))
        .groupBy(content.id, content.title, content.contentType)
        .orderBy(desc(sql`count(${views.id})`), desc(content.title))
        .limit(50),
      db.select({ total: count() }).from(presence).where(and(
        eq(presence.creatorId, creator.id),
        gte(presence.lastSeenAt, activeSince),
        sql`${presence.viewerUserId} <> ${creator.userId}`,
      )),
      db.select().from(audit).where(scope).orderBy(desc(audit.createdAt)).limit(100),
    ]);
    const platformTotals = new Map(platforms.map(row => [row.platform, row]));
    const reportPlatforms = [...new Set([
      ...creator.socialLinks.map(link => link.platform),
      ...platformTotals.keys(),
    ])].map(provider => {
      const row = platformTotals.get(provider);
      return {
        platform: provider,
        referrals: Number(row?.referrals ?? 0),
        verifiedQtoneLinkVisits: Number(row?.verifiedQtoneLinkVisits ?? 0),
      };
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneCreatorActivityResponse.parse({
      windowDays: 30, rawReferrals: Number(raw.total), verifiedQtoneLinkVisits: Number(raw.verified),
      qualifiedActivities: Number(qualified.total),
      totalRecordedViews: Number(totals?.total ?? 0),
      postViews: Number(postTotals?.views ?? 0),
      postUniqueVisitors: Number(postTotals?.uniqueVisitors ?? 0),
      uniqueVisitors: Number(totals?.uniqueVisitors ?? 0),
      eligibleRewardViews: Number(totals?.eligibleViews ?? 0),
      eligibleUniqueMembers: Number(totals?.eligibleMembers ?? 0),
      activePageViewers: Number(active?.total ?? 0),
      nativeSessions: Number(native.sessions), observedSeconds: Number(native.seconds), completions: Number(native.completed),
      externalVerifiedPlays: null, platforms: reportPlatforms,
      posts: posts.map(post => ({
        contentId: post.contentId,
        title: post.title,
        contentType: post.contentType,
        views: Number(post.views ?? 0),
        uniqueVisitors: Number(post.uniqueVisitors ?? 0),
        eligibleViews: Number(post.eligibleViews ?? 0),
      })),
      recent: recent.map(row => ({
        id: row.id, platform: String(row.afterState?.platform ?? ""), destination: String(row.afterState?.url ?? ""),
        reference: String(row.afterState?.reference ?? ""), source: String(row.afterState?.source ?? ""),
        occurredAt: row.createdAt.toISOString(), memberReference: row.actorId === "anonymous" ? "Anonymous" : `…${row.actorId.slice(-8)}`,
        eligibilityReason: String(row.afterState?.eligibilityReason ?? "unverified_referral"),
        verifiedQtoneLinkVisit: row.afterState?.verifiedQtoneLinkVisit === true,
        verificationReason: String(row.afterState?.verificationReason ?? "not_previously_measured"),
      })),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Creator activity report unavailable");
    res.status(503).json({ error: "Activity could not be loaded. Retry." });
  }
});
export default router;
