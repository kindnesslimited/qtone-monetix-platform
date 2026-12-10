import { Router, type IRouter, type Request, type Response } from "express";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import {
  db, qtoneCreatorsTable, qtoneContentTable, qtoneMediaAssetsTable,
  ayrsharePublicationsTable as publications,
} from "@workspace/db";
import {
  GetQtoneAyrshareResponse, ConnectQtoneAyrshareResponse,
  PublishQtoneAyrshareBody, PublishQtoneAyrshareResponse,
} from "@workspace/api-zod";
import { requireQtoneCreator } from "../lib/qtone-auth";
import { ayrshareConfigured, ayrshareDeletePost, ayrshareRequest, AyrshareError, safeLinkingUrl, linkedAyrshareAccounts } from "../lib/ayrshare";
import { ensureAyrshareSchema, existingAyrshareProfile, provisionAyrshareProfile, profileKey, AyrshareReconciliationError, refreshAyrshareCreatorMetrics } from "../lib/ayrshare-store";
import { QtoneObjectStorage } from "../lib/qtone-object-storage";
import { validAyrshareScheduleAt } from "../lib/ayrshare-schedule";

const router: IRouter = Router();
const storage = new QtoneObjectStorage();
const creatorPublicationPageSize = 30;
type Creator = typeof qtoneCreatorsTable.$inferSelect;
function fail(req: Request, res: Response, error: unknown) {
  // Provider responses can contain credentials. Log only normalized metadata.
  req.log.warn({ provider: "ayrshare", httpStatus: error instanceof AyrshareError ? error.httpStatus : undefined }, "Social operation unavailable");
  res.status(error instanceof AyrshareReconciliationError ? 409 : 503).json({
    error: error instanceof AyrshareReconciliationError
      ? "Profile setup needs administrator reconciliation. No duplicate profile was created."
      : "Ayrshare is unavailable. Check your plan and connection settings, then retry.",
  });
}

router.get("/qtone/me/ayrshare", requireQtoneCreator, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    await ensureAyrshareSchema();
    const creator = res.locals.qtoneCreator as Creator;
    const requestedPage = Math.max(1, Math.min(10_000, Number.parseInt(String(req.query.page ?? "1"), 10) || 1));
    if (!ayrshareConfigured()) {
      res.json(GetQtoneAyrshareResponse.parse({
        configured: false, profileState: "not_created", accounts: [], publications: [],
        publicationTotal: 0, publicationPage: 1, publicationTotalPages: 1,
        totalViewCount: 0, totalImpressionCount: 0,
      })); return;
    }
    const row = await existingAyrshareProfile(creator.id);
    const accounts = row?.state === "ready" ? linkedAyrshareAccounts(await ayrshareRequest("/user", profileKey(row))) : [];
    const [summary] = await db.select({
      total: count(),
      views: sql<number>`coalesce(sum(${publications.viewCount}), 0)`,
      impressions: sql<number>`coalesce(sum(${publications.impressionCount}), 0)`,
    }).from(publications).where(eq(publications.creatorId, creator.id));
    const total = Number(summary?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / creatorPublicationPageSize));
    const page = Math.min(requestedPage, totalPages);
    const history = await db.select({
      id: publications.id, contentId: publications.contentId, title: qtoneContentTable.title,
      platform: publications.platformsKey, state: publications.state, message: publications.message,
      scheduledAt: publications.scheduledAt, viewCount: publications.viewCount,
      impressionCount: publications.impressionCount, reachCount: publications.reachCount,
      likeCount: publications.likeCount, commentCount: publications.commentCount,
      shareCount: publications.shareCount, metricsState: publications.metricsState,
      metricsUpdatedAt: publications.metricsUpdatedAt, createdAt: publications.createdAt,
    }).from(publications)
      .innerJoin(qtoneContentTable, eq(qtoneContentTable.id, publications.contentId))
      .where(eq(publications.creatorId, creator.id))
      .orderBy(desc(publications.createdAt)).limit(creatorPublicationPageSize).offset((page - 1) * creatorPublicationPageSize);
    res.json(GetQtoneAyrshareResponse.parse({
      configured: true, profileState: row?.state ?? "not_created", accounts,
      publications: history, publicationTotal: total, publicationPage: page,
      publicationTotalPages: totalPages, totalViewCount: Number(summary?.views ?? 0),
      totalImpressionCount: Number(summary?.impressions ?? 0),
    }));
  } catch (error) { fail(req, res, error); }
});

router.post("/qtone/me/ayrshare/connect", requireQtoneCreator, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    if (!ayrshareConfigured()) throw new AyrshareError(503);
    const creator = res.locals.qtoneCreator as Creator;
    const row = await provisionAyrshareProfile(creator.id);
    const session = await ayrshareRequest("/profiles/link-sessions", profileKey(row), {});
    res.json(ConnectQtoneAyrshareResponse.parse({ url: safeLinkingUrl(session.url) }));
  } catch (error) { fail(req, res, error); }
});

