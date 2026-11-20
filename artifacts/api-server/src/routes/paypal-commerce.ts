import { reconcileMembershipNotification } from "../lib/qtone-member-payments";
import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, paypalCommerceTable, qtoneCreatorsTable, qtoneUtilityOrdersTable } from "@workspace/db";
import { QuotePaypalUtilityBody, QuotePaypalUtilityResponse, RefreshPaypalCommerceParams,
  RefreshPaypalCommerceResponse, StartPaypalCreatorSubscriptionResponse, CancelPaypalCreatorSubscriptionResponse } from "@workspace/api-zod";
import { getQtoneUserId, isQtoneSameOriginRequest, requireQtoneAuth } from "../lib/qtone-auth";
import { resolvePlatformMarket, isCountryInPlatformMarket } from "../lib/platform-market";
import { commerceResponse, quotePaypalUtility, refreshPaypalCommerce, startPaypalSubscription,
  cancelPaypalSubscription, creatorPaypalRecord, verifyCommerceWebhook, reconcilePaypalSaleRefund } from "../lib/paypal-commerce";
import { reconcileOrder } from "./qtone-utilities";
const router: IRouter = Router();
const traffic = new Map<string, { count: number; until: number }>();
router.use("/qtone/paypal", (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.path === "/webhook") { next(); return; }
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open payment from this platform." }); return; }
  const key = `${req.ip}:${req.path}`;
  const old = traffic.get(key);
  const current = old && old.until > Date.now() ? old : { count: 0, until: Date.now() + 60_000 };
  if (++current.count > 40) { res.status(429).json({ error: "Please wait before checking again." }); return; }
  if (traffic.size > 10000) for (const [id, entry] of traffic) if (entry.until < Date.now()) traffic.delete(id);
  traffic.set(key, current); next();
});
router.post("/qtone/paypal/utility-quote", requireQtoneAuth, async (req, res): Promise<void> => {
  if (resolvePlatformMarket(req) !== "qtone") { res.status(404).json({ error: "Rwanda utilities are only available in QTONE." }); return; }
  const input = QuotePaypalUtilityBody.safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: "Choose a valid service and amount." }); return; }
  try {
    res.json(QuotePaypalUtilityResponse.parse(await quotePaypalUtility((await getQtoneUserId(req))!, input.data.quoteId, input.data.amount)));
  } catch (error) {
    res.status(409).json({ error: error instanceof Error ? error.message : "PayPal quote unavailable." });
  }
});
router.post("/qtone/paypal/payments/:paymentId", requireQtoneAuth, async (req, res): Promise<void> => {
  const parsed = RefreshPaypalCommerceParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid payment reference." }); return; }
  const [row] = await db.select().from(paypalCommerceTable).where(and(
    eq(paypalCommerceTable.id, parsed.data.paymentId), eq(paypalCommerceTable.userId, (await getQtoneUserId(req))!),
    eq(paypalCommerceTable.market, resolvePlatformMarket(req))));
  if (!row) { res.status(404).json({ error: "Payment not found." }); return; }
  try {
    const updated = await refreshPaypalCommerce(row.id);
    if (row.kind === "utility") {
      const [order] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, row.subjectId));
      if (order) await reconcileOrder(order);
    }
    res.json(RefreshPaypalCommerceResponse.parse(commerceResponse(updated)));
  } catch {
    res.status(503).json({ error: "Payment confirmation is pending. Check this same payment; do not pay again." });
  }
});
async function creatorFor(userId: string, market: string) {
  const [creator] = await db.select().from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.userId, userId)).limit(1);
  return creator?.status === "active" && isCountryInPlatformMarket(market as "qtone" | "monetix", creator.countryCode) ? creator : null;
}
router.post("/qtone/paypal/subscription", requireQtoneAuth, async (req, res): Promise<void> => {
  const userId = (await getQtoneUserId(req))!;
  const market = resolvePlatformMarket(req);
  const creator = await creatorFor(userId, market);
  if (!creator) { res.status(403).json({ error: "Create your creator account first." }); return; }
  try { res.json(StartPaypalCreatorSubscriptionResponse.parse(commerceResponse(await startPaypalSubscription(userId, creator.id, market)))); }
  catch (error) { res.status(409).json({ error: error instanceof Error ? error.message : "Subscription unavailable." }); }
});
router.post("/qtone/paypal/subscription/cancel", requireQtoneAuth, async (req, res): Promise<void> => {
  const userId = (await getQtoneUserId(req))!;
  const market = resolvePlatformMarket(req);
  const creator = await creatorFor(userId, market);
  const row = creator ? await creatorPaypalRecord(creator.id, market) : null;
  if (!row || row.userId !== userId) { res.status(404).json({ error: "Subscription not found." }); return; }
  try { res.json(CancelPaypalCreatorSubscriptionResponse.parse(commerceResponse(await cancelPaypalSubscription(row)))); }
  catch { res.status(503).json({ error: "Cancellation not yet confirmed. Check the same subscription." }); }
});
router.post("/qtone/paypal/webhook", async (req, res): Promise<void> => {
  const market = resolvePlatformMarket(req);
  const event = req.body as { event_type?: string; resource?: { id?: string; sale_id?: string; billing_agreement_id?: string;
    supplementary_data?: { related_ids?: { order_id?: string; capture_id?: string } } } };
  try {
    const headers = Object.fromEntries(Object.entries(req.headers).map(([key, value]) => [key, typeof value === "string" ? value : undefined]));
    if (!await verifyCommerceWebhook(market, headers, event)) { res.status(400).json({ error: "Invalid notification signature." }); return; }
    const resource = event.resource;
    if (["PAYMENT.SALE.REFUNDED", "PAYMENT.SALE.REVERSED"].includes(event.event_type ?? "")) {
      await reconcilePaypalSaleRefund(market, resource?.sale_id ?? resource?.id);
    }
    const providerId = resource?.billing_agreement_id ?? resource?.supplementary_data?.related_ids?.order_id ??
      (event.event_type?.startsWith("BILLING.SUBSCRIPTION.") ? resource?.id : null);
    let rows = providerId ? await db.select().from(paypalCommerceTable).where(and(
      eq(paypalCommerceTable.providerId, providerId), eq(paypalCommerceTable.market, market),
    )) : [];
    // Capture/refund events may omit the order ID. The saved capture reference is authoritative.
    const captureId = resource?.supplementary_data?.related_ids?.capture_id ?? resource?.id;
    if (market === "qtone") await reconcileMembershipNotification("paypal", providerId ?? undefined, captureId);
    if (!rows.length && captureId) {
      rows = await db.select().from(paypalCommerceTable).where(and(eq(paypalCommerceTable.market, market),
        sql`${paypalCommerceTable.evidence}->>'captureId' = ${captureId}`));
    }
    for (const row of rows) {
      await refreshPaypalCommerce(row.id, true);
      if (row.kind === "utility") {
        const [order] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, row.subjectId));
        if (order) await reconcileOrder(order);
      }
    }
    res.json({ received: true });
  } catch { res.status(503).json({ error: "Notification will be retried." }); }
});
export default router;
