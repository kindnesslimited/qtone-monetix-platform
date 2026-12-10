import { isQtoneAccountRemoved } from "../lib/qtone-account-controls";
import { and, count, desc, eq, gte, ilike, lt, ne, or, sql } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import { Router, type IRouter, type Request } from "express";
import {
  GetQtoneAdminAyrshareReportResponse,
  RefreshQtoneAdminAyrshareMetricsBody,
  RefreshQtoneAdminAyrshareMetricsResponse,
  GetQtoneAdminDashboardResponse,
  GetQtoneAdminContentViewsQueryParams,
  GetQtoneAdminContentViewsResponse,
  ListQtoneAdminContentQueryParams,
  ListQtoneAdminContentResponse,
  ListQtoneAdminCreatorsQueryParams,
  ListQtoneAdminCreatorsResponse,
  ListQtoneMarketRulesResponse,
  ListQtoneAdminPayoutFeeRulesResponse,
  ReviewQtoneContentBody,
  ReviewQtoneContentParams,
  ReviewQtoneContentResponse,
  SaveQtoneMarketRulesBody,
  SaveQtoneMarketRulesResponse,
  SaveQtoneAdminPayoutFeeRulesBody,
  SaveQtoneAdminPayoutFeeRulesResponse,
  UpdateQtoneCreatorStatusBody,
  UpdateQtoneCreatorStatusParams,
  UpdateQtoneCreatorStatusResponse,
} from "@workspace/api-zod";
import {
  db,
  qtoneAdminAuditTable,
  qtoneContentTable,
  qtoneCreatorsTable,
  qtoneMediaAssetsTable,
  qtonePlaybackSessionsTable,
  qtoneCreatorInvitationsTable,
  qtoneCreatorPayoutFeeRulesTable,
  qtoneMarketRulesTable,
  qtoneUsersTable,
  ayrsharePublicationsTable,
} from "@workspace/db";
import { requireQtoneAdmin, getQtoneUserId } from "../lib/qtone-auth";
import { ayrshareDeletePost } from "../lib/ayrshare";
import { ensureAyrshareSchema, existingAyrshareProfile, profileKey, refreshAyrshareCreatorMetrics } from "../lib/ayrshare-store";
import { publicCreatorMarketFilter } from "../lib/monetix-broadcaster-profiles";
import { importPublicYoutubeFeed } from "../lib/qtone-youtube-feed";
import { resolvePlatformMarket } from "../lib/platform-market";
import { toQtoneAdminCreator, toQtoneManagedContent } from "../lib/qtone-mappers";
import { reconcileDirectoryLinks, safeDirectoryUrl } from "../lib/creator-directory";
import { getBeSoftConnection } from "../lib/besoft";
import {
  DEFAULT_QTONE_PAYOUT_FEE_RULES,
  listQtonePayoutFeeRules,
  majorAmountFromPayoutFee,
} from "../lib/qtone-payout-fees";

