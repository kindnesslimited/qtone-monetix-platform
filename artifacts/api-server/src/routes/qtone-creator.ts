import { and, count, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { Router, type IRouter, type Request } from "express";
import {
  CreateQtoneContentBody,
  CreateQtoneContentResponse,
  DeleteQtoneContentParams,
  GetQtoneCreatorDashboardResponse,
  GetQtoneMyCreatorProfileResponse,
  ListQtoneAdminCreatorProfileChangeRequestsResponse,
  ListQtoneMyCreatorProfileChangeRequestsResponse,
  ListQtoneMyContentResponse,
  SaveQtoneMyCreatorProfileBody,
  SaveQtoneMyCreatorProfileResponse,
  UpdateQtoneContentBody,
  UpdateQtoneContentParams,
  UpdateQtoneContentResponse,
} from "@workspace/api-zod";
import {
  db,
  qtoneContentTable,
  qtoneCreatorProfileChangeRequestsTable,
  qtoneCreatorCashoutAllocationsTable,
  qtoneCreatorCashoutRequestsTable,
  qtoneCreatorsTable,
  qtoneImportedPostsTable,
  qtoneMarketRulesTable,
  qtoneMediaAssetsTable,
  qtoneCreatorPeriodRewardsTable,
  qtoneRewardPeriodsTable,
  qtoneUsersTable,
  qtoneViewEventsTable,
  qtonePlaybackSessionsTable,
} from "@workspace/db";
import { getQtoneCreatorForUser, getQtoneUserId, requireQtoneAdmin, requireQtoneAuth, requireQtoneCreator } from "../lib/qtone-auth";
import { reconcileDirectoryLinks, safeDirectoryUrl } from "../lib/creator-directory";
import { canPublishOriginalRelease, ensureOriginalReleaseSchema, readOriginalReleases, writeOriginalRelease } from "../lib/qtone-original-releases";
import { toQtoneCreatorProfile, toQtoneManagedContent } from "../lib/qtone-mappers";
import { QtoneObjectStorage } from "../lib/qtone-object-storage";
import { isCountryInPlatformMarket, resolvePlatformMarket } from "../lib/platform-market";
import { creatorFundCashoutAvailableRwf } from "../lib/qtone-creator-fund";
import { liveCreatorRewards } from "../lib/qtone-live-rewards";
import { reservedCreatorExchange, completedCreatorExchange } from "../lib/fund-exchange";

const router: IRouter = Router();
const storage = new QtoneObjectStorage();
const CONTENT_ASSET_KIND = {
  video: "video",
  short_video: "short_video",
  image: "image",
  audio: "audio",
  text: "text",
} as const;

function toProfileChangeRequest(row: typeof qtoneCreatorProfileChangeRequestsTable.$inferSelect) {
  return {
    id: row.id,
    creatorId: row.creatorId,
    proposedProfile: row.proposedProfile,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    reviewNote: row.reviewNote,
  };
}

function isSafeWebUrl(value: string | null | undefined): boolean {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function profileImageAssetId(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^\/api\/qtone\/media\/([0-9a-f-]{36})$/i.exec(value);
  return match?.[1] ?? null;
}

function isSafeProfileAvatarUrl(value: string | null | undefined): boolean {
  return !value || isSafeWebUrl(value) || profileImageAssetId(value) !== null;
}

async function validAsset(
  assetId: string | null | undefined,
  ownerUserId: string,
  expectedKind: string,
): Promise<boolean> {
  if (!assetId) return true;
  const [asset] = await db.select({
    ownerUserId: qtoneMediaAssetsTable.ownerUserId,
    mediaKind: qtoneMediaAssetsTable.mediaKind,
    status: qtoneMediaAssetsTable.status,
  })
    .from(qtoneMediaAssetsTable)
    .where(eq(qtoneMediaAssetsTable.id, assetId))
    .limit(1);
  return Boolean(
    asset &&
    asset.ownerUserId === ownerUserId &&
    asset.mediaKind === expectedKind &&
    asset.status === "ready",
  );
}

async function deleteUnusedAsset(assetId: string, req: Request) {
  const [asset] = await db.select().from(qtoneMediaAssetsTable)
    .where(eq(qtoneMediaAssetsTable.id, assetId))
    .limit(1);
  if (!asset) return;
  const [reference] = await db.select({ id: qtoneContentTable.id })
    .from(qtoneContentTable)
    .where(or(
      eq(qtoneContentTable.mediaAssetId, assetId),
      eq(qtoneContentTable.thumbnailAssetId, assetId),
    ))
    .limit(1);
  if (reference) return;
  try {
    await storage.deleteFile(asset.objectPath);
    await db.delete(qtoneMediaAssetsTable).where(eq(qtoneMediaAssetsTable.id, assetId));
  } catch (error) {
    req.log.error({ err: error, assetId }, "Unable to remove orphaned QTONE media asset");
  }
}

router.get("/qtone/me/creator-profile", requireQtoneAuth, async (req, res): Promise<void> => {
  const userId = (await getQtoneUserId(req))!;
  try {
    const storedCreator = await getQtoneCreatorForUser(userId);
    const creator = storedCreator && isCountryInPlatformMarket(resolvePlatformMarket(req), storedCreator.countryCode) ? storedCreator : null;
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneMyCreatorProfileResponse.parse(
      creator ? await toQtoneCreatorProfile(creator) : null,
    ));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE creator profile");
    res.status(503).json({ error: "Creator profile could not be loaded." });
  }
});

router.put("/qtone/me/creator-profile", requireQtoneAuth, async (req, res): Promise<void> => {
  const userId = (await getQtoneUserId(req))!;
  const parsed = SaveQtoneMyCreatorProfileBody.safeParse(req.body);
  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => issue.path[0] === "handle")) {
      res.status(400).json({ error: "Choose a QTONE handle with 2–50 letters, numbers, underscores or hyphens. Do not use a social-media URL." });
      return;
    }
    if (parsed.error.issues.some((issue) => issue.path[0] === "countryCode")) {
      res.status(400).json({ error: "Choose a country using its two-letter country code, such as RW, TZ, or US—not a phone dialing code." });
      return;
    }
    res.status(400).json({ error: "Check the required creator profile fields." });
    return;
  }
  const body = parsed.data;
  if (!/^[A-Z]{2}$/.test(body.countryCode.toUpperCase())) {
    res.status(400).json({ error: "Choose a country using its two-letter country code, such as RW, TZ, or US—not a phone dialing code." });
    return;
  }
  if (!isCountryInPlatformMarket(resolvePlatformMarket(req), body.countryCode)) {
    res.status(400).json({
      error: resolvePlatformMarket(req) === "qtone"
        ? "QTONE creator profiles are for Rwanda. Use Monetix for creators in other countries."
        : "Monetix creator profiles are for countries outside Rwanda. Use QTONE for Rwanda.",
    });
    return;
  }
  if (!isSafeProfileAvatarUrl(body.avatarUrl) || body.socialLinks.some((link) => !safeDirectoryUrl(link.platform, link.url))) {
    res.status(400).json({ error: "Use a secure public URL that matches each channel type." });
    return;
  }
  const avatarAssetId = profileImageAssetId(body.avatarUrl);
  if (avatarAssetId && !(await validAsset(avatarAssetId, userId, "image"))) {
    res.status(400).json({ error: "Upload a profile image from your QTONE account before saving it." });
    return;
  }
  try {
    const existing = await getQtoneCreatorForUser(userId);
    if (existing && existing.status !== "active") {
      res.status(403).json({ error: "This QTONE profile is restricted. Contact QTONE support for a review." });
      return;
    }
    const values = {
      userId,
      handle: body.handle.trim().replace(/^@/, "").toLowerCase(),
      displayName: body.displayName.trim(),
      bio: body.bio.trim(),
      countryCode: body.countryCode.toUpperCase(),
      primaryCategory: body.primaryCategory.trim(),
      avatarUrl: body.avatarUrl ?? null,
      socialLinks: reconcileDirectoryLinks(existing?.socialLinks ?? [], body.socialLinks),
      status: "active" as const,
    };
    const creator = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`qtone-profile-save:${userId}`}))`);
      const [locked] = await tx.select().from(qtoneCreatorsTable)
        .where(eq(qtoneCreatorsTable.userId, userId)).for("update");
      if (locked && locked.status !== "active") return null;
      const links = reconcileDirectoryLinks(locked?.socialLinks ?? [], body.socialLinks);
      const [saved] = await tx.insert(qtoneCreatorsTable)
      .values({ ...values, socialLinks: links })
      .onConflictDoUpdate({
        target: qtoneCreatorsTable.userId,
        set: {
          handle: values.handle,
          displayName: values.displayName,
          bio: values.bio,
          countryCode: values.countryCode,
          primaryCategory: values.primaryCategory,
          avatarUrl: values.avatarUrl,
          socialLinks: links,
          updatedAt: new Date(),
        },
      })
      .returning();
      return saved;
    });
    if (!creator) { res.status(403).json({ error: "This creator profile is restricted." }); return; }
    await db.insert(qtoneUsersTable)
      .values({ clerkUserId: userId, role: "creator" })
      .onConflictDoUpdate({
        target: qtoneUsersTable.clerkUserId,
        set: { role: "creator", updatedAt: new Date() },
      });
    // Saving a directory link is not authorization to import or publish external content.
    res.json(SaveQtoneMyCreatorProfileResponse.parse(await toQtoneCreatorProfile(creator)));
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "23505") {
      res.status(409).json({ error: "That creator handle is already taken." });
      return;
    }
    req.log.error({ err: error }, "Unable to save QTONE creator profile");
    res.status(503).json({ error: "Creator profile could not be saved. Please retry." });
  }
});

router.get("/qtone/me/creator-profile-change-requests", requireQtoneAuth, async (req, res): Promise<void> => {
  const userId = (await getQtoneUserId(req))!;
  try {
    const rows = await db.select().from(qtoneCreatorProfileChangeRequestsTable)
      .where(eq(qtoneCreatorProfileChangeRequestsTable.userId, userId))
      .orderBy(desc(qtoneCreatorProfileChangeRequestsTable.createdAt))
      .limit(20);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneMyCreatorProfileChangeRequestsResponse.parse(rows.map(toProfileChangeRequest)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE profile change requests");
    res.status(503).json({ error: "Profile change requests could not be loaded." });
  }
});

router.post("/qtone/me/creator-profile-change-requests", requireQtoneCreator, async (req, res): Promise<void> => {
  res.status(410).json({ error: "Profile edits no longer need administrator approval. Save the changes directly from your signed-in QTONE Studio." });
});

router.post("/qtone/me/creator-profile-change-requests/:requestId/verify", requireQtoneCreator, async (req, res): Promise<void> => {
  res.status(410).json({ error: "Profile edits no longer need a second code or administrator approval. Save the changes directly from your signed-in QTONE Studio." });
});

router.get("/qtone/admin/creator-profile-change-requests", requireQtoneAdmin, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  res.json(ListQtoneAdminCreatorProfileChangeRequestsResponse.parse([]));
});

router.post("/qtone/admin/creator-profile-change-requests/:requestId/decision", requireQtoneAdmin, async (req, res): Promise<void> => {
  res.status(410).json({ error: "The profile approval queue is retired. Verified users manage their profiles directly; administrators use moderation tools only for safety issues." });
});

router.get("/qtone/me/content", requireQtoneCreator, async (req, res): Promise<void> => {
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  try {
    const rows = await db.select().from(qtoneContentTable)
      .where(eq(qtoneContentTable.creatorId, creator.id))
      .orderBy(desc(qtoneContentTable.updatedAt))
      .limit(250);
    res.setHeader("Cache-Control", "private, no-store");
    const releases = await readOriginalReleases(rows.filter(row => row.contentType === "audio").map(row => row.id));
    res.json(ListQtoneMyContentResponse.parse(rows.map(row => ({
      ...toQtoneManagedContent(row), release: releases.get(row.id) ?? null,
    }))));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE creator content");
    res.status(503).json({ error: "Creator content could not be loaded." });
  }
});

router.post("/qtone/me/content", requireQtoneCreator, async (req, res): Promise<void> => {
  const userId = (await getQtoneUserId(req))!;
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  const parsed = CreateQtoneContentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check the title, description, category, and content type." });
    return;
  }
  const body = parsed.data;
  if (body.release && body.contentType !== "audio") {
    res.status(400).json({ error: "Release details belong to music or podcast audio." }); return;
  }
  if (body.contentType === "text" && body.mediaAssetId) {
    res.status(400).json({ error: "Text posts cannot have a media upload. Choose photo, video, or audio instead." });
    return;
  }
  if (body.mediaAssetId && !await validAsset(
    body.mediaAssetId,
    userId,
    CONTENT_ASSET_KIND[body.contentType],
  )) {
    res.status(400).json({ error: "The selected media upload is not ready or does not belong to this creator." });
    return;
  }
  if (body.thumbnailAssetId && !await validAsset(body.thumbnailAssetId, userId, "thumbnail")) {
    res.status(400).json({ error: "The selected thumbnail is not ready or does not belong to this creator." });
    return;
  }
  try {
    await ensureOriginalReleaseSchema();
    const content = await db.transaction(async tx => {
      const [created] = await tx.insert(qtoneContentTable).values({
      creatorId: creator.id,
      title: body.title.trim(),
      description: body.description.trim(),
      category: body.category.trim(),
      contentType: body.contentType,
      mediaAssetId: body.mediaAssetId ?? null,
      thumbnailAssetId: body.thumbnailAssetId ?? null,
      status: "draft",
      }).returning();
      if (body.release) await writeOriginalRelease(tx, created.id, body.release);
      return created;
    });
    res.status(201).json(CreateQtoneContentResponse.parse({ ...toQtoneManagedContent(content), release: body.release ?? null }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to create QTONE content draft");
    res.status(503).json({ error: "The content draft could not be saved." });
  }
});

router.patch("/qtone/me/content/:contentId", requireQtoneCreator, async (req, res): Promise<void> => {
  const userId = (await getQtoneUserId(req))!;
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  const path = UpdateQtoneContentParams.safeParse(req.params);
  const parsed = UpdateQtoneContentBody.safeParse(req.body);
  if (!path.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
    res.status(400).json({ error: "Invalid content update." });
    return;
  }
  try {
    const [current] = await db.select().from(qtoneContentTable)
      .where(and(
        eq(qtoneContentTable.id, path.data.contentId),
        eq(qtoneContentTable.creatorId, creator.id),
      ))
      .limit(1);
    if (!current) {
      res.status(404).json({ error: "Content not found." });
      return;
    }

    const nextType = parsed.data.contentType ?? current.contentType;
    if (parsed.data.release && nextType !== "audio") {
      res.status(400).json({ error: "Release details belong to music or podcast audio." }); return;
    }
    const savedRelease = nextType === "audio" ? (await readOriginalReleases([current.id])).get(current.id) : null;
    const nextRelease = nextType !== "audio" ? null :
      parsed.data.release === undefined ? savedRelease ?? null : parsed.data.release;
    const nextAssetId = parsed.data.mediaAssetId === undefined
      ? current.mediaAssetId
      : parsed.data.mediaAssetId;
    if (nextAssetId && !await validAsset(
      nextAssetId,
      userId,
      CONTENT_ASSET_KIND[nextType],
    )) {
      res.status(400).json({ error: "The selected media upload is not ready or does not belong to this creator." });
      return;
    }
    const nextThumbnailId = parsed.data.thumbnailAssetId === undefined
      ? current.thumbnailAssetId
      : parsed.data.thumbnailAssetId;
    if (nextThumbnailId && !await validAsset(nextThumbnailId, userId, "thumbnail")) {
      res.status(400).json({ error: "The selected thumbnail is not ready or does not belong to this creator." });
      return;
    }
    const hasImportedSource = !nextAssetId && Boolean(current.sourcePlatform && current.sourceUrl);
    const publishRequested = parsed.data.status === "pending_review" || parsed.data.status === "published";
    if ((publishRequested || current.status === "published" && !parsed.data.status) && nextType === "audio" && !hasImportedSource && !canPublishOriginalRelease(nextRelease)) {
      res.status(400).json({ error: "Add the artist, release title and rights declaration, then confirm your permission to publish this audio." }); return;
    }
    if (publishRequested && nextType !== "text" && !nextAssetId && !hasImportedSource) {
      res.status(400).json({ error: "Attach and verify original media before publishing." });
      return;
    }
    if (nextType === "text" && nextAssetId) {
      res.status(400).json({ error: "Text posts cannot contain a media upload." });
      return;
    }

    const hasContentChanges = Object.keys(parsed.data).some((key) => key !== "status");
    const moderationHold = Boolean(current.reviewedBy && current.moderationNote && current.status !== "published");
    const nextStatus = publishRequested ? (moderationHold ? "pending_review" : "published") : parsed.data.status ??
      (hasContentChanges && current.status !== "draft" ? "draft" : current.status);
    const update: Partial<typeof qtoneContentTable.$inferInsert> = {
      ...(parsed.data.title !== undefined ? { title: parsed.data.title.trim() } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description.trim() } : {}),
      ...(parsed.data.category !== undefined ? { category: parsed.data.category.trim() } : {}),
      ...(parsed.data.contentType !== undefined ? { contentType: parsed.data.contentType } : {}),
      ...(parsed.data.mediaAssetId !== undefined ? { mediaAssetId: parsed.data.mediaAssetId } : {}),
      ...(parsed.data.thumbnailAssetId !== undefined ? { thumbnailAssetId: parsed.data.thumbnailAssetId } : {}),
      status: nextStatus,
      moderationNote: moderationHold ? current.moderationNote : null,
      updatedAt: new Date(),
    };
    await ensureOriginalReleaseSchema();
    const content = await db.transaction(async tx => {
      const [saved] = await tx.update(qtoneContentTable).set(update)
        .where(eq(qtoneContentTable.id, current.id)).returning();
      if (parsed.data.release !== undefined || nextType !== current.contentType) {
        await writeOriginalRelease(tx, current.id, nextRelease);
      }
      return saved;
    });
    res.json(UpdateQtoneContentResponse.parse({ ...toQtoneManagedContent(content), release: nextRelease }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to update QTONE content");
    res.status(503).json({ error: "Content could not be updated. Please retry." });
  }
});

router.delete("/qtone/me/content/:contentId", requireQtoneCreator, async (req, res): Promise<void> => {
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  const path = DeleteQtoneContentParams.safeParse(req.params);
  if (!path.success) {
    res.status(400).json({ error: "Invalid content ID." });
    return;
  }
  try {
    const [content] = await db.select().from(qtoneContentTable)
      .where(and(
        eq(qtoneContentTable.id, path.data.contentId),
        eq(qtoneContentTable.creatorId, creator.id),
      ))
      .limit(1);
    if (!content) {
      res.status(404).json({ error: "Content not found." });
      return;
    }
    if (content.sourcePlatform && content.sourcePostId) {
      await db.update(qtoneImportedPostsTable)
        .set({ state: "available", contentId: null, updatedAt: new Date() })
        .where(and(
          eq(qtoneImportedPostsTable.creatorId, creator.id),
          eq(qtoneImportedPostsTable.contentId, content.id),
        ));
    }
    await db.delete(qtoneContentTable).where(eq(qtoneContentTable.id, content.id));
    const assetIds = new Set(
      [content.mediaAssetId, content.thumbnailAssetId].filter((id): id is string => Boolean(id)),
    );
    for (const assetId of assetIds) await deleteUnusedAsset(assetId, req);
    res.status(204).end();
  } catch (error) {
    req.log.error({ err: error }, "Unable to delete QTONE content");
    res.status(503).json({ error: "Content could not be deleted. Please retry." });
  }
});

router.get("/qtone/me/dashboard", requireQtoneCreator, async (req, res): Promise<void> => {
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  try {
    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    dayStart.setUTCDate(dayStart.getUTCDate() - 29);
    const [audienceTotals] = await db.select({
      content: sql<number>`count(distinct ${qtoneViewEventsTable.viewerUserId}) filter (where ${qtoneViewEventsTable.targetType} = 'content')`,
      profile: sql<number>`count(distinct ${qtoneViewEventsTable.viewerUserId}) filter (where ${qtoneViewEventsTable.targetType} = 'creator')`,
    }).from(qtoneViewEventsTable).where(and(eq(qtoneViewEventsTable.creatorId, creator.id),
      sql`${qtoneViewEventsTable.viewerUserId} <> ${creator.userId}`));
    const [qualifiedMembers] = await db.select({
      members: sql<number>`count(distinct ${qtoneViewEventsTable.viewerUserId})`,
    }).from(qtoneViewEventsTable).where(and(eq(qtoneViewEventsTable.creatorId, creator.id),
      inArray(qtoneViewEventsTable.targetType, ["creator", "channel", "content"]),
      eq(qtoneViewEventsTable.rewardQualified, true),
      sql`${qtoneViewEventsTable.viewerUserId} <> ${creator.userId}`));
    const viewDay = sql<string>`to_char(${qtoneViewEventsTable.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
    const dailyViews = await db.select({
      date: viewDay, views: count(),
      members: sql<number>`count(distinct ${qtoneViewEventsTable.viewerUserId})`,
    }).from(qtoneViewEventsTable).where(and(eq(qtoneViewEventsTable.creatorId, creator.id),
      eq(qtoneViewEventsTable.targetType, "content"),
      sql`${qtoneViewEventsTable.viewerUserId} <> ${creator.userId}`,
      sql`${qtoneViewEventsTable.createdAt} >= ${dayStart.toISOString()}`)).groupBy(viewDay);
    const qualifiedDay = viewDay;
    const dailyQualified = await db.select({ date: qualifiedDay, plays: count() })
      .from(qtoneViewEventsTable).where(and(eq(qtoneViewEventsTable.creatorId, creator.id),
        inArray(qtoneViewEventsTable.targetType, ["creator", "channel", "content"]),
        eq(qtoneViewEventsTable.rewardQualified, true),
        sql`${qtoneViewEventsTable.viewerUserId} <> ${creator.userId}`,
        sql`${qtoneViewEventsTable.createdAt} >= ${dayStart.toISOString()}`)).groupBy(qualifiedDay);
    const audience = {
      uniqueContentMembers: Number(audienceTotals?.content ?? 0),
      uniqueProfileMembers: Number(audienceTotals?.profile ?? 0),
      uniqueQualifiedMembers: Number(qualifiedMembers?.members ?? 0),
      daily: Array.from({ length: 30 }, (_, offset) => {
        const date = new Date(dayStart.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
        const views = dailyViews.find(row => row.date === date);
        return { date, contentViews: Number(views?.views ?? 0), uniqueMembers: Number(views?.members ?? 0),
          qualifiedPlays: Number(dailyQualified.find(row => row.date === date)?.plays ?? 0) };
      }),
    };
    const [total] = await db.select({ value: count() }).from(qtoneContentTable)
      .where(eq(qtoneContentTable.creatorId, creator.id));
    const [published] = await db.select({ value: count() }).from(qtoneContentTable)
      .where(and(eq(qtoneContentTable.creatorId, creator.id), eq(qtoneContentTable.status, "published")));
    const [pending] = await db.select({ value: count() }).from(qtoneContentTable)
      .where(and(eq(qtoneContentTable.creatorId, creator.id), eq(qtoneContentTable.status, "pending_review")));
    const [viewTotals] = await db.select({
      views: count(),
      qualified: sql<number>`count(*) filter (where ${qtoneViewEventsTable.rewardQualified})::int`,
    }).from(qtoneViewEventsTable).where(and(
      eq(qtoneViewEventsTable.creatorId, creator.id),
      inArray(qtoneViewEventsTable.targetType, ["creator", "channel", "content"]),
      sql`${qtoneViewEventsTable.viewerUserId} <> ${creator.userId}`,
    ));
    const [enabledMarket] = await db.select({ countryCode: qtoneMarketRulesTable.countryCode })
      .from(qtoneMarketRulesTable)
      .where(eq(qtoneMarketRulesTable.paymentsEnabled, true))
      .limit(1);
    res.setHeader("Cache-Control", "private, no-store");
    const rewardRows = await db.select({
      id: qtoneCreatorPeriodRewardsTable.id,
      currencyCode: qtoneRewardPeriodsTable.currencyCode,
      currencyExponent: qtoneRewardPeriodsTable.currencyExponent,
      status: qtoneCreatorPeriodRewardsTable.status,
      amountMinor: qtoneCreatorPeriodRewardsTable.amountMinor,
      startsAt: qtoneRewardPeriodsTable.periodStart,
      endsAt: qtoneRewardPeriodsTable.periodEnd,
      qualifiedViews: qtoneCreatorPeriodRewardsTable.qualifiedViews,
    }).from(qtoneCreatorPeriodRewardsTable)
      .innerJoin(qtoneRewardPeriodsTable, eq(qtoneCreatorPeriodRewardsTable.periodId, qtoneRewardPeriodsTable.id))
      .where(eq(qtoneCreatorPeriodRewardsTable.creatorId, creator.id));
    const availableRewardIds = rewardRows.map((reward) => reward.id);
    const payoutAllocations = availableRewardIds.length
      ? await db.select({
          rewardId: qtoneCreatorCashoutAllocationsTable.rewardId,
          amountMinor: qtoneCreatorCashoutAllocationsTable.amountMinor,
          requestStatus: qtoneCreatorCashoutRequestsTable.status,
        }).from(qtoneCreatorCashoutAllocationsTable)
          .innerJoin(
            qtoneCreatorCashoutRequestsTable,
            eq(qtoneCreatorCashoutAllocationsTable.cashoutRequestId, qtoneCreatorCashoutRequestsTable.id),
          )
          .where(and(
            inArray(qtoneCreatorCashoutAllocationsTable.rewardId, availableRewardIds),
            inArray(qtoneCreatorCashoutRequestsTable.status, ["requested", "starting", "awaiting_debit", "processing", "review", "paid"]),
          ))
      : [];
    const paidByReward = new Map<string, number>();
    const reservedByReward = new Map<string, number>();
    for (const allocation of payoutAllocations) {
      const totals = allocation.requestStatus === "paid" ? paidByReward : reservedByReward;
      totals.set(allocation.rewardId, (totals.get(allocation.rewardId) ?? 0) + allocation.amountMinor);
    }
    const earningsByCurrency = new Map<string, {
      currencyCode: string; currencyExponent: number;
      estimatedMinor: number; liveEstimateMinor: number; confirmedMinor: number; availableMinor: number; reservedMinor: number; paidMinor: number;
    }>();
    for (const reward of rewardRows) {
      const current = earningsByCurrency.get(reward.currencyCode) ?? {
        currencyCode: reward.currencyCode,
        currencyExponent: reward.currencyExponent,
        estimatedMinor: 0,
        liveEstimateMinor: 0,
        confirmedMinor: 0,
        availableMinor: 0,
        reservedMinor: 0,
        paidMinor: 0,
      };
      if (reward.status === "estimated" || reward.status === "pending") current.estimatedMinor += reward.amountMinor;
      if (reward.status === "confirmed") current.confirmedMinor += reward.amountMinor;
      if (reward.status === "available") {
        current.paidMinor += paidByReward.get(reward.id) ?? 0;
        current.reservedMinor += reservedByReward.get(reward.id) ?? 0;
        current.availableMinor += Math.max(
          0,
          reward.amountMinor - (paidByReward.get(reward.id) ?? 0) - (reservedByReward.get(reward.id) ?? 0),
        );
      }
      if (reward.status === "paid") current.paidMinor += reward.amountMinor;
      earningsByCurrency.set(reward.currencyCode, current);
    }
    if (resolvePlatformMarket(req) === "qtone") {
      const { live, backing } = await db.transaction(async tx => ({
        live: await liveCreatorRewards(tx),
        backing: await creatorFundCashoutAvailableRwf(tx),
      }), { isolationLevel: "repeatable read", accessMode: "read only" });
      const estimate = live.allocations.find(row => row.creatorId === creator.id)?.amountMinor ?? 0;
      const rwf = earningsByCurrency.get("RWF") ?? {
        currencyCode: "RWF", currencyExponent: 0, estimatedMinor: 0, liveEstimateMinor: 0,
        confirmedMinor: 0, availableMinor: 0, reservedMinor: 0, paidMinor: 0,
      };
      rwf.liveEstimateMinor = estimate;
      rwf.availableMinor = Math.min(Math.max(0, rwf.availableMinor + estimate - await reservedCreatorExchange(db, creator.id, "RWF")),
        backing);
      earningsByCurrency.set("RWF", rwf);
    }
    for (const [currency, earning] of earningsByCurrency) {
      const converted = await reservedCreatorExchange(db, creator.id, currency);
      const paidConverted = await completedCreatorExchange(db, creator.id, currency);
      if (!(currency === "RWF" && resolvePlatformMarket(req) === "qtone")) {
        earning.availableMinor = Math.max(0, earning.availableMinor - converted);
      }
      earning.reservedMinor += Math.max(0, converted - paidConverted);
      earning.paidMinor += paidConverted;
    }
    res.json(GetQtoneCreatorDashboardResponse.parse({
      audience,
      creator: await toQtoneCreatorProfile(creator),
      totalContent: Number(total?.value ?? 0),
      publishedContent: Number(published?.value ?? 0),
      pendingReview: Number(pending?.value ?? 0),
       totalViews: Number(viewTotals?.views ?? 0),
       qualifiedViews: Number(viewTotals?.qualified ?? 0),
      earnings: [...earningsByCurrency.values()],
      rewardPeriods: rewardRows.map(reward => ({
        id: reward.id,
        periodName: `${reward.startsAt.toISOString().slice(0, 10)} – ${reward.endsAt.toISOString().slice(0, 10)}`,
        startsAt: reward.startsAt.toISOString(),
        endsAt: reward.endsAt.toISOString(),
        currencyCode: reward.currencyCode,
        currencyExponent: reward.currencyExponent,
        qualifiedViews: reward.qualifiedViews,
        amountMinor: reward.amountMinor,
        status: reward.status,
        availableMinor: reward.status === "available"
          ? Math.max(0, reward.amountMinor - (paidByReward.get(reward.id) ?? 0) - (reservedByReward.get(reward.id) ?? 0)) : 0,
        reservedMinor: reward.status === "available" ? reservedByReward.get(reward.id) ?? 0 : 0,
        paidMinor: reward.status === "paid" ? reward.amountMinor : paidByReward.get(reward.id) ?? 0,
      })).sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
      bundlePaymentsReady: Boolean(enabledMarket),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE creator dashboard");
    res.status(503).json({ error: "Creator dashboard could not be loaded." });
  }
});

export default router;
