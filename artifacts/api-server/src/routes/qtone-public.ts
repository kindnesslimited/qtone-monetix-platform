import { hasVerifiedMemberPhone } from "../lib/qtone-account-controls";
import { approvedDirectoryLinks } from "../lib/creator-directory";
import { readOriginalReleases } from "../lib/qtone-original-releases";
import { and, count, desc, eq, ilike, or, inArray, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  qtoneContentTable,
  qtoneCreatorsTable,
  qtoneSocialConnectionsTable,
  qtoneMediaAssetsTable,
  qtoneUsersTable,
  qtoneFollowsTable,
  qtoneReactionsTable,
} from "@workspace/db";
import {
  GetQtoneContentResponse,
  GetQtoneCreatorResponse,
  GetQtoneCreatorBrowserLinksResponse,
  GetQtoneCreatorQueryParams,
  GetQtoneCurrentUserResponse,
  GetQtoneDiscoveryQueryParams,
  GetQtoneDiscoveryResponse,
} from "@workspace/api-zod";
import {
  ensureQtoneUser,
  getQtoneCreatorForUser,
  getQtoneCreatorSession,
  getQtoneUserId,
  isQtoneAdmin,
} from "../lib/qtone-auth";
import {
  toQtoneCreatorProfile,
  toQtonePublicContent,
} from "../lib/qtone-mappers";
import { resolvePlatformMarket } from "../lib/platform-market";
import { publicCreatorMarketFilter } from "../lib/monetix-broadcaster-profiles";
import { activeCreatorPageAccessExpiresAt } from "../lib/creator-page-access";
import { getQtonePreviewState } from "../lib/qtone-preview";
import { summarizeQtoneSocialConnections } from "../lib/qtone-social-connection-state";

const router: IRouter = Router();

async function requireCreatorPageAccess(req: Request, res: Response): Promise<boolean> {
  res.setHeader("Cache-Control", "private, no-store");
  if (await isQtoneAdmin(req)) return true;
  if (getQtonePreviewState(req)?.canPlay) return true;
  const userId = await getQtoneUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Sign in and purchase access to open creator pages." });
    return false;
  }
  const market = resolvePlatformMarket(req);
  const expiresAt = await activeCreatorPageAccessExpiresAt(userId, market);
  if (!expiresAt) {
    res.status(403).json({
      error: market === "qtone"
        ? "Get 30 days through a delivered utility purchase or a one-time 1,500 RWF membership."
        : "Pay for Monetix 30-day access to open creator pages.",
    });
    return false;
  }
  return true;
}