router.post("/qtone/me/ayrshare/publish", requireQtoneCreator, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const input = PublishQtoneAyrshareBody.safeParse(req.body);
  if (!input.success || !input.data.rightsConfirmed || !input.data.publicPostingConfirmed) {
    res.status(400).json({ error: "Select platforms, confirm your publishing rights and acknowledge public access." }); return;
  }
  const creator = res.locals.qtoneCreator as Creator;
  const scheduledAt = input.data.scheduledAt ? new Date(input.data.scheduledAt) : null;
  if (!validAyrshareScheduleAt(scheduledAt)) {
    res.status(400).json({ error: "Choose a publishing time at least two minutes from now and within the next year." }); return;
  }
  try {
    await ensureAyrshareSchema();
    const row = await existingAyrshareProfile(creator.id);
    if (!row || row.state !== "ready") {
      res.status(409).json({ error: "Connect your social accounts first." }); return;
    }
    const key = profileKey(row);
    const platforms = [...new Set(input.data.platforms)].sort();
    const active = new Set(linkedAyrshareAccounts(await ayrshareRequest("/user", key)).map(a => a.platform));
    if (platforms.some(p => !active.has(p))) {
      res.status(409).json({ error: "One or more selected accounts are no longer connected." }); return;
    }
    const [content] = await db.select().from(qtoneContentTable).where(and(
      eq(qtoneContentTable.id, input.data.contentId),
      eq(qtoneContentTable.creatorId, creator.id),
      eq(qtoneContentTable.status, "published"),
    )).limit(1);
    if (!content || content.sourcePlatform) {
      res.status(404).json({ error: "Choose your own published original post, not an imported post." }); return;
    }
    if (content.contentType === "audio" || !content.mediaAssetId && content.contentType !== "text") {
      res.status(400).json({ error: "Select a text, photo or video post. Music distribution is not supported by Ayrshare." }); return;
    }
    if (platforms.includes("instagram") && content.contentType === "text") {
      res.status(400).json({ error: "Instagram publishing requires a photo or video." }); return;
    }
    if ((["tiktok", "youtube", "snapchat"] as const).some(p => platforms.includes(p) && !["video", "short_video"].includes(content.contentType))) {
      res.status(400).json({ error: "TikTok, YouTube and Snapchat publishing require a video post." }); return;
    }
    let mediaUrl: string | undefined;
    if (content.mediaAssetId) {
      const [asset] = await db.select().from(qtoneMediaAssetsTable).where(and(
        eq(qtoneMediaAssetsTable.id, content.mediaAssetId),
        eq(qtoneMediaAssetsTable.ownerUserId, creator.userId),
        eq(qtoneMediaAssetsTable.status, "ready"),
      )).limit(1);
      if (!asset) { res.status(400).json({ error: "Original upload is not available." }); return; }
      // Only the explicitly selected owned asset is shared, via an expiring URL.
      mediaUrl = await storage.createSocialReadUrl(asset.objectPath);
    }
    const reservation = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ayrshare-post:${content.id}`}))`);
      const previous = await tx.select().from(publications).where(and(
        eq(publications.contentId, content.id), inArray(publications.platformsKey, platforms),
        inArray(publications.state, ["unknown", "scheduled", "submitted", "published"]),
      )).limit(1);
      if (previous.length) return { previous: previous[0], ids: [] as string[] };
      const rows = await tx.insert(publications).values(platforms.map(platform => ({
        creatorId: creator.id, contentId: content.id, platformsKey: platform,
        state: "unknown" as const, message: "Awaiting provider confirmation. Do not resubmit.",
      }))).returning({ id: publications.id });
      return { previous: null, ids: rows.map(r => r.id) };
    });
    if (reservation.previous) {
      res.json(PublishQtoneAyrshareResponse.parse({
        state: reservation.previous.state,
        message: `A selected platform already has a submission: ${reservation.previous.message}`,
      })); return;
    }
    let state: "scheduled" | "submitted" | "failed" | "unknown" = "unknown";
    let message = "Provider response is uncertain. Do not resubmit; check your social account first.";
    let ayrsharePostId: string | null = null;
    const platformResults = new Map<string, { state: "scheduled" | "submitted" | "failed" | "unknown"; message: string; id: string | null }>();
    try {
      const result = await ayrshareRequest("/post", key, {
        post: [content.title, content.description].filter(Boolean).join("\n\n"),
        platforms, idempotencyKey: reservation.ids[0],
        ...(scheduledAt ? { scheduleDate: scheduledAt.toISOString() } : {}),
        ...(mediaUrl ? { mediaUrls: [mediaUrl], isVideo: ["video", "short_video"].includes(content.contentType) } : {}),
        ...(platforms.includes("youtube") ? { youTubeOptions: { title: content.title, visibility: "public" } } : {}),
      });
      ayrsharePostId = typeof result.id === "string" ? result.id : null;
      const results = Array.isArray(result.postIds) ? result.postIds : [];
      for (const platform of platforms) {
        const post = results.find(item => item && typeof item === "object" && item.platform === platform) as Record<string, unknown> | undefined;
        if (post?.status === "success" || post?.status === "scheduled" || result.status === "scheduled") {
          const isScheduled = post?.status === "scheduled" || result.status === "scheduled" || Boolean(scheduledAt);
          if (isScheduled && !ayrsharePostId) {
            platformResults.set(platform, {
              state: "unknown",
              message: "Ayrshare accepted a schedule but did not return its cancellation reference. Check the social account before retrying.",
              id: typeof post?.id === "string" ? post.id : null,
            });
            continue;
          }
          platformResults.set(platform, {
            state: isScheduled ? "scheduled" : "submitted",
            message: isScheduled ? "Scheduled with Ayrshare. Check the social account for final publication." : "Accepted by Ayrshare. Check the social account for final publication.",
            id: typeof post?.id === "string" ? post.id : null,
          });
        } else if (post?.status === "error" || result.status === "error") {
          platformResults.set(platform, { state: "failed", message: "Ayrshare rejected this platform submission.", id: null });
        } else {
          platformResults.set(platform, { state: "unknown", message: "Provider result was unclear; do not resubmit until you check the social account.", id: null });
        }
      }
      state = [...platformResults.values()].some(p => p.state === "scheduled")
        ? "scheduled"
        : [...platformResults.values()].some(p => p.state === "submitted")
          ? "submitted"
        : [...platformResults.values()].every(p => p.state === "failed") ? "failed" : "unknown";
      message = state === "scheduled"
        ? "Scheduled for the selected time. Ayrshare will publish to the connected accounts."
        : state === "submitted"
        ? "Some submissions were accepted by Ayrshare. Check each social account for final publication."
        : state === "failed"
          ? "Ayrshare rejected the selected submissions. Check the recorded result before trying again."
          : "Ayrshare's result was unclear. Check the social accounts before any retry.";
    } catch (error) {
      // A timeout, partial provider error, or server failure can follow a successful
      // external side effect. Preserve the reservation; never replay automatically.
      if (error instanceof AyrshareError && ((error.httpStatus >= 400 && error.httpStatus < 500) || error.httpStatus === 200 && error.code !== undefined)) {
        state = "failed";
        message = "Ayrshare returned a publishing error. Check each selected account before requesting a retry.";
      }
    }
    await Promise.all(reservation.ids.map(async id => {
      const platform = platforms[reservation.ids.indexOf(id)]!;
      const result = platformResults.get(platform);
      await db.update(publications).set({
        state: result?.state ?? state,
        message: result?.message ?? message,
        providerPostId: result?.id ?? null,
        ayrsharePostId,
        scheduledAt: result?.state === "scheduled" ? scheduledAt : null,
      }).where(eq(publications.id, id));
    }));
    res.json(PublishQtoneAyrshareResponse.parse({ state, message }));
  } catch (error) { fail(req, res, error); }
});

