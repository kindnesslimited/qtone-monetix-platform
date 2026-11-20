import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq } from "drizzle-orm";
import { db, monetixCardPassesTable, qtoneUsersTable } from "@workspace/db";
import { GetMonetixCardCheckoutParams, CreateMonetixCardCheckoutResponse, GetMonetixCardConfigResponse, GetMonetixCardCheckoutResponse } from "@workspace/api-zod";
import { getQtoneUserId, isQtoneSameOriginRequest, requireQtoneAuth } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { getUncachableStripeClient } from "../stripeClient";
import { cardPassResponse, confirmMonetixCardPass, createMonetixCardPass } from "../lib/monetix-card-passes";
import { monetixStripeReady } from "../lib/monetix-stripe-setup";
import { MONETIX_CARD_AMOUNT_MINOR, MONETIX_CARD_CURRENCY } from "../lib/monetix-card-policy";
import { setQtonePaidAccessCookie } from "../lib/qtone-membership";

const router: IRouter = Router();
const attempts = new Map<string, { count: number; until: number }>();

export async function monetixBuyer(req: Request, res: Response) {
  const userId = await getQtoneUserId(req);
  if (!userId) { res.status(401).json({ error: "Sign in before paying." }); return null; }
  const [user] = await db.select().from(qtoneUsersTable).where(eq(qtoneUsersTable.clerkUserId, userId)).limit(1);
  const countryCode = user?.countryCode?.toUpperCase();
  if (!countryCode || !/^[A-Z]{2}$/.test(countryCode)) {
    res.status(409).json({ error: "Set your account country before paying." }); return null;
  }
  const host = req.hostname.toLowerCase();
  const development = host.endsWith(".replit.dev") || host === "localhost" || host === "127.0.0.1";
  // The preview's presentation flag alone is never authority to buy a pass.
  if (resolvePlatformMarket(req) !== "monetix" && !development) {
    res.status(403).json({ error: "Open this membership checkout from Monetix." }); return null;
  }
  return { userId, countryCode };
}

router.get("/monetix/card/config", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetMonetixCardConfigResponse.parse({
    available: monetixStripeReady(), amountMinor: MONETIX_CARD_AMOUNT_MINOR, currency: MONETIX_CARD_CURRENCY, accessDays: 30,
  }));
});

router.post("/monetix/card/checkout", requireQtoneAuth, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open checkout from Monetix." }); return; }
  try {
    const account = await monetixBuyer(req, res);
    if (!account) return;
    if (!monetixStripeReady()) { res.status(503).json({ error: "Card checkout is not available yet." }); return; }
    const now = Date.now();
    if (attempts.size > 5000) for (const [key, item] of attempts) if (item.until < now) attempts.delete(key);
    const limit = attempts.get(account.userId);
    if (limit && limit.until > now && limit.count >= 10) {
      res.status(429).json({ error: "Wait a minute before checking out again." }); return;
    }
    attempts.set(account.userId, { count: limit && limit.until > now ? limit.count + 1 : 1, until: limit && limit.until > now ? limit.until : now + 60_000 });
    const result = await createMonetixCardPass(req, account.userId, account.countryCode);
    let order = result.order;
    if (order.status === "pending" && !result.checkoutUrl && order.checkoutSessionId) {
      const stripe = await getUncachableStripeClient();
      order = await confirmMonetixCardPass(await stripe.checkout.sessions.retrieve(order.checkoutSessionId)) ?? order;
    }
    if (order.status === "paid" && order.accessExpiresAt) {
      setQtonePaidAccessCookie(req, res, order.id, order.accessExpiresAt);
    }
    res.json(CreateMonetixCardCheckoutResponse.parse(cardPassResponse(order, result.checkoutUrl)));
  } catch (error) {
    const failure = error as { type?: unknown; code?: unknown; param?: unknown; statusCode?: unknown };
    const safe = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_.[\]-]{1,100}$/.test(value) ? value : undefined;
    req.log.warn({ provider: "stripe", type: safe(failure?.type), code: safe(failure?.code),
      param: safe(failure?.param), statusCode: typeof failure?.statusCode === "number" ? failure.statusCode : undefined },
    "Card checkout failed; preserve the existing attempt.");
    res.status(503).json({ error: "Checkout could not be confirmed. Retry to recover the same payment; do not start another payment." });
  }
});

router.get("/monetix/card/checkout/:sessionId", requireQtoneAuth, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const params = GetMonetixCardCheckoutParams.safeParse(req.params);
  if (!params.success) { res.status(404).json({ error: "Payment not found." }); return; }
  try {
    const account = await monetixBuyer(req, res);
    if (!account) return;
    const [order] = await db.select().from(monetixCardPassesTable).where(and(
      eq(monetixCardPassesTable.checkoutSessionId, params.data.sessionId),
      eq(monetixCardPassesTable.userId, account.userId),
    )).limit(1);
    if (!order) { res.status(404).json({ error: "Payment not found for your account." }); return; }
    const stripe = await getUncachableStripeClient();
    const session = await stripe.checkout.sessions.retrieve(params.data.sessionId);
    const verified = await confirmMonetixCardPass(session) ?? order;
    if (verified.status === "paid" && verified.accessExpiresAt && verified.accessExpiresAt > new Date()) {
      setQtonePaidAccessCookie(req, res, verified.id, verified.accessExpiresAt);
    }
    res.json(GetMonetixCardCheckoutResponse.parse(cardPassResponse(verified)));
  } catch {
    res.status(503).json({ error: "Payment verification is unavailable. Do not pay again; retry this check." });
  }
});

export default router;