function discoverySearch(q: string | undefined) {
  const term = q?.trim().replace(/^@/, "");
  if (!term) return undefined;
  const pattern = `%${term.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
  return or(
    ilike(qtoneContentTable.title, pattern),
    ilike(qtoneContentTable.description, pattern),
    ilike(qtoneCreatorsTable.displayName, pattern),
    ilike(qtoneCreatorsTable.handle, pattern),
    ilike(sql`${qtoneCreatorsTable.socialLinks}::text`, pattern),
  );
}

router.get("/qtone/discovery", async (req, res): Promise<void> => {
  const parsed = GetQtoneDiscoveryQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid discovery filters." });
    return;
  }
  const { q, category, countryCode, creatorHandle, socialPlatform } = parsed.data;
  const offset = parsed.data.offset ?? 0;
  const market = resolvePlatformMarket(req);
  let marketCountry;
  try {
    marketCountry = await publicCreatorMarketFilter(market);
  } catch (error) {
    req.log.error({ err: error }, "Unable to prepare public broadcaster profiles");
    res.status(503).json({ error: "Discovery could not be loaded. Please retry." });
    return;
  }
  const contentFilters = [eq(qtoneContentTable.status, "published"), eq(qtoneCreatorsTable.status, "active")];
  contentFilters.push(marketCountry);
  if (category) {
    contentFilters.push(or(
      ilike(qtoneContentTable.category, category),
      ilike(qtoneCreatorsTable.primaryCategory, category),
    )!);
  }
  if (countryCode) contentFilters.push(eq(qtoneCreatorsTable.countryCode, countryCode.toUpperCase()));
  if (creatorHandle) contentFilters.push(eq(qtoneCreatorsTable.handle, creatorHandle.toLowerCase()));
  if (socialPlatform) {
    contentFilters.push(eq(qtoneContentTable.sourcePlatform, socialPlatform));
    contentFilters.push(sql`${qtoneCreatorsTable.socialLinks} @> ${JSON.stringify([{ platform: socialPlatform }])}::jsonb`);
  }
  const search = discoverySearch(q);
  if (search) contentFilters.push(search);

  const creatorFilters = [eq(qtoneCreatorsTable.status, "active")];
  creatorFilters.push(marketCountry);
  if (countryCode) creatorFilters.push(eq(qtoneCreatorsTable.countryCode, countryCode.toUpperCase()));
  if (category) creatorFilters.push(ilike(qtoneCreatorsTable.primaryCategory, category));
  if (socialPlatform) {
    creatorFilters.push(sql`${qtoneCreatorsTable.socialLinks} @> ${JSON.stringify([{ platform: socialPlatform }])}::jsonb`);
  }
  if (q) {
    const term = q.trim().replace(/^@/, "");
    const pattern = `%${term.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
    creatorFilters.push(or(
      ilike(qtoneCreatorsTable.displayName, pattern),
      ilike(qtoneCreatorsTable.handle, pattern),
      ilike(qtoneCreatorsTable.bio, pattern),
      ilike(sql`${qtoneCreatorsTable.socialLinks}::text`, pattern),
    )!);
  }

  try {
    if (parsed.data.feed === "following" || parsed.data.feed === "saved") {
      const userId = await getQtoneUserId(req);
      if (!userId) { res.status(401).json({ error: "Sign in to see your personal feed." }); return; }
      res.setHeader("Cache-Control", "private, no-store");
      if (parsed.data.feed === "following") {
        contentFilters.push(inArray(qtoneContentTable.creatorId, db.select({ id: qtoneFollowsTable.creatorId })
          .from(qtoneFollowsTable).where(eq(qtoneFollowsTable.followerUserId, userId))));
      } else {
        contentFilters.push(inArray(qtoneContentTable.id, db.select({ id: qtoneReactionsTable.contentId })
          .from(qtoneReactionsTable).where(and(eq(qtoneReactionsTable.userId, userId), eq(qtoneReactionsTable.kind, "save")))));
      }
    }
    const contentRows = await db.select({
      content: qtoneContentTable,
      creator: qtoneCreatorsTable,
      thumbnail: {
        id: qtoneMediaAssetsTable.id,
        mediaKind: qtoneMediaAssetsTable.mediaKind,
        status: qtoneMediaAssetsTable.status,
      },
    })
      .from(qtoneContentTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
      .leftJoin(qtoneMediaAssetsTable, eq(qtoneContentTable.thumbnailAssetId, qtoneMediaAssetsTable.id))
      .where(and(...contentFilters))
      .orderBy(
        ...(parsed.data.feed === "all"
          ? [sql`row_number() over (
              partition by ${qtoneContentTable.creatorId}
              order by ${qtoneContentTable.createdAt} desc, ${qtoneContentTable.id} desc
            )`]
          : []),
        desc(qtoneContentTable.createdAt),
        desc(qtoneContentTable.id),
      )
      .offset(offset)
      .limit(37);
    const [contentTotal] = await db.select({ total: count() })
      .from(qtoneContentTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
      .where(and(...contentFilters));
    const creatorRows = await db.select().from(qtoneCreatorsTable)
      .where(and(...creatorFilters))
      .orderBy(desc(qtoneCreatorsTable.createdAt))
      .limit(24);
    const [creatorTotal] = await db.select({ total: count() })
      .from(qtoneCreatorsTable)
      .where(and(...creatorFilters));
    const categories = await db.selectDistinct({ category: qtoneContentTable.category })
      .from(qtoneContentTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
      .where(and(
        eq(qtoneContentTable.status, "published"),
        marketCountry,
        eq(qtoneCreatorsTable.status, "active"),
      ))
      .orderBy(qtoneContentTable.category)
      .limit(100);
    const result = GetQtoneDiscoveryResponse.parse({
      creators: await Promise.all(creatorRows.map(creator => toQtoneCreatorProfile(creator, true))),
      content: contentRows.map((row) => toQtonePublicContent(
        row.content,
        row.creator,
        row.thumbnail?.mediaKind === "thumbnail" && row.thumbnail.status === "ready",
      )).slice(0, 36),
      hasMore: contentRows.length > 36,
      categories: categories.map((row) => row.category),
      creatorCount: Number(creatorTotal?.total ?? 0),
      contentCount: Number(contentTotal?.total ?? 0),
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(result);
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE discovery");
    res.status(503).json({ error: "Discovery could not be loaded. Please retry." });
  }
});

router.get("/qtone/creators/:handle", async (req, res): Promise<void> => {
  if (!await requireCreatorPageAccess(req, res)) return;
  const market = resolvePlatformMarket(req);
  const handle = String(req.params.handle ?? "").toLowerCase();
  const page = GetQtoneCreatorQueryParams.safeParse(req.query);
  if (!page.success) {
    res.status(400).json({ error: "Invalid creator page offset." });
    return;
  }
  try {
    const [creator] = await db.select().from(qtoneCreatorsTable)
      .where(and(
        eq(qtoneCreatorsTable.handle, handle),
        eq(qtoneCreatorsTable.status, "active"),
        await publicCreatorMarketFilter(market),
      ))
      .limit(1);
    if (!creator) {
      res.status(404).json({ error: "Creator not found." });
      return;
    }
    const socialConnections = await db.select({
      provider: qtoneSocialConnectionsTable.provider,
      status: qtoneSocialConnectionsTable.status,
      lastImportedAt: qtoneSocialConnectionsTable.lastImportedAt,
    }).from(qtoneSocialConnectionsTable)
      .where(eq(qtoneSocialConnectionsTable.creatorId, creator.id))
      .orderBy(desc(qtoneSocialConnectionsTable.updatedAt))
      .limit(24);
    const connectionStates = summarizeQtoneSocialConnections(socialConnections);
    const latestInstagram = socialConnections.find((connection) => connection.provider === "instagram");
    const instagramConnectionState = !latestInstagram
      ? "not_connected"
      : latestInstagram.status !== "active"
        ? "reconnect_required"
        : !latestInstagram.lastImportedAt
          ? "syncing"
          : "active";
    const rows = await db.select({
      content: qtoneContentTable,
      creator: qtoneCreatorsTable,
      thumbnail: {
        mediaKind: qtoneMediaAssetsTable.mediaKind,
        status: qtoneMediaAssetsTable.status,
      },
    })
      .from(qtoneContentTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
      .leftJoin(qtoneMediaAssetsTable, eq(qtoneContentTable.thumbnailAssetId, qtoneMediaAssetsTable.id))
      .where(and(
        eq(qtoneContentTable.creatorId, creator.id),
        eq(qtoneContentTable.status, "published"),
      ))
      .orderBy(desc(sql`coalesce(${qtoneContentTable.sourcePublishedAt}, ${qtoneContentTable.createdAt})`), desc(qtoneContentTable.id))
      .offset(page.data.offset ?? 0)
      .limit(49);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneCreatorResponse.parse({
      creator: await toQtoneCreatorProfile(creator, true),
      hasMore: rows.length > 48,
      connectionStates,
      instagramConnectionState,
      content: rows.slice(0, 48).map((row) => toQtonePublicContent(
        row.content,
        row.creator,
        row.thumbnail?.mediaKind === "thumbnail" && row.thumbnail.status === "ready",
      )),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE creator profile");
    res.status(503).json({ error: "Creator profile could not be loaded. Please retry." });
  }
});

router.get("/qtone/creators/:handle/browser-links", async (req, res): Promise<void> => {
  const handle = String(req.params.handle ?? "").toLowerCase();
  if (!/^[a-z0-9_-]{3,30}$/.test(handle)) {
    res.status(404).json({ error: "Creator not found." });
    return;
  }
  try {
    const [creator] = await db.select({
      handle: qtoneCreatorsTable.handle,
      displayName: qtoneCreatorsTable.displayName,
      socialLinks: qtoneCreatorsTable.socialLinks,
    }).from(qtoneCreatorsTable)
      .where(and(
        eq(qtoneCreatorsTable.handle, handle),
        eq(qtoneCreatorsTable.status, "active"),
        await publicCreatorMarketFilter(resolvePlatformMarket(req)),
      ))
      .limit(1);
    if (!creator) {
      res.status(404).json({ error: "Creator not found." });
      return;
    }
    const socialLinks = approvedDirectoryLinks(creator.socialLinks)
      .filter(link => typeof link.url === "string" && link.url.length <= 500)
      .map(link => ({ platform: link.platform, url: link.url }));
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    res.json(GetQtoneCreatorBrowserLinksResponse.parse({
      handle: creator.handle,
      displayName: creator.displayName,
      socialLinks,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load public creator links");
    res.status(503).json({ error: "Public creator links could not be loaded. Please retry." });
  }
});

router.get("/qtone/content/:contentId", async (req, res): Promise<void> => {
  if (!await requireCreatorPageAccess(req, res)) return;
  const contentId = String(req.params.contentId ?? "");
  try {
    const [row] = await db.select({
      content: qtoneContentTable,
      creator: qtoneCreatorsTable,
      thumbnail: {
        mediaKind: qtoneMediaAssetsTable.mediaKind,
        status: qtoneMediaAssetsTable.status,
      },
    })
      .from(qtoneContentTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneContentTable.creatorId, qtoneCreatorsTable.id))
      .leftJoin(qtoneMediaAssetsTable, eq(qtoneContentTable.thumbnailAssetId, qtoneMediaAssetsTable.id))
      .where(and(
        eq(qtoneContentTable.id, contentId),
        eq(qtoneContentTable.status, "published"),
        eq(qtoneCreatorsTable.status, "active"),
        await publicCreatorMarketFilter(resolvePlatformMarket(req)),
      ))
      .limit(1);
    if (!row) {
      res.status(404).json({ error: "Content not found." });
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=20, stale-while-revalidate=40");
    const release = row.content.contentType === "audio" ? (await readOriginalReleases([row.content.id])).get(row.content.id) : null;
    res.json(GetQtoneContentResponse.parse({ ...toQtonePublicContent(
      row.content,
      row.creator,
      row.thumbnail?.mediaKind === "thumbnail" && row.thumbnail.status === "ready",
    ), release: release ?? null }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE content detail");
    res.status(503).json({ error: "Content could not be loaded. Please retry." });
  }
});

router.get("/qtone/me", async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  if (!userId) {
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneCurrentUserResponse.parse({
      signedIn: false,
      memberId: null,
      role: "viewer",
      creatorProfile: null,
      countryCode: null,
      accessExpiresAt: null,
      supportsAccountSwitching: false,
    }));
    return;
  }
  try {
    await ensureQtoneUser(userId);
    const creator = await getQtoneCreatorForUser(userId);
    const [member] = await db.select({ countryCode: qtoneUsersTable.countryCode })
      .from(qtoneUsersTable)
      .where(eq(qtoneUsersTable.clerkUserId, userId))
      .limit(1);
    const isAdmin = await isQtoneAdmin(req);
    const phoneVerified = await hasVerifiedMemberPhone(userId);
    const role = isAdmin ? "admin" : creator ? "creator" : "viewer";
    const accessExpiresAt = isAdmin
      ? null
      : await activeCreatorPageAccessExpiresAt(userId, resolvePlatformMarket(req));
    const emailSession = await getQtoneCreatorSession(req);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneCurrentUserResponse.parse({
      signedIn: true,
      memberId: userId,
      phoneVerified,
      phoneRequired: false,
      role,
      creatorProfile: creator ? await toQtoneCreatorProfile(creator) : null,
      countryCode: member?.countryCode ?? null,
      accessExpiresAt: accessExpiresAt?.toISOString() ?? null,
      supportsAccountSwitching: emailSession?.userId === userId,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE user access");
    res.status(503).json({ error: "QTONE account access could not be verified." });
  }
});

export default router;