router.post("/qtone/me/ayrshare/metrics", requireQtoneCreator, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const creator = res.locals.qtoneCreator as Creator;
  try {
    const result = await refreshAyrshareCreatorMetrics(creator.id);
    res.json(result);
  } catch (error) { fail(req, res, error); }
});

router.delete("/qtone/me/ayrshare/publications/:publicationId", requireQtoneCreator, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const creator = res.locals.qtoneCreator as Creator;
  const publicationId = Array.isArray(req.params.publicationId) ? req.params.publicationId[0] : req.params.publicationId;
  if (!publicationId || !/^[0-9a-f-]{36}$/i.test(publicationId)) {
    res.status(404).json({ error: "Scheduled post not found." }); return;
  }
  try {
    await ensureAyrshareSchema();
    const [publication] = await db.select().from(publications).where(and(
      eq(publications.id, publicationId),
      eq(publications.creatorId, creator.id),
    )).limit(1);
    if (!publication) { res.status(404).json({ error: "Scheduled post not found." }); return; }
    if (publication.state !== "scheduled" || !publication.ayrsharePostId) {
      res.status(409).json({ error: "This post is no longer scheduled." }); return;
    }
    const profile = await existingAyrshareProfile(creator.id);
    if (!profile) { res.status(503).json({ error: "The connected social profile is not available." }); return; }
    await ayrshareDeletePost(profileKey(profile), publication.ayrsharePostId);
    await db.update(publications).set({ state: "cancelled", message: "Scheduled post cancelled." })
      .where(and(eq(publications.ayrsharePostId, publication.ayrsharePostId), eq(publications.creatorId, creator.id), eq(publications.state, "scheduled")));
    res.json({ state: "cancelled" });
  } catch (error) { fail(req, res, error); }
});

export default router;
