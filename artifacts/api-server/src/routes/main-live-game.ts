import { getAuth } from "@clerk/express";
import { eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetQtoneAdminMainLiveGameResponse,
  GetQtoneMainLiveGameResponse,
  SaveQtoneAdminMainLiveGameBody,
  SaveQtoneAdminMainLiveGameResponse,
} from "@workspace/api-zod";
import { db, qtoneAdminAuditTable, qtoneMainLiveGameTable } from "@workspace/db";
import { requireQtoneAdmin } from "../lib/qtone-auth";
import { isSafeMainLiveGamePlayerUrl } from "../lib/main-live-game-url";

const router: IRouter = Router();
const MAIN_GAME_ID = "primary";

router.get("/qtone/main-live-game", async (_req, res): Promise<void> => {
  try {
    const [row] = await db.select().from(qtoneMainLiveGameTable)
      .where(eq(qtoneMainLiveGameTable.id, MAIN_GAME_ID)).limit(1);
    res.setHeader("Cache-Control", "public, max-age=20, stale-while-revalidate=30");
    res.json(GetQtoneMainLiveGameResponse.parse({
      game: row?.enabled ? row : null,
    }));
  } catch {
    res.setHeader("Cache-Control", "no-store");
    res.status(503).json({ error: "The main live game is temporarily unavailable." });
  }
});

router.get("/qtone/admin/main-live-game", requireQtoneAdmin, async (_req, res): Promise<void> => {
  try {
    const [row] = await db.select().from(qtoneMainLiveGameTable)
      .where(eq(qtoneMainLiveGameTable.id, MAIN_GAME_ID)).limit(1);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtoneAdminMainLiveGameResponse.parse({ game: row ?? null }));
  } catch {
    res.setHeader("Cache-Control", "private, no-store");
    res.status(503).json({ error: "Main live-game settings could not be loaded." });
  }
});

router.put("/qtone/admin/main-live-game", requireQtoneAdmin, async (req, res): Promise<void> => {
  const body = SaveQtoneAdminMainLiveGameBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({
      error: "Enter a valid HTTPS player URL on a public hostname. The provider must allow embedding.",
    });
    return;
  }
  const title = body.data.title.trim();
  const playerUrl = body.data.playerUrl.trim();
  if (title.length < 3 || !isSafeMainLiveGamePlayerUrl(playerUrl)) {
    res.status(400).json({
      error: "Enter a title of at least three characters and a valid HTTPS player URL on a public hostname.",
    });
    return;
  }

  const actorId = getAuth(req).userId ?? "qtone-admin";
  try {
    const saved = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(qtoneMainLiveGameTable)
        .where(eq(qtoneMainLiveGameTable.id, MAIN_GAME_ID))
        .for("update")
        .limit(1);
      const [row] = await tx.insert(qtoneMainLiveGameTable).values({
        id: MAIN_GAME_ID,
        title,
        playerUrl,
        enabled: body.data.enabled,
        createdBy: actorId,
        updatedBy: actorId,
      }).onConflictDoUpdate({
        target: qtoneMainLiveGameTable.id,
        set: {
          title,
          playerUrl,
          enabled: body.data.enabled,
          updatedBy: actorId,
          updatedAt: new Date(),
        },
      }).returning();
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: before ? "update_main_live_game" : "create_main_live_game",
        entityType: "main_live_game",
        entityId: MAIN_GAME_ID,
        beforeState: before ?? null,
        afterState: row,
      });
      return row;
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(SaveQtoneAdminMainLiveGameResponse.parse({ game: saved }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to save the main live game");
    res.status(503).json({ error: "Main live-game settings could not be saved. Please retry." });
  }
});

export default router;
