import { Router, type IRouter } from "express";
import { StartQtonePreviewResponse } from "@workspace/api-zod";
import { getQtoneUserId, isQtoneAdmin, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { startQtonePreview } from "../lib/qtone-preview";
import { db, qtoneUtilityOrdersTable } from "@workspace/db";
import { and, desc, eq, gt } from "drizzle-orm";
import { clearPaidAccessCookie, getQtonePaidAccessExpiry, setQtonePaidAccessCookie } from "../lib/qtone-membership";
import { resolvePlatformMarket } from "../lib/platform-market";
import { activeMonetixCardPass } from "../lib/monetix-card-passes";
import { activeQtoneMembershipPass } from "../lib/qtone-member-payments";

const router: IRouter = Router();

router.post("/qtone/preview/start", async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Preview sessions can only be started from QTONE." });
    return;
  }
  try {
    res.setHeader("Cache-Control", "private, no-store");
    if (resolvePlatformMarket(req) === "monetix") {
      const userId = await getQtoneUserId(req);
      const pass = userId ? await activeMonetixCardPass(userId) : null;
      if (pass?.accessExpiresAt) {
        setQtonePaidAccessCookie(req, res, pass.id, pass.accessExpiresAt);
        res.json(StartQtonePreviewResponse.parse({
          state: "paid", remainingSeconds: 0, expiresAt: pass.accessExpiresAt.toISOString(), canPlay: true,
        }));
        return;
      }
      // A refunded pass or a switch to an unpaid account must not keep access.
      clearPaidAccessCookie(req, res);
      res.json(StartQtonePreviewResponse.parse(startQtonePreview(req, res, true)));
      return;
    }
    // QTONE administrators may inspect creator work without buying access.
    // This is a role check on the authenticated server session, not a client
    // entitlement or a paid-access cookie, and it does not grant view rewards.
    const userId = await getQtoneUserId(req);
    if (resolvePlatformMarket(req) === "qtone" && userId && await isQtoneAdmin(req)) {
      res.json(StartQtonePreviewResponse.parse({
        state: "admin", remainingSeconds: 0, expiresAt: null, canPlay: true,
      }));
      return;
    }
    // Recover an authenticated buyer's entitlement after login, navigation or a
    // lost browser cookie. Never infer payment success from client-side state.
    if (resolvePlatformMarket(req) === "qtone") {
      if (userId) {
        const membership = await activeQtoneMembershipPass(userId);
        if (membership?.accessExpiresAt) {
          setQtonePaidAccessCookie(req, res, membership.id, membership.accessExpiresAt);
          res.json(StartQtonePreviewResponse.parse({
            state: "paid", remainingSeconds: 0,
            expiresAt: membership.accessExpiresAt.toISOString(), canPlay: true,
          }));
          return;
        }
        const [order] = await db.select({
          id: qtoneUtilityOrdersTable.id,
          expiresAt: qtoneUtilityOrdersTable.accessExpiresAt,
        }).from(qtoneUtilityOrdersTable).where(and(
          eq(qtoneUtilityOrdersTable.userId, userId),
          eq(qtoneUtilityOrdersTable.status, "delivered"),
          eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
          gt(qtoneUtilityOrdersTable.accessExpiresAt, new Date()),
        )).orderBy(desc(qtoneUtilityOrdersTable.accessExpiresAt)).limit(1);
        if (order?.expiresAt) {
          setQtonePaidAccessCookie(req, res, order.id, order.expiresAt);
          res.json(StartQtonePreviewResponse.parse({
            state: "paid", remainingSeconds: 0,
            expiresAt: order.expiresAt.toISOString(), canPlay: true,
          }));
          return;
        }
        // Revoked/refunded memberships and account switches cannot retain an
        // earlier signed access cookie.
        clearPaidAccessCookie(req, res);
      }
    }
    res.json(StartQtonePreviewResponse.parse(startQtonePreview(req, res, !!userId)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to start QTONE preview session");
    res.status(503).json({ error: "QTONE preview is temporarily unavailable." });
  }
});

export default router;
