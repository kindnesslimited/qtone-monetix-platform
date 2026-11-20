import { Router, type IRouter } from "express";
import { and, eq, gt } from "drizzle-orm";
import {
  ListQtoneFacebookPagesParams, ListQtoneFacebookPagesResponse,
  SelectQtoneFacebookPageBody, SelectQtoneFacebookPageParams, SelectQtoneFacebookPageResponse,
} from "@workspace/api-zod";
import { db, qtoneCreatorsTable, qtoneSocialConnectionsTable } from "@workspace/db";
import { requireQtoneCreator } from "../lib/qtone-auth";
import { decryptProviderSecret, encryptProviderSecret } from "../lib/qtone-social-providers";
import { FACEBOOK_SCOPES, fetchFacebookPages } from "../lib/qtone-facebook";

const router: IRouter = Router();

async function pendingConnection(creatorId: string, connectionId: string) {
  const [connection] = await db.select().from(qtoneSocialConnectionsTable).where(and(
    eq(qtoneSocialConnectionsTable.id, connectionId),
    eq(qtoneSocialConnectionsTable.creatorId, creatorId),
    eq(qtoneSocialConnectionsTable.provider, "facebook"),
    eq(qtoneSocialConnectionsTable.status, "select_page"),
  )).limit(1);
  return connection;
}

router.get("/qtone/me/connections/:connectionId/facebook-pages", requireQtoneCreator, async (req, res): Promise<void> => {
  const path = ListQtoneFacebookPagesParams.safeParse(req.params);
  if (!path.success) { res.status(400).json({ error: "Invalid Facebook connection." }); return; }
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const connection = await pendingConnection(creator.id, path.data.connectionId);
    if (!connection) { res.status(404).json({ error: "Pending Facebook connection not found." }); return; }
    if (!connection.expiresAt || connection.expiresAt.getTime() <= Date.now()) {
      res.status(409).json({ error: "Page selection expired. Reconnect Facebook to continue." }); return;
    }
    const pages = await fetchFacebookPages(decryptProviderSecret(connection.accessTokenCiphertext));
    // Explicit allowlist: never serialize Page access tokens, even to their owner.
    res.json(ListQtoneFacebookPagesResponse.parse(pages.map(page => ({
      id: page.id, name: page.name, category: page.category, profileUrl: page.profileUrl,
    }))));
  } catch (error) {
    req.log.warn({ err: error }, "Facebook Page list unavailable");
    res.status(502).json({ error: "Facebook did not return Pages. Grant Page access during authorization and try again." });
  }
});

router.post("/qtone/me/connections/:connectionId/facebook-pages", requireQtoneCreator, async (req, res): Promise<void> => {
  const path = SelectQtoneFacebookPageParams.safeParse(req.params);
  const body = SelectQtoneFacebookPageBody.safeParse(req.body);
  if (!path.success || !body.success) { res.status(400).json({ error: "Choose a valid Facebook Page." }); return; }
  const creator = res.locals.qtoneCreator as typeof qtoneCreatorsTable.$inferSelect;
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const connection = await pendingConnection(creator.id, path.data.connectionId);
    if (!connection) { res.status(404).json({ error: "Pending Facebook connection not found." }); return; }
    if (!connection.expiresAt || connection.expiresAt.getTime() <= Date.now()) {
      res.status(409).json({ error: "Page selection expired. Reconnect Facebook to continue." }); return;
    }
    // Re-fetch from Facebook. Client-supplied IDs alone never establish Page ownership.
    const pages = await fetchFacebookPages(decryptProviderSecret(connection.accessTokenCiphertext));
    const page = pages.find(item => item.id === body.data.pageId);
    if (!page) { res.status(403).json({ error: "Facebook has not granted you access to this Page." }); return; }
    const selected = await db.transaction(async tx => {
      const [pending] = await tx.select().from(qtoneSocialConnectionsTable).where(and(
        eq(qtoneSocialConnectionsTable.id, connection.id),
        eq(qtoneSocialConnectionsTable.creatorId, creator.id),
        eq(qtoneSocialConnectionsTable.status, "select_page"),
        gt(qtoneSocialConnectionsTable.expiresAt, new Date()),
      )).for("update");
      if (!pending) return null;
      const values = {
        username: page.id, displayName: page.name, profileUrl: page.profileUrl,
        avatarUrl: null, scopes: FACEBOOK_SCOPES,
        accessTokenCiphertext: encryptProviderSecret(page.accessToken),
        refreshTokenCiphertext: null, expiresAt: null, status: "active" as const,
      };
      const [saved] = await tx.insert(qtoneSocialConnectionsTable).values({
        creatorId: creator.id, provider: "facebook", providerAccountId: page.id, ...values,
      }).onConflictDoUpdate({
        target: [qtoneSocialConnectionsTable.creatorId, qtoneSocialConnectionsTable.provider, qtoneSocialConnectionsTable.providerAccountId],
        set: { ...values, updatedAt: new Date() },
      }).returning();
      // Discard the Facebook user token after the Page token has been saved.
      await tx.delete(qtoneSocialConnectionsTable).where(eq(qtoneSocialConnectionsTable.id, pending.id));
      return saved;
    });
    if (!selected) { res.status(409).json({ error: "This Page selection has expired or was already used." }); return; }
    res.json(SelectQtoneFacebookPageResponse.parse({
      id: selected.id, provider: selected.provider, username: selected.username,
      displayName: selected.displayName, profileUrl: selected.profileUrl,
      avatarUrl: selected.avatarUrl, status: selected.status,
      createdAt: selected.createdAt, lastImportedAt: selected.lastImportedAt,
    }));
  } catch (error) {
    req.log.warn({ err: error }, "Facebook Page selection failed");
    res.status(502).json({ error: "This Page could not be connected. Retry or reconnect Facebook." });
  }
});

export default router;
