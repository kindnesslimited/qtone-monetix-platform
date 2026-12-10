import { Router, type IRouter } from "express";
import { and, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import {
  db, qtoneCreatorsTable as creators,
  qtoneAdminAuditTable as audit, qtoneSocialConnectionsTable as connections,
  qtoneContentTable as content, qtoneContentObservationsTable as observations,
} from "@workspace/db";
import {
  GetQtoneDiscoveryCreatorsResponse, GetQtoneAdminDiscoveryResponse,
  ListQtoneDiscoveryCreatorDirectoryQueryParams, ListQtoneDiscoveryCreatorDirectoryResponse,
  UpdateQtoneDiscoveryRulesBody, UpdateQtoneDiscoveryRulesResponse,
  RecordQtoneMediaObservationBody, RecordQtoneMediaObservationParams, RecordQtoneMediaObservationResponse,
} from "@workspace/api-zod";
import { getQtoneUserId, requireQtoneAdmin, requireQtoneAuth, isQtoneAdmin } from "../lib/qtone-auth";
import { activeCreatorPageAccessExpiresAt } from "../lib/creator-page-access";
import { publicCreatorMarketFilter } from "../lib/monetix-broadcaster-profiles";
import { resolvePlatformMarket } from "../lib/platform-market";
import { DEFAULT_DISCOVERY_RULES, validDiscoveryLink } from "../lib/qtone-discovery-ranking";
import { creatorDiscoveryFields } from "../lib/qtone-discovery-metrics";
import { ensureNativeObservationSchema, saveNativeObservation } from "../lib/qtone-native-observations";

const router: IRouter = Router();
const entityType = "discovery_ranking";

router.post("/qtone/content/:contentId/observations", requireQtoneAuth, async (req, res): Promise<void> => {
  const path = RecordQtoneMediaObservationParams.safeParse(req.params);
  const body = RecordQtoneMediaObservationBody.safeParse(req.body);
  if (!path.success || !body.success) { res.status(400).json({ error: "Invalid observation." }); return; }
  try {
    const userId = (await getQtoneUserId(req))!;
    if (await isQtoneAdmin(req)) { res.json({ recorded: false }); return; }
    const market = resolvePlatformMarket(req);
    if (!await activeCreatorPageAccessExpiresAt(userId, market)) {
      res.status(403).json({ error: "Active access required." }); return;
    }
    const boundary = await publicCreatorMarketFilter(market);
    const [item] = await db.select({ post: content, ownerId: creators.userId }).from(content)
      .innerJoin(creators, eq(creators.id, content.creatorId))
      .where(and(eq(content.id, path.data.contentId), eq(content.status, "published"), eq(creators.status, "active"), boundary)).limit(1);
    if (!item || !item.post.mediaAssetId || !["video", "short_video", "audio"].includes(item.post.contentType)) {
      res.status(422).json({ error: "Native media measurement unavailable. Embedded playback is not observable." }); return;
    }
    if (item.ownerId === userId) { res.json({ recorded: false }); return; }
    const input = body.data;
    const recorded = await saveNativeObservation({
      sessionId: input.sessionId, contentId: item.post.id, creatorId: item.post.creatorId,
      viewerUserId: userId, platform: item.post.sourcePlatform ?? "qtone", sourceUrl: item.post.sourceUrl,
      playedSeconds: input.playedSeconds, event: input.event,
    });
    if (!recorded) { res.status(409).json({ error: "Observation session mismatch." }); return; }
    res.setHeader("Cache-Control", "private, no-store");
    res.json(RecordQtoneMediaObservationResponse.parse({ recorded: true }));
  } catch (error) {
    req.log.error({ err: error }, "Native media observation failed");
    res.status(503).json({ error: "Observation was not recorded." });
  }
});
async function savedRules(market: string) {
  const [row] = await db.select({ value: audit.afterState }).from(audit)
    .where(and(eq(audit.entityType, entityType), eq(audit.entityId, market)))
    .orderBy(desc(audit.createdAt), desc(audit.id)).limit(1);
  if (!row) return { ...DEFAULT_DISCOVERY_RULES };
  // A malformed stored configuration is an error, not a silent ranking change.
  return UpdateQtoneDiscoveryRulesBody.parse(row.value);
}

router.get("/qtone/discovery/creators", async (req, res): Promise<void> => {
  try {
    const market = resolvePlatformMarket(req);
    const rules = await savedRules(market);
    const boundary = await publicCreatorMarketFilter(market);
    const since = new Date(Date.now() - rules.windowDays * 86_400_000).toISOString();
    const fields = creatorDiscoveryFields(rules, since);
    const score = fields.score;
    const active = and(eq(creators.status, "active"), boundary);
    const [top, latest, featured] = await Promise.all([
      db.select(fields).from(creators).where(active)
        .orderBy(desc(score), desc(creators.createdAt), creators.handle).limit(10),
      db.select(fields).from(creators).where(active).orderBy(desc(creators.createdAt), creators.handle).limit(6),
      db.select(fields).from(creators).where(and(active, rules.featuredHandles.length
        ? inArray(creators.handle, rules.featuredHandles) : sql`false`)).limit(10),
    ]);
    // No client-visible formula or reward allocation; QTONE statistics are
    // explicitly distinguished from third-party follower/play counts.
    res.setHeader("Cache-Control", "private, max-age=30");
    res.json(GetQtoneDiscoveryCreatorsResponse.parse({
      top, latest, featured: featured.sort((a, b) => rules.featuredHandles.indexOf(a.handle) - rules.featuredHandles.indexOf(b.handle)),
      windowDays: rules.windowDays, statisticsSource: "QTONE activity; followers are QTONE followers, not source-platform statistics.",
    }));
  } catch (error) {
    req.log.error({ err: error }, "Creator discovery ranking failed");
    res.status(503).json({ error: "Creators could not load. Retry." });
  }
});

router.get("/qtone/discovery/creators/directory", async (req, res): Promise<void> => {
  const parsed = ListQtoneDiscoveryCreatorDirectoryQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid creator directory request." }); return; }
  try {
    const market = resolvePlatformMarket(req);
    const rules = await savedRules(market);
    const boundary = await publicCreatorMarketFilter(market);
    const since = new Date(Date.now() - rules.windowDays * 86_400_000).toISOString();
    const fields = creatorDiscoveryFields(rules, since);
    const search = parsed.data.search?.trim().replace(/[\\%_]/g, "\\$&");
    const filter = and(
      eq(creators.status, "active"),
      boundary,
      search ? or(ilike(creators.displayName, `%${search}%`), ilike(creators.handle, `%${search}%`)) : undefined,
    );
    const [[totalRow], rows] = await Promise.all([
      db.select({ total: count() }).from(creators).where(filter),
      db.select(fields).from(creators).where(filter)
        .orderBy(creators.displayName, creators.handle)
        .offset(parsed.data.offset).limit(parsed.data.limit),
    ]);
    const total = Number(totalRow?.total ?? 0);
    const nextOffset = parsed.data.offset + rows.length < total ? parsed.data.offset + rows.length : null;
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json(ListQtoneDiscoveryCreatorDirectoryResponse.parse({ creators: rows, total, nextOffset }));
  } catch (error) {
    req.log.error({ err: error }, "Creator directory failed to load");
    res.status(503).json({ error: "Creator profiles could not load. Retry." });
  }
});

router.get("/qtone/admin/discovery", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    await ensureNativeObservationSchema();
    const market = resolvePlatformMarket(req);
    const boundary = await publicCreatorMarketFilter(market);
    const rows = await db.select({ id: creators.id, handle: creators.handle, links: creators.socialLinks })
      .from(creators).where(boundary).orderBy(creators.handle);
    const states = rows.length ? await db.select({
      creatorId: connections.creatorId, provider: connections.provider, status: connections.status,
      expiresAt: connections.expiresAt, lastImportedAt: connections.lastImportedAt,
    }).from(connections).where(inArray(connections.creatorId, rows.map(row => row.id))) : [];
    const rules = await savedRules(market);
    const since = new Date(Date.now() - rules.windowDays * 86_400_000).toISOString();
    const [telemetry] = await db.select({
      sessions: sql<number>`count(*)::int`,
      observedSeconds: sql<number>`coalesce(sum(${observations.observedSeconds}),0)::int`,
      completions: sql<number>`count(*) filter (where ${observations.completed})::int`,
    }).from(observations).innerJoin(creators, eq(creators.id, observations.creatorId))
      .where(and(boundary, sql`${observations.startedAt} >= ${since}`));
    const [unmeasurable] = await db.select({ n: sql<number>`count(*)::int` }).from(content)
      .innerJoin(creators, eq(creators.id, content.creatorId))
      .where(and(boundary, eq(content.status, "published"), sql`${content.mediaAssetId} is null and ${content.sourcePlatform} is not null`));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneAdminDiscoveryResponse.parse({
      rules, observations: { ...telemetry, unmeasurablePosts: unmeasurable.n },
      links: rows.flatMap(row => row.links.map(link => {
        const matching = states.filter(state => state.creatorId === row.id && state.provider === link.platform);
        const connected = matching.some(state => state.status === "active" && (!state.expiresAt || state.expiresAt > new Date()));
        const valid = validDiscoveryLink(link.url);
        return {
          handle: row.handle, platform: link.platform, url: link.url,
          status: !valid ? "invalid_url" : connected ? "authorized" : matching.length ? "authorization_required" : "public_link",
          detail: !valid ? "Use a public HTTPS address without credentials or a custom port."
            : connected ? "Authorization recorded. Public post availability is controlled by the provider."
              : matching.length ? "Reconnect in Studio; review provider permissions."
                : "Public post embeds may work. Full profile imports require supported authorization. Remote availability not checked.",
        };
      })),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Discovery administration failed");
    res.status(503).json({ error: "Discovery settings could not load." });
  }
});

router.put("/qtone/admin/discovery", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = UpdateQtoneDiscoveryRulesBody.safeParse(req.body);
  if (!parsed.success || (parsed.success && ![parsed.data.viewWeight, parsed.data.likeWeight,
    parsed.data.commentWeight, parsed.data.followerWeight].some(n => n > 0))) {
    res.status(400).json({ error: "Choose valid weights, with at least one above zero." }); return;
  }
  try {
    const market = resolvePlatformMarket(req);
    const boundary = await publicCreatorMarketFilter(market);
    const handles = [...new Set(parsed.data.featuredHandles)];
    const selected = handles.length ? await db.select({ handle: creators.handle }).from(creators)
      .where(and(boundary, eq(creators.status, "active"), inArray(creators.handle, handles))) : [];
    if (selected.length !== handles.length) {
      res.status(400).json({ error: "Featured handles must belong to active creators in this market." }); return;
    }
    const actorId = (await getQtoneUserId(req))!;
    const next = { ...parsed.data, featuredHandles: handles };
    // Existing append-only audit storage is the versioned settings source.
    // No DDL or changes to financial policy tables are needed.
    await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`discovery:${market}`}))`);
      const [previous] = await tx.select({ value: audit.afterState }).from(audit)
        .where(and(eq(audit.entityType, entityType), eq(audit.entityId, market)))
        .orderBy(desc(audit.createdAt), desc(audit.id)).limit(1);
      await tx.insert(audit).values({
        actorId, entityType, entityId: market, action: "discovery.rules.update",
        beforeState: previous?.value ?? DEFAULT_DISCOVERY_RULES, afterState: next,
      });
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(UpdateQtoneDiscoveryRulesResponse.parse(next));
  } catch (error) {
    req.log.error({ err: error }, "Discovery ranking update failed");
    res.status(503).json({ error: "Ranking settings were not saved." });
  }
});

export default router;
