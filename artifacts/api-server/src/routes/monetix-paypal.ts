import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq, or } from "drizzle-orm";
import { db, monetixCardPassesTable } from "@workspace/db";
import {
  ConfirmMonetixPaypalCheckoutParams, ConfirmMonetixPaypalCheckoutResponse,
  CreateMonetixPaypalCheckoutResponse, GetMonetixPaypalConfigResponse,
} from "@workspace/api-zod";
import { requireQtoneAuth, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { monetixBuyer } from "./monetix-card";
import { cardPassResponse } from "../lib/monetix-card-passes";
import { confirmPaypalPass, createPaypalPass, monetixPaypalReady, PAYPAL_PREFIX, verifyPaypalWebhook } from "../lib/monetix-paypal";
import { setQtonePaidAccessCookie } from "../lib/qtone-membership";

const router: IRouter = Router();
const limits = new Map<string, { count: number; until: number }>();
router.post("/monetix/paypal/webhook", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const headers = Object.fromEntries([
    "paypal-transmission-id", "paypal-transmission-sig", "paypal-cert-url",
    "paypal-transmission-time", "paypal-auth-algo",
  ].map(name => [name, req.get(name)]));
  if (Object.values(headers).some(value => !value || value.length > 4096)) {
    res.status(400).json({ error: "Missing PayPal signature." }); return;
  }
  try {
    if (!await verifyPaypalWebhook(headers, req.body)) {
      res.status(400).json({ error: "Invalid PayPal signature." }); return;
    }
    const event = req.body;
    if (!event?.event_type?.startsWith("PAYMENT.CAPTURE.") || !event.resource) {
      res.json({ received: true }); return;
    }
    const resource = event.resource;
    const related = resource.supplementary_data?.related_ids;
    const orderId = typeof related?.order_id === "string" ? related.order_id : "";
    const captureLink = Array.isArray(resource.links) ? resource.links.find((link: { rel?: string }) => link.rel === "up")?.href : "";
    const linkedCapture = typeof captureLink === "string"
      ? /^https:\/\/api(?:-m)?\.paypal\.com\/v2\/payments\/captures\/([A-Z0-9]+)$/.exec(captureLink)?.[1] : "";
    const captureId = linkedCapture || related?.capture_id || resource.id;
    if (typeof captureId !== "string" || !/^[A-Z0-9]{8,32}$/.test(captureId)) {
      res.json({ received: true }); return;
    }
    const [row] = await db.select().from(monetixCardPassesTable).where(or(
      eq(monetixCardPassesTable.paymentIntentId, `${PAYPAL_PREFIX}${captureId}`),
      eq(monetixCardPassesTable.checkoutSessionId, `${PAYPAL_PREFIX}${orderId}`),
    )).limit(1);
    if (row?.checkoutSessionId?.startsWith(PAYPAL_PREFIX)) await confirmPaypalPass(row);
    res.json({ received: true });
  } catch {
    res.status(503).json({ error: "Retry payment notification delivery." });
  }
});
function sameOrigin(req: Request, res: Response) {
  res.setHeader("Cache-Control", "private, no-store");
  if (isQtoneSameOriginRequest(req)) return true;
  res.status(403).json({ error: "Open payment approval from Monetix." });
  return false;
}
function allowed(userId: string, res: Response) {
  const now = Date.now();
  for (const [id, item] of limits) if (item.until < now) limits.delete(id);
  const item = limits.get(userId) ?? { count: 0, until: now + 60_000 };
  item.count++;
  limits.set(userId, item);
  if (item.count <= 15) return true;
  res.status(429).json({ error: "Please wait a minute before checking payment again." });
  return false;
}
router.get("/monetix/paypal/config", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetMonetixPaypalConfigResponse.parse({
    available: monetixPaypalReady(), amountMinor: 50, currency: "eur", accessDays: 30,
  }));
});
router.post("/monetix/paypal/checkout", requireQtoneAuth, async (req, res): Promise<void> => {
  if (!sameOrigin(req, res)) return;
  try {
    const account = await monetixBuyer(req, res);
    if (!account || !allowed(account.userId, res)) return;
    if (!monetixPaypalReady()) { res.status(503).json({ error: "PayPal is not ready. Choose another available method." }); return; }
    const result = await createPaypalPass(account.userId, account.countryCode);
    res.json(CreateMonetixPaypalCheckoutResponse.parse({ ...cardPassResponse(result.order), checkoutUrl: result.checkoutUrl }));
  } catch {
    res.status(503).json({ error: "PayPal checkout could not be confirmed. Retry to recover the same payment; do not pay twice." });
  }
});
router.post("/monetix/paypal/checkout/:orderId/confirm", requireQtoneAuth, async (req, res): Promise<void> => {
  if (!sameOrigin(req, res)) return;
  const params = ConfirmMonetixPaypalCheckoutParams.safeParse(req.params);
  if (!params.success) { res.status(404).json({ error: "Payment not found." }); return; }
  try {
    const account = await monetixBuyer(req, res);
    if (!account || !allowed(account.userId, res)) return;
    const [row] = await db.select().from(monetixCardPassesTable).where(and(
      eq(monetixCardPassesTable.userId, account.userId),
      eq(monetixCardPassesTable.checkoutSessionId, `${PAYPAL_PREFIX}${params.data.orderId}`),
    )).limit(1);
    if (!row) { res.status(404).json({ error: "Payment not found for your account." }); return; }
    const paid = await confirmPaypalPass(row, true);
    if (paid.status === "paid" && paid.accessExpiresAt && paid.accessExpiresAt > new Date()) {
      setQtonePaidAccessCookie(req, res, paid.id, paid.accessExpiresAt);
    }
    res.json(ConfirmMonetixPaypalCheckoutResponse.parse(cardPassResponse(paid)));
  } catch {
    res.status(503).json({ error: "PayPal confirmation is unavailable. Do not pay again. Retry this payment check." });
  }
});
export default router;
