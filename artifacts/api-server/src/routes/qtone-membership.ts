import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateQtoneMembershipOrderBody, GetQtoneMembershipOrderParams,
  GetQtoneMembershipConfigResponse, CreateQtoneMembershipOrderResponse,
  GetQtoneMembershipOrderResponse,
} from "@workspace/api-zod";
import { getQtoneUserId, isQtoneSameOriginRequest, requireQtoneAuth } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { memberOrderResponse, membershipConfig, membershipOrderFor,
  createMembershipOrder, refreshMembershipOrder } from "../lib/qtone-member-payments";
import { setQtonePaidAccessCookie } from "../lib/qtone-membership";

const router: IRouter = Router();
const limits = new Map<string, { count: number; expires: number }>();
function allowed(req: Request, res: Response, userId: string) {
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open this payment from QTONE." }); return false;
  }
  const now = Date.now();
  for (const [key, value] of limits) if (value.expires <= now) limits.delete(key);
  const rate = limits.get(userId) ?? { count: 0, expires: now + 60_000 };
  limits.set(userId, { ...rate, count: rate.count + 1 });
  if (rate.count >= 20) { res.status(429).json({ error: "Please wait a minute before checking again." }); return false; }
  return true;
}
router.use("/qtone/membership", (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (resolvePlatformMarket(req) !== "qtone") {
    res.status(404).json({ error: "This membership offer is available on QTONE." }); return;
  }
  next();
});
router.get("/qtone/membership/config", async (req, res) => {
  try { res.json(GetQtoneMembershipConfigResponse.parse(await membershipConfig())); }
  catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE membership methods");
    res.status(503).json({ error: "Membership checkout is temporarily unavailable. Utilities remain available." });
  }
});
router.post("/qtone/membership/orders", requireQtoneAuth, async (req, res) => {
  const userId = (await getQtoneUserId(req))!;
  if (!allowed(req, res, userId)) return;
  const body = CreateQtoneMembershipOrderBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Choose a payment method and a valid payment reference." }); return; }
  try {
    const row = await createMembershipOrder(userId, body.data);
    res.json(CreateQtoneMembershipOrderResponse.parse(memberOrderResponse(row)));
  } catch (error) {
    req.log.warn({ err: error }, "QTONE membership checkout could not start");
    const safe = new Set([
      "This payment method is unavailable. Choose another method.",
      "Enter a valid Rwanda Mobile Money number.",
      "This payment reference belongs to another method.",
      "The PayPal currency quote is unavailable.",
      "Your 30-day access is already active. No membership payment is needed.",
      "Verify your phone in Account before paying for membership.",
      "Membership payment routing needs administrator approval. No payment was started.",
    ]);
    res.status(409).json({ error: error instanceof Error && safe.has(error.message)
      ? error.message : "Membership checkout is unavailable. Check an existing payment before trying again." });
  }
});
router.get("/qtone/membership/orders/:orderId", requireQtoneAuth, async (req, res) => {
  const params = GetQtoneMembershipOrderParams.safeParse(req.params);
  if (!params.success) { res.status(404).json({ error: "Membership payment not found." }); return; }
  const row = await membershipOrderFor((await getQtoneUserId(req))!, params.data.orderId);
  if (!row) { res.status(404).json({ error: "Membership payment not found." }); return; }
  if (row.status === "paid" && row.accessExpiresAt && row.accessExpiresAt > new Date()) {
    setQtonePaidAccessCookie(req, res, row.id, row.accessExpiresAt);
  }
  res.json(GetQtoneMembershipOrderResponse.parse(memberOrderResponse(row)));
});
router.post("/qtone/membership/orders/:orderId/confirm", requireQtoneAuth, async (req, res) => {
  const userId = (await getQtoneUserId(req))!;
  if (!allowed(req, res, userId)) return;
  const params = GetQtoneMembershipOrderParams.safeParse(req.params);
  if (!params.success) { res.status(404).json({ error: "Membership payment not found." }); return; }
  try {
    const existing = await membershipOrderFor(userId, params.data.orderId);
    if (!existing) { res.status(404).json({ error: "Membership payment not found." }); return; }
    // Deliberately do not check current method settings here: disabling NEW
    // checkouts must not prevent recovery of a previously accepted payment.
    const row = await refreshMembershipOrder(existing, true);
    if (row.status === "paid" && row.accessExpiresAt && row.accessExpiresAt > new Date()) {
      setQtonePaidAccessCookie(req, res, row.id, row.accessExpiresAt);
    }
    res.json(GetQtoneMembershipOrderResponse.parse(memberOrderResponse(row)));
  } catch (error) {
    req.log.warn({ err: error }, "QTONE membership payment check pending");
    res.status(503).json({ error: "Payment could not be checked. Check again or contact support; do not pay twice." });
  }
});
export default router;
