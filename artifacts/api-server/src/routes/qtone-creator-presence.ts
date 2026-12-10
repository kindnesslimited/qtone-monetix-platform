import { Router, type IRouter } from "express";
import { and, count, eq, gte, lt } from "drizzle-orm";
import {
  db,
  qtoneCreatorPresenceTable,
  qtoneCreatorsTable,
} from "@workspace/db";
import {
  RecordQtoneCreatorPresenceParams,
  RecordQtoneCreatorPresenceResponse,
} from "@workspace/api-zod";
import {
  ensureQtoneUser,
  getQtoneUserId,
  isQtoneAdmin,
  isQtoneSameOriginRequest,
  requireQtoneAuth,
} from "../lib/qtone-auth";
import { publicCreatorMarketFilter } from "../lib/monetix-broadcaster-profiles";
import { activeCreatorPageAccessExpiresAt } from "../lib/creator-page-access";
import { getQtonePreviewState } from "../lib/qtone-preview";
import { resolvePlatformMarket } from "../lib/platform-market";
import { ensureQtoneCreatorPresenceSchema } from "../lib/qtone-creator-presence";

const router: IRouter = Router();
const ACTIVE_WINDOW_MS = 60_000;
let lastCleanupAt = 0;

async function countCurrentViewers(creatorId: string): Promise<number> {
  const [row] = await db.select({ total: count() })
    .from(qtoneCreatorPresenceTable)
    .where(and(
      eq(qtoneCreatorPresenceTable.creatorId, creatorId),
      gte(qtoneCreatorPresenceTable.lastSeenAt, new Date(Date.now() - ACTIVE_WINDOW_MS)),
    ));
  return Number(row?.total ?? 0);
}

router.post("/qtone/creators/:handle/presence", requireQtoneAuth, async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open this page from QTONE or Monetix." });
    return;
  }
  const params = RecordQtoneCreatorPresenceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "A valid creator handle is required." });
    return;
  }
  const userId = await getQtoneUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Sign in to record page presence." });
    return;
  }

  try {
    const [creator] = await db.select().from(qtoneCreatorsTable).where(and(
      eq(qtoneCreatorsTable.handle, params.data.handle.toLowerCase()),
      eq(qtoneCreatorsTable.status, "active"),
      await publicCreatorMarketFilter(resolvePlatformMarket(req)),
    )).limit(1);
    if (!creator) {
      res.status(404).json({ error: "Creator unavailable." });
      return;
    }

    const paid = Boolean(await activeCreatorPageAccessExpiresAt(userId, resolvePlatformMarket(req)));
    const preview = getQtonePreviewState(req)?.canPlay === true;
    const admin = await isQtoneAdmin(req);
    if (creator.userId !== userId && !admin && !paid && !preview) {
      res.status(403).json({ error: "Creator page access is required." });
      return;
    }

    await ensureQtoneCreatorPresenceSchema();
    await ensureQtoneUser(userId);
    if (creator.userId !== userId && !admin) {
      await db.insert(qtoneCreatorPresenceTable).values({
        creatorId: creator.id,
        viewerUserId: userId,
        lastSeenAt: new Date(),
      }).onConflictDoUpdate({
        target: [qtoneCreatorPresenceTable.creatorId, qtoneCreatorPresenceTable.viewerUserId],
        set: { lastSeenAt: new Date() },
      });
    }

    if (Date.now() - lastCleanupAt > 15 * 60_000) {
      lastCleanupAt = Date.now();
      try {
        await db.delete(qtoneCreatorPresenceTable)
          .where(lt(qtoneCreatorPresenceTable.lastSeenAt, new Date(Date.now() - 24 * 60 * 60_000)));
      } catch (error) {
        lastCleanupAt = 0;
        req.log.warn({ err: error }, "Unable to clear stale creator page presence");
      }
    }

    res.setHeader("Cache-Control", "private, no-store");
    res.json(RecordQtoneCreatorPresenceResponse.parse({
      activePageViewers: await countCurrentViewers(creator.id),
      asOf: new Date().toISOString(),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to record creator page presence");
    res.status(503).json({ error: "Page presence could not be updated." });
  }
});

export default router;