const router: IRouter = Router();
const socialReportPageSize = 50;
function creatorMarketFilter(req: Request) {
  return resolvePlatformMarket(req) === "qtone"
    ? eq(qtoneCreatorsTable.countryCode, "RW")
    : or(ne(qtoneCreatorsTable.countryCode, "RW"),
      sql`regexp_replace(lower(${qtoneCreatorsTable.handle}), '[^a-z0-9]', '', 'g') in ('bb', 'bnb', 'bbkigali', 'bnbkigali', 'bbkigalifm')`)!;
}
function contentMarketFilter(req: Request) {
  return sql`${qtoneContentTable.creatorId} in (${db.select({ id: qtoneCreatorsTable.id })
    .from(qtoneCreatorsTable).where(creatorMarketFilter(req))})`;
}
function safeHttpUrl(value: string | null | undefined): boolean {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function profileImageAssetId(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^\/api\/qtone\/media\/([0-9a-f-]{36})$/i.exec(value)?.[1] ?? null;
}

router.get("/qtone/admin/ayrshare", requireQtoneAdmin, async (req, res): Promise<void> => {
  const today = new Date();
  const defaultTo = today.toISOString().slice(0, 10);
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 29);
  const defaultFrom = start.toISOString().slice(0, 10);
  const fromText = typeof req.query.from === "string" ? req.query.from : defaultFrom;
  const toText = typeof req.query.to === "string" ? req.query.to : defaultTo;
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 120) : "";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(req.query.page ?? "1"), 10) || 1));
  const validDate = (value: string | undefined) => {
    if (!value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!validDate(fromText) || !validDate(toText) || fromText > toText ||
    new Date(`${toText}T00:00:00.000Z`).getTime() - new Date(`${fromText}T00:00:00.000Z`).getTime() > 366 * 24 * 60 * 60_000) {
    res.status(400).json({ error: "Choose a valid publication date range." }); return;
  }
  try {
    await ensureAyrshareSchema();
    const filters = [creatorMarketFilter(req)];
    if (fromText) filters.push(gte(ayrsharePublicationsTable.createdAt, new Date(`${fromText}T00:00:00.000Z`)));
    if (toText) {
      const end = new Date(`${toText}T00:00:00.000Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      filters.push(lt(ayrsharePublicationsTable.createdAt, end));
    }
    if (search) {
      const term = `%${search}%`;
      filters.push(or(
        ilike(qtoneContentTable.title, term),
        ilike(qtoneCreatorsTable.displayName, term),
        ilike(qtoneCreatorsTable.handle, term),
        ilike(ayrsharePublicationsTable.platformsKey, term),
        ilike(ayrsharePublicationsTable.state, term),
      )!);
    }
    const where = and(...filters);
    const [totals] = await db.select({
      total: count(),
      scheduled: sql<number>`count(*) filter (where ${ayrsharePublicationsTable.state} = 'scheduled')`,
      published: sql<number>`count(*) filter (where ${ayrsharePublicationsTable.state} in ('submitted', 'published'))`,
      failed: sql<number>`count(*) filter (where ${ayrsharePublicationsTable.state} = 'failed')`,
      views: sql<number>`coalesce(sum(${ayrsharePublicationsTable.viewCount}), 0)`,
      impressions: sql<number>`coalesce(sum(${ayrsharePublicationsTable.impressionCount}), 0)`,
    }).from(ayrsharePublicationsTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneCreatorsTable.id, ayrsharePublicationsTable.creatorId))
      .innerJoin(qtoneContentTable, eq(qtoneContentTable.id, ayrsharePublicationsTable.contentId))
      .where(where);
    const totalPosts = Number(totals?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalPosts / socialReportPageSize));
    const reportPage = Math.min(page, totalPages);
    const rows = await db.select({
      id: ayrsharePublicationsTable.id,
      contentId: ayrsharePublicationsTable.contentId,
      title: qtoneContentTable.title,
      platform: ayrsharePublicationsTable.platformsKey,
      state: ayrsharePublicationsTable.state,
      message: ayrsharePublicationsTable.message,
      scheduledAt: ayrsharePublicationsTable.scheduledAt,
      viewCount: ayrsharePublicationsTable.viewCount,
      impressionCount: ayrsharePublicationsTable.impressionCount,
      reachCount: ayrsharePublicationsTable.reachCount,
      likeCount: ayrsharePublicationsTable.likeCount,
      commentCount: ayrsharePublicationsTable.commentCount,
      shareCount: ayrsharePublicationsTable.shareCount,
      metricsState: ayrsharePublicationsTable.metricsState,
      metricsUpdatedAt: ayrsharePublicationsTable.metricsUpdatedAt,
      createdAt: ayrsharePublicationsTable.createdAt,
      creatorId: qtoneCreatorsTable.id,
      creatorName: qtoneCreatorsTable.displayName,
      creatorHandle: qtoneCreatorsTable.handle,
    }).from(ayrsharePublicationsTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneCreatorsTable.id, ayrsharePublicationsTable.creatorId))
      .innerJoin(qtoneContentTable, eq(qtoneContentTable.id, ayrsharePublicationsTable.contentId))
      .where(where)
      .orderBy(desc(ayrsharePublicationsTable.createdAt))
      .limit(socialReportPageSize)
      .offset((reportPage - 1) * socialReportPageSize);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneAdminAyrshareReportResponse.parse({
      generatedAt: new Date(), totalPosts,
      scheduledPosts: Number(totals?.scheduled ?? 0),
      publishedPosts: Number(totals?.published ?? 0),
      failedPosts: Number(totals?.failed ?? 0),
      viewCount: Number(totals?.views ?? 0),
      impressionCount: Number(totals?.impressions ?? 0),
      page: reportPage, totalPages, rows,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load social publishing report");
    res.status(503).json({ error: "Social publishing report could not be loaded." });
  }
});

router.post("/qtone/admin/ayrshare/metrics", requireQtoneAdmin, async (req, res): Promise<void> => {
  const input = RefreshQtoneAdminAyrshareMetricsBody.safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: "Choose a valid creator." }); return; }
  try {
    const [creator] = await db.select({ id: qtoneCreatorsTable.id })
      .from(qtoneCreatorsTable)
      .where(and(eq(qtoneCreatorsTable.id, input.data.creatorId), creatorMarketFilter(req)))
      .limit(1);
    if (!creator) { res.status(404).json({ error: "Creator not found." }); return; }
    const result = await refreshAyrshareCreatorMetrics(creator.id);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(RefreshQtoneAdminAyrshareMetricsResponse.parse(result));
  } catch (error) {
    req.log.warn({ provider: "ayrshare" }, "Unable to refresh social metrics");
    res.status(error instanceof Error && error.name === "AyrshareReconciliationError" ? 409 : 503)
      .json({ error: "Social metrics could not be refreshed. Existing reports are unchanged." });
  }
});

router.delete("/qtone/admin/ayrshare/:publicationId", requireQtoneAdmin, async (req, res): Promise<void> => {
  const publicationId = Array.isArray(req.params.publicationId) ? req.params.publicationId[0] : req.params.publicationId;
  if (!publicationId || !/^[0-9a-f-]{36}$/i.test(publicationId)) {
    res.status(404).json({ error: "Scheduled post not found." }); return;
  }
  try {
    await ensureAyrshareSchema();
    const [row] = await db.select({
      id: ayrsharePublicationsTable.id,
      creatorId: ayrsharePublicationsTable.creatorId,
      state: ayrsharePublicationsTable.state,
      ayrsharePostId: ayrsharePublicationsTable.ayrsharePostId,
    }).from(ayrsharePublicationsTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneCreatorsTable.id, ayrsharePublicationsTable.creatorId))
      .where(and(eq(ayrsharePublicationsTable.id, publicationId), creatorMarketFilter(req)))
      .limit(1);
    if (!row) { res.status(404).json({ error: "Scheduled post not found." }); return; }
    if (row.state !== "scheduled" || !row.ayrsharePostId) {
      res.status(409).json({ error: "This post is no longer scheduled." }); return;
    }
    const scheduledPostId = row.ayrsharePostId;
    const profile = await existingAyrshareProfile(row.creatorId);
    if (!profile) { res.status(503).json({ error: "The creator's connected profile is not available." }); return; }
    await ayrshareDeletePost(profileKey(profile), scheduledPostId);
    const actorId = await getQtoneUserId(req) ?? "unknown";
    await db.transaction(async tx => {
      await tx.update(ayrsharePublicationsTable)
        .set({ state: "cancelled", message: "Scheduled post cancelled by an administrator." })
        .where(and(
          eq(ayrsharePublicationsTable.creatorId, row.creatorId),
          eq(ayrsharePublicationsTable.ayrsharePostId, scheduledPostId),
          eq(ayrsharePublicationsTable.state, "scheduled"),
        ));
      await tx.insert(qtoneAdminAuditTable).values({
        actorId, action: "social_publication_cancelled", entityType: "social_publication",
        entityId: row.id, beforeState: { state: "scheduled" }, afterState: { state: "cancelled" },
        note: "Ayrshare scheduled post cancelled by an administrator.",
      });
    });
    res.json({ state: "cancelled" });
  } catch (error) {
    req.log.warn({ provider: "ayrshare" }, "Unable to cancel scheduled social post");
    res.status(503).json({ error: "The provider did not confirm cancellation. Check the social account before retrying." });
  }
});

const MARKET_DEFAULT = {
  countryCode: "RW",
  countryName: "Rwanda",
  currencyCode: "RWF",
  paymentProvider: "not_configured" as const,
  paymentsEnabled: false,
  customerSavingsBps: 0,
  creatorPoolBps: 200,
  qtoneRevenueBps: 0,
};

router.get("/qtone/admin/dashboard", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    const [creatorCount] = await db.select({ value: count() }).from(qtoneCreatorsTable).where(creatorMarketFilter(req));
    const [viewerCount] = await db.select({ value: count() }).from(qtoneUsersTable)
      .where(and(eq(qtoneUsersTable.role, "viewer"), resolvePlatformMarket(req) === "qtone" ? eq(qtoneUsersTable.countryCode, "RW") : ne(qtoneUsersTable.countryCode, "RW")));
    const [contentCount] = await db.select({ value: count() }).from(qtoneContentTable).where(contentMarketFilter(req));
    const [publishedContent] = await db.select({ value: count() }).from(qtoneContentTable)
      .where(and(eq(qtoneContentTable.status, "published"), contentMarketFilter(req)));
    const [pendingReview] = await db.select({ value: count() }).from(qtoneContentTable)
      .where(and(eq(qtoneContentTable.status, "pending_review"), contentMarketFilter(req)));
    const [contentViews] = await db.select({
      value: sql<number>`coalesce(sum(${qtoneContentTable.views}), 0)`,
    }).from(qtoneContentTable).where(contentMarketFilter(req));
    const [qualifiedViews] = await db.select({
      value: sql<number>`coalesce(sum(${qtoneContentTable.qualifiedViews}), 0)`,
    }).from(qtoneContentTable).where(contentMarketFilter(req));
    const [profileViews] = await db.select({
      value: sql<number>`coalesce(sum(${qtoneCreatorsTable.profileViews}), 0)`,
    }).from(qtoneCreatorsTable).where(creatorMarketFilter(req));
    const [configuredMarkets] = await db.select({ value: count() }).from(qtoneMarketRulesTable);
    const [activePaymentMarkets] = await db.select({ value: count() }).from(qtoneMarketRulesTable)
      .where(eq(qtoneMarketRulesTable.paymentsEnabled, true));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneAdminDashboardResponse.parse({
      creatorCount: Number(creatorCount?.value ?? 0),
      viewerCount: Number(viewerCount?.value ?? 0),
      contentCount: Number(contentCount?.value ?? 0),
      publishedContent: Number(publishedContent?.value ?? 0),
      pendingReview: Number(pendingReview?.value ?? 0),
      qualifiedViews: Number(qualifiedViews?.value ?? 0),
      profileViews: Number(profileViews?.value ?? 0),
      totalViews: Number(contentViews?.value ?? 0) + Number(profileViews?.value ?? 0),
      configuredMarkets: Number(configuredMarkets?.value ?? 0),
      activePaymentMarkets: Number(activePaymentMarkets?.value ?? 0),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE admin dashboard");
    res.status(503).json({ error: "QTONE administrator data could not be loaded." });
  }
});

router.get("/qtone/admin/content-views", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = GetQtoneAdminContentViewsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a valid content-report date range and filters." });
    return;
  }
  const from = new Date(`${parsed.data.from}T00:00:00.000Z`);
  const to = new Date(`${parsed.data.to}T00:00:00.000Z`);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) ||
    from.toISOString().slice(0, 10) !== parsed.data.from || to.toISOString().slice(0, 10) !== parsed.data.to || to < from ||
    to.getTime() - from.getTime() > 366 * 24 * 60 * 60 * 1000) {
    res.status(400).json({ error: "Choose a date range of no more than 366 days." });
    return;
  }
  const toExclusive = new Date(to);
  toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
  const search = parsed.data.search?.trim();
  const contentFilters = [eq(qtoneContentTable.status, "published"), creatorMarketFilter(req)];
  if (search) {
    const term = `%${search}%`;
    contentFilters.push(or(
      ilike(qtoneContentTable.title, term),
      ilike(qtoneContentTable.category, term),
      ilike(qtoneCreatorsTable.displayName, term),
      ilike(qtoneCreatorsTable.handle, term),
    )!);
  }
  const contentWhere = and(...contentFilters);
  const sessionDateFilters = and(
    gte(qtonePlaybackSessionsTable.startedAt, from),
    lt(qtonePlaybackSessionsTable.startedAt, toExclusive),
  );
  try {
    const [contentCount, summary] = await Promise.all([
      db.select({ value: count() })
        .from(qtoneContentTable)
        .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
        .where(contentWhere),
      db.select({
        totalViews: count(),
        qualifiedViews: sql<number>`count(*) filter (where ${qtonePlaybackSessionsTable.qualificationStatus} = 'qualified')`,
      })
        .from(qtonePlaybackSessionsTable)
        .innerJoin(qtoneContentTable, eq(qtonePlaybackSessionsTable.contentId, qtoneContentTable.id))
        .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
        .where(and(sessionDateFilters, contentWhere)),
    ]);
    const totalContent = Number(contentCount[0]?.value ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalContent / parsed.data.pageSize));
    const page = Math.min(parsed.data.page, totalPages);
    const rows = await db.select({
      contentId: qtoneContentTable.id,
      title: qtoneContentTable.title,
      creatorId: qtoneCreatorsTable.id,
      creatorName: qtoneCreatorsTable.displayName,
      creatorHandle: qtoneCreatorsTable.handle,
      contentType: qtoneContentTable.contentType,
      category: qtoneContentTable.category,
      views: count(qtonePlaybackSessionsTable.id),
      qualifiedViews: sql<number>`count(*) filter (where ${qtonePlaybackSessionsTable.qualificationStatus} = 'qualified')`,
    })
      .from(qtoneContentTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
      .leftJoin(qtonePlaybackSessionsTable, and(
        eq(qtonePlaybackSessionsTable.contentId, qtoneContentTable.id),
        sessionDateFilters,
      ))
      .where(contentWhere)
      .groupBy(
        qtoneContentTable.id,
        qtoneContentTable.title,
        qtoneCreatorsTable.id,
        qtoneCreatorsTable.displayName,
        qtoneCreatorsTable.handle,
        qtoneContentTable.contentType,
        qtoneContentTable.category,
        qtoneContentTable.updatedAt,
      )
      .orderBy(desc(count(qtonePlaybackSessionsTable.id)), desc(qtoneContentTable.updatedAt))
      .limit(parsed.data.pageSize)
      .offset((page - 1) * parsed.data.pageSize);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneAdminContentViewsResponse.parse({
      generatedAt: new Date().toISOString(),
      from: parsed.data.from,
      to: parsed.data.to,
      totalViews: Number(summary[0]?.totalViews ?? 0),
      qualifiedViews: Number(summary[0]?.qualifiedViews ?? 0),
      totalContent,
      page,
      pageSize: parsed.data.pageSize,
      totalPages,
      rows: rows.map(row => ({
        ...row,
        views: Number(row.views),
        qualifiedViews: Number(row.qualifiedViews),
      })),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE content-view report");
    res.status(503).json({ error: "Content-view report could not be loaded." });
  }
});

router.get("/qtone/admin/creators", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = ListQtoneAdminCreatorsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid creator status filter." });
    return;
  }
  try {
    const rows = await db.select().from(qtoneCreatorsTable)
      .where(and(await publicCreatorMarketFilter(resolvePlatformMarket(req)), parsed.data.status ? eq(qtoneCreatorsTable.status, parsed.data.status) : undefined))
      .orderBy(desc(qtoneCreatorsTable.createdAt));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneAdminCreatorsResponse.parse(rows.map(toQtoneAdminCreator)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE creator management list");
    res.status(503).json({ error: "Creator management data could not be loaded." });
  }
});

router.patch("/qtone/admin/creators/:creatorId", requireQtoneAdmin, async (req, res): Promise<void> => {
  const path = UpdateQtoneCreatorStatusParams.safeParse(req.params);
  const body = UpdateQtoneCreatorStatusBody.safeParse(req.body);
  if (!path.success || !body.success) {
    res.status(400).json({ error: "Invalid creator status update." });
    return;
  }
  if (body.data.note.trim().length < 4) {
    res.status(400).json({ error: "Add a clear reason of at least four characters." });
    return;
  }
  try {
    const [existing] = await db.select().from(qtoneCreatorsTable)
      .where(and(eq(qtoneCreatorsTable.id, path.data.creatorId), await publicCreatorMarketFilter(resolvePlatformMarket(req))))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Creator not found." });
      return;
    }
    const actorId = await getQtoneUserId(req) ?? "unknown";
    if (await isQtoneAccountRemoved(existing.userId)) {
      res.status(409).json({ error: "This creator account was deleted. Its payment and audit records remain available." }); return;
    }
    if (body.data.refreshYoutube) {
      try {
        const result = await importPublicYoutubeFeed(existing);
        await db.insert(qtoneAdminAuditTable).values({
          actorId, action: "creator_youtube_admin_import", entityType: "creator",
          entityId: existing.id, beforeState: {}, afterState: result, note: body.data.note.trim(),
        });
        const [updated] = await db.select().from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, existing.id));
        res.json(UpdateQtoneCreatorStatusResponse.parse(toQtoneAdminCreator(updated)));
      } catch (error) {
        res.status(422).json({ error: error instanceof Error ? error.message : "Public YouTube import failed." });
      }
      return;
    }
    if (body.data.accessEmail) {
      const email = body.data.accessEmail.trim().toLowerCase();
      const adminEmails = `${process.env.MONETIX_ADMIN_EMAILS ?? ""},${process.env.QTONE_ADMIN_EMAILS ?? ""}`
        .split(",").map(value => value.trim().toLowerCase());
      if (adminEmails.includes(email)) {
        res.status(400).json({ error: "Keep administrator sign-in separate. Use the creator owner's email, not an administrator email." });
        return;
      }
      const [conflict] = await db.select({ id: qtoneCreatorInvitationsTable.id })
        .from(qtoneCreatorInvitationsTable).where(and(
          eq(qtoneCreatorInvitationsTable.contactEmail, email),
          ne(qtoneCreatorInvitationsTable.handle, existing.handle),
        )).limit(1);
      if (conflict) {
        res.status(409).json({ error: "This email is already authorized for another creator." });
        return;
      }
      await db.transaction(async tx => {
        await tx.insert(qtoneCreatorInvitationsTable).values({
          handle: existing.handle, displayName: existing.displayName,
          bio: existing.bio, countryCode: existing.countryCode,
          primaryCategory: existing.primaryCategory, socialLinks: existing.socialLinks,
          creatorId: existing.id, contactEmail: email, status: "unclaimed", createdBy: actorId,
        }).onConflictDoUpdate({ target: qtoneCreatorInvitationsTable.handle, set: {
          contactEmail: email, creatorId: existing.id, status: "unclaimed", updatedAt: new Date(),
        } });
        await tx.insert(qtoneAdminAuditTable).values({
          actorId, action: "creator_access_email_authorized", entityType: "creator",
          entityId: existing.id, beforeState: {}, afterState: { email }, note: body.data.note.trim(),
        });
      });
      res.json(UpdateQtoneCreatorStatusResponse.parse(toQtoneAdminCreator(existing)));
      return;
    }
    if (body.data.profile) {
      const profile = body.data.profile;
      const handle = profile.handle.trim().replace(/^@/, "").toLowerCase();
      const countryCode = profile.countryCode.trim().toUpperCase();
      const imageAssetId = profileImageAssetId(profile.avatarUrl);
      if (!/^[a-zA-Z0-9_-]{2,50}$/.test(handle) || !/^[A-Z]{2}$/.test(countryCode)) {
        res.status(400).json({ error: "Use a valid QTONE handle and a two-letter country code." });
        return;
      }
      if ((profile.avatarUrl && !imageAssetId && !safeHttpUrl(profile.avatarUrl)) || profile.socialLinks.some((link) => !safeDirectoryUrl(link.platform, link.url))) {
        res.status(400).json({ error: "Use a valid profile image and secure public URL for each channel type." });
        return;
      }
      const [handleOwner] = await db.select({ id: qtoneCreatorsTable.id })
        .from(qtoneCreatorsTable)
        .where(and(eq(qtoneCreatorsTable.handle, handle), ne(qtoneCreatorsTable.id, existing.id)))
        .limit(1);
      if (handleOwner) {
        res.status(409).json({ error: "That QTONE handle is already taken." });
        return;
      }
      if (imageAssetId) {
        const [asset] = await db.select({
          ownerUserId: qtoneMediaAssetsTable.ownerUserId,
          mediaKind: qtoneMediaAssetsTable.mediaKind,
          status: qtoneMediaAssetsTable.status,
        }).from(qtoneMediaAssetsTable)
          .where(eq(qtoneMediaAssetsTable.id, imageAssetId))
          .limit(1);
        if (!asset || ![existing.userId, actorId].includes(asset.ownerUserId) || asset.mediaKind !== "image" || asset.status !== "ready") {
          res.status(400).json({ error: "Choose a profile image owned by this creator or use a public HTTP(S) image URL." });
          return;
        }
      }
      const nextProfile = {
        handle,
        displayName: profile.displayName.trim(),
        bio: profile.bio.trim(),
        countryCode,
        primaryCategory: profile.primaryCategory.trim(),
        avatarUrl: profile.avatarUrl,
        socialLinks: reconcileDirectoryLinks(existing.socialLinks, profile.socialLinks),
      };
      const [updated] = await db.transaction(async (tx) => {
        const [locked] = await tx.select().from(qtoneCreatorsTable)
          .where(eq(qtoneCreatorsTable.id, existing.id)).for("update");
        if (!locked) throw new Error("Creator changed before profile save");
        const [creator] = await tx.update(qtoneCreatorsTable)
          .set({ ...nextProfile, socialLinks: reconcileDirectoryLinks(locked.socialLinks, profile.socialLinks), updatedAt: new Date() })
          .where(eq(qtoneCreatorsTable.id, existing.id))
          .returning();
        await tx.insert(qtoneAdminAuditTable).values({
          actorId,
          action: "creator_profile_admin_updated",
          entityType: "creator",
          entityId: existing.id,
          beforeState: {
            handle: existing.handle,
            displayName: existing.displayName,
            bio: existing.bio,
            countryCode: existing.countryCode,
            primaryCategory: existing.primaryCategory,
            avatarUrl: existing.avatarUrl,
            socialLinks: existing.socialLinks,
          },
          afterState: nextProfile,
          note: body.data.note.trim(),
        });
        return [creator];
      });
      res.json(UpdateQtoneCreatorStatusResponse.parse(toQtoneAdminCreator(updated)));
      return;
    }
    if (body.data.isVerified !== undefined) {
      if (body.data.isVerified && existing.status !== "active") {
        res.status(409).json({ error: "Only an active creator can receive a verification badge." });
        return;
      }
      const [updated] = await db.transaction(async (tx) => {
        const [creator] = await tx.update(qtoneCreatorsTable)
          .set({
            isVerified: body.data.isVerified!,
            verifiedAt: body.data.isVerified ? new Date() : null,
            verifiedBy: body.data.isVerified ? actorId : null,
            updatedAt: new Date(),
          })
          .where(eq(qtoneCreatorsTable.id, existing.id))
          .returning();
        await tx.insert(qtoneAdminAuditTable).values({
          actorId,
          action: body.data.isVerified ? "creator_verified" : "creator_verification_removed",
          entityType: "creator",
          entityId: existing.id,
          beforeState: { isVerified: existing.isVerified },
          afterState: { isVerified: creator.isVerified },
          note: body.data.note.trim(),
        });
        return [creator];
      });
      res.json(UpdateQtoneCreatorStatusResponse.parse(toQtoneAdminCreator(updated)));
      return;
    }
    const action = body.data.moderationAction ??
      (body.data.status === "suspended" ? "suspend" :
        body.data.status === "permanently_blocked" ? "permanently_block" : "restore");
    const targetStatus = action === "warning" ? existing.status :
      action === "suspend" ? "suspended" :
        action === "permanently_block" ? "permanently_blocked" : "active";
    const expectedStatus = action === "warning" ? existing.status :
      action === "suspend" ? "suspended" :
        action === "permanently_block" ? "permanently_blocked" : "active";
    if (body.data.status !== expectedStatus) {
      res.status(400).json({ error: "The requested moderation action and account status do not match." });
      return;
    }
    const [updated] = await db.transaction(async (tx) => {
      const [creator] = action === "warning"
        ? [existing]
        : await tx.update(qtoneCreatorsTable)
          .set({ status: targetStatus, updatedAt: new Date() })
          .where(eq(qtoneCreatorsTable.id, existing.id))
          .returning();
      if (action !== "warning") {
        await tx.update(qtoneCreatorInvitationsTable)
          .set({
            status: targetStatus === "active" ? "active" : "suspended",
            updatedAt: new Date(),
          })
          .where(eq(qtoneCreatorInvitationsTable.creatorId, existing.id));
      }
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: action === "warning" ? "creator_warned" :
          action === "suspend" ? "creator_suspended" :
            action === "permanently_block" ? "creator_permanently_blocked" : "creator_restored",
        entityType: "creator",
        entityId: existing.id,
        beforeState: { status: existing.status },
        afterState: { status: creator.status },
        note: body.data.note.trim(),
      });
      return [creator];
    });
    res.json(UpdateQtoneCreatorStatusResponse.parse(toQtoneAdminCreator(updated)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to update QTONE creator status");
    res.status(503).json({ error: "Creator status could not be updated." });
  }
});

router.get("/qtone/admin/content", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = ListQtoneAdminContentQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid content status filter." });
    return;
  }
  try {
    const rows = await db.select().from(qtoneContentTable)
      .where(and(contentMarketFilter(req), parsed.data.status ? eq(qtoneContentTable.status, parsed.data.status) : undefined))
      .orderBy(desc(qtoneContentTable.updatedAt))
      .limit(500);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneAdminContentResponse.parse(rows.map(toQtoneManagedContent)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE moderation queue");
    res.status(503).json({ error: "Moderation data could not be loaded." });
  }
});

router.patch("/qtone/admin/content/:contentId", requireQtoneAdmin, async (req, res): Promise<void> => {
  const path = ReviewQtoneContentParams.safeParse(req.params);
  const body = ReviewQtoneContentBody.safeParse(req.body);
  if (!path.success || !body.success) {
    res.status(400).json({ error: "Invalid moderation decision." });
    return;
  }
  try {
    const [existing] = await db.select().from(qtoneContentTable)
      .where(and(eq(qtoneContentTable.id, path.data.contentId), contentMarketFilter(req)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Content not found." });
      return;
    }
    if (body.data.status === "published") {
      const hasImportedSource = Boolean(existing.sourcePlatform && existing.sourceUrl);
      if (!existing.mediaAssetId && !hasImportedSource) {
        res.status(400).json({ error: "Attach verified original media or import an approved source before publication." });
        return;
      }
      const [creator] = await db.select({ status: qtoneCreatorsTable.status })
        .from(qtoneCreatorsTable)
        .where(eq(qtoneCreatorsTable.id, existing.creatorId))
        .limit(1);
      if (creator?.status !== "active") {
        res.status(400).json({ error: "Restore the creator account before publishing its content." });
        return;
      }
    }
    const actorId = getAuth(req).userId ?? "unknown";
    const [updated] = await db.transaction(async (tx) => {
      const [content] = await tx.update(qtoneContentTable)
        .set({
          status: body.data.status,
          moderationNote: body.data.note.trim() || null,
          reviewedBy: actorId,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(qtoneContentTable.id, existing.id))
        .returning();
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: `content_${body.data.status}`,
        entityType: "content",
        entityId: existing.id,
        beforeState: { status: existing.status },
        afterState: { status: content.status },
        note: body.data.note.trim() || null,
      });
      return [content];
    });
    res.json(ReviewQtoneContentResponse.parse(toQtoneManagedContent(updated)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to save QTONE content moderation decision");
    res.status(503).json({ error: "Moderation decision could not be saved." });
  }
});

function adminPayoutFeeRuleResponse(
  rule: Awaited<ReturnType<typeof listQtonePayoutFeeRules>>[number],
  connection: Awaited<ReturnType<typeof getBeSoftConnection>>,
) {
  const providerReady = rule.countryCode === "RW" || rule.countryCode === "TZ"
    ? connection.status === "connected" && connection.methods.some((method) =>
      method.code === rule.paymentMethod &&
      method.country === rule.countryCode &&
      method.currency === rule.currencyCode &&
      method.direction === "debit")
    : false;
  return {
    countryCode: rule.countryCode,
    countryName: rule.countryName,
    currencyCode: rule.currencyCode,
    amount: majorAmountFromPayoutFee(rule),
    currencyExponent: rule.currencyExponent,
    paymentEnabled: providerReady,
    paymentMethod: rule.paymentMethod,
  };
}

router.get("/qtone/admin/payout-fee-rules", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    const [rules, connection] = await Promise.all([
      listQtonePayoutFeeRules(),
      getBeSoftConnection(),
    ]);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneAdminPayoutFeeRulesResponse.parse({
      rules: rules.map((rule) => adminPayoutFeeRuleResponse(rule, connection)),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE payout fee rules");
    res.status(503).json({ error: "Payout fee rules could not be loaded." });
  }
});

router.put("/qtone/admin/payout-fee-rules", requireQtoneAdmin, async (req, res): Promise<void> => {
  const body = SaveQtoneAdminPayoutFeeRulesBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Enter valid payout fee rules." });
    return;
  }
  const rules = body.data.rules;
  if (rules.some((rule) => rule.countryName.trim().length < 2)) {
    res.status(400).json({ error: "Country names must contain at least two characters." });
    return;
  }
  const codes = rules.map((rule) => rule.countryCode);
  if (new Set(codes).size !== codes.length || !codes.includes("DEFAULT")) {
    res.status(400).json({ error: "Include one unique rule per country and keep the international default." });
    return;
  }
  const prepared = rules.map((rule) => {
    const factor = 10 ** rule.currencyExponent;
    const scaledAmount = rule.amount * factor;
    return {
      ...rule,
      amountMinor: Math.round(scaledAmount),
      validPrecision: Number.isSafeInteger(Math.round(scaledAmount)) &&
        Math.abs(scaledAmount - Math.round(scaledAmount)) < 1e-7,
    };
  });
  if (prepared.some((rule) => !rule.validPrecision)) {
    res.status(400).json({ error: "A fee amount has more decimal places than its currency allows." });
    return;
  }

  try {
    const beforeRules = await listQtonePayoutFeeRules();
    const beforeByCode = new Map(beforeRules.map((rule) => [rule.countryCode, rule]));
    const actorId = getAuth(req).userId ?? "unknown";
    await db.transaction(async (tx) => {
      for (const input of prepared) {
        const existing = beforeByCode.get(input.countryCode);
        const fallback = DEFAULT_QTONE_PAYOUT_FEE_RULES.find((rule) => rule.countryCode === input.countryCode);
        const paymentMethod = existing?.paymentMethod ?? fallback?.paymentMethod ?? "card";
        const after = {
          countryCode: input.countryCode,
          countryName: input.countryName.trim(),
          currencyCode: input.currencyCode,
          amountMinor: input.amountMinor,
          currencyExponent: input.currencyExponent,
          paymentMethod,
          updatedBy: actorId,
          updatedAt: new Date(),
        };
        const unchanged = existing &&
          existing.countryName === after.countryName &&
          existing.currencyCode === after.currencyCode &&
          existing.amountMinor === after.amountMinor &&
          existing.currencyExponent === after.currencyExponent;
        await tx.insert(qtoneCreatorPayoutFeeRulesTable)
          .values(after)
          .onConflictDoUpdate({
            target: qtoneCreatorPayoutFeeRulesTable.countryCode,
            set: {
              countryName: after.countryName,
              currencyCode: after.currencyCode,
              amountMinor: after.amountMinor,
              currencyExponent: after.currencyExponent,
              paymentMethod: after.paymentMethod,
              updatedBy: actorId,
              updatedAt: after.updatedAt,
            },
          });
        if (!unchanged) {
          await tx.insert(qtoneAdminAuditTable).values({
            actorId,
            action: "payout_verification_fee_updated",
            entityType: "payout_fee_rule",
            entityId: input.countryCode,
            beforeState: existing ? {
              countryName: existing.countryName,
              currencyCode: existing.currencyCode,
              amountMinor: existing.amountMinor,
              currencyExponent: existing.currencyExponent,
            } : null,
            afterState: {
              countryName: after.countryName,
              currencyCode: after.currencyCode,
              amountMinor: after.amountMinor,
              currencyExponent: after.currencyExponent,
            },
          });
        }
      }
    });
    const [savedRules, connection] = await Promise.all([
      listQtonePayoutFeeRules(),
      getBeSoftConnection(),
    ]);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(SaveQtoneAdminPayoutFeeRulesResponse.parse({
      rules: savedRules.map((rule) => adminPayoutFeeRuleResponse(rule, connection)),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to save QTONE payout fee rules");
    res.status(503).json({ error: "Payout fee rules could not be saved." });
  }
});

router.get("/qtone/admin/market-rules", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    await db.insert(qtoneMarketRulesTable)
      .values(MARKET_DEFAULT)
      .onConflictDoNothing({ target: qtoneMarketRulesTable.countryCode });
    const rules = await db.select().from(qtoneMarketRulesTable)
      .orderBy(qtoneMarketRulesTable.countryName);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneMarketRulesResponse.parse(rules));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE market rules");
    res.status(503).json({ error: "Market rules could not be loaded." });
  }
});

router.put("/qtone/admin/market-rules", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = SaveQtoneMarketRulesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid country market rules." });
    return;
  }
  const codes = parsed.data.markets.map((market) => market.countryCode.toUpperCase());
  if (new Set(codes).size !== codes.length) {
    res.status(400).json({ error: "Each country can appear only once." });
    return;
  }
  if (parsed.data.markets.some((market) =>
    !/^[A-Z]{2}$/.test(market.countryCode.toUpperCase()) ||
    !/^[A-Z]{3}$/.test(market.currencyCode.toUpperCase()) ||
    market.customerSavingsBps + market.creatorPoolBps + market.qtoneRevenueBps > 10_000
  )) {
    res.status(400).json({ error: "Use valid country and currency codes, and keep the total allocation at or below 100%." });
    return;
  }
  if (parsed.data.markets.some((market) => market.paymentsEnabled)) {
    res.status(400).json({ error: "Payments cannot be enabled until the selected bundle provider has been integrated and verified for QTONE." });
    return;
  }
  try {
    const actorId = getAuth(req).userId ?? "unknown";
    await db.transaction(async (tx) => {
      for (const market of parsed.data.markets) {
        const countryCode = market.countryCode.toUpperCase();
        const [previous] = await tx.select().from(qtoneMarketRulesTable)
          .where(eq(qtoneMarketRulesTable.countryCode, countryCode))
          .limit(1);
        const next = {
          countryCode,
          countryName: market.countryName.trim(),
          currencyCode: market.currencyCode.toUpperCase(),
          paymentProvider: market.paymentProvider,
          paymentsEnabled: false,
          customerSavingsBps: market.customerSavingsBps,
          creatorPoolBps: market.creatorPoolBps,
          qtoneRevenueBps: market.qtoneRevenueBps,
          updatedBy: actorId,
          updatedAt: new Date(),
        };
        await tx.insert(qtoneMarketRulesTable)
          .values(next)
          .onConflictDoUpdate({
            target: qtoneMarketRulesTable.countryCode,
            set: {
              countryName: next.countryName,
              currencyCode: next.currencyCode,
              paymentProvider: next.paymentProvider,
              paymentsEnabled: false,
              customerSavingsBps: next.customerSavingsBps,
              creatorPoolBps: next.creatorPoolBps,
              qtoneRevenueBps: next.qtoneRevenueBps,
              updatedBy: actorId,
              updatedAt: next.updatedAt,
            },
          });
        await tx.insert(qtoneAdminAuditTable).values({
          actorId,
          action: "market_rules_updated",
          entityType: "market",
          entityId: countryCode,
          beforeState: previous ? {
            countryName: previous.countryName,
            currencyCode: previous.currencyCode,
            paymentProvider: previous.paymentProvider,
            paymentsEnabled: previous.paymentsEnabled,
            customerSavingsBps: previous.customerSavingsBps,
            creatorPoolBps: previous.creatorPoolBps,
            qtoneRevenueBps: previous.qtoneRevenueBps,
          } : null,
          afterState: {
            countryName: next.countryName,
            currencyCode: next.currencyCode,
            paymentProvider: next.paymentProvider,
            paymentsEnabled: false,
            customerSavingsBps: next.customerSavingsBps,
            creatorPoolBps: next.creatorPoolBps,
            qtoneRevenueBps: next.qtoneRevenueBps,
          },
        });
      }
    });
    const rules = await db.select().from(qtoneMarketRulesTable)
      .orderBy(qtoneMarketRulesTable.countryName);
    res.json(SaveQtoneMarketRulesResponse.parse(rules));
  } catch (error) {
    req.log.error({ err: error }, "Unable to save QTONE market rules");
    res.status(503).json({ error: "Market rules could not be saved." });
  }
});

export default router;
