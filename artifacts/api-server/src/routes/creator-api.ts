import { Router, type IRouter, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  db, qtoneCreatorsTable, qtoneContentTable, creatorApiAppsTable, creatorApiKeysTable,
  creatorApiPaymentsTable, creatorApiAuditTable, type CreatorApiApp,
} from "@workspace/db";
import {
  GetCreatorApiPortalResponse, CreateCreatorApiAppBody, CreateCreatorApiAppResponse,
  CreateCreatorApiKeyBody, CreateCreatorApiKeyParams, CreateCreatorApiKeyResponse,
  RevokeCreatorApiKeyParams, SimulateCreatorApiPaymentBody, SimulateCreatorApiPaymentParams,
  GetCreatorApiAdminResponse, UpdateCreatorApiAppStatusBody, UpdateCreatorApiAppStatusParams,
  CreateCreatorWebsitePaymentBody, CreateCreatorWebsitePaymentResponse, GetCreatorWebsitePaymentParams,
  GetCreatorWebsitePaymentResponse, GetCreatorWebsiteContentQueryParams, GetCreatorWebsiteContentResponse,
  CreateCreatorApiBillingResponse, ManageCreatorApiBillingResponse,
  RefreshCreatorApiPaymentParams, RefreshCreatorApiPaymentResponse,
} from "@workspace/api-zod";
import { getQtoneUserId, requireQtoneAdmin, requireQtoneAuth, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { isCountryInPlatformMarket, resolvePlatformMarket } from "../lib/platform-market";
import { creatorApiBilling, creatorApiOrigin, createCreatorApiSubscription, manageCreatorApiSubscription } from "../lib/creator-api-billing";
import { creatorApiHash, creatorApiSecret, deliverCreatorWebhook, newCreatorApiKey, validateCreatorWebsite } from "../lib/creator-api-security";
import { creatorMobileMoneyPlan, creatorMobileMoneyAvailable, submitCreatorCollection, refreshCreatorCollection } from "../lib/creator-api-mobile-money";
import { creatorCardCheckout, refreshCreatorCard, validateCreatorCard } from "../lib/creator-api-card";
import { monetixStripeReady } from "../lib/monetix-stripe-setup";

const router: IRouter = Router();
class ApiFailure extends Error { constructor(public status: number, message: string) { super(message); } }
const wrap = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "private, no-store");
  try { await fn(req, res); }
  catch (error) {
    if (error instanceof ApiFailure) { res.status(error.status).json({ error: error.message }); return; }
    if (error instanceof Error && error.name === "ZodError") { res.status(400).json({ error: "Check the required fields and try again." }); return; }
    req.log.warn({ kind: error instanceof Error ? error.name : "UnknownError", operation: req.route?.path },
      "Creator API request unavailable. Preserve the same payment attempt when retrying.");
    res.status(503).json({ error: "The request could not be completed. Retry the same request; do not start another payment." });
  }
};
async function context(req: Request) {
  const userId = await getQtoneUserId(req);
  if (!userId) throw new ApiFailure(401, "Sign in to your existing creator account.");
  const [creator] = await db.select().from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.userId, userId)).limit(1);
  const market = resolvePlatformMarket(req);
  if (!creator || creator.status !== "active" || !isCountryInPlatformMarket(market, creator.countryCode)) {
    throw new ApiFailure(403, "An active creator profile in this platform is required. Open Creator Studio to manage your profile.");
  }
  if (req.method !== "GET" && !isQtoneSameOriginRequest(req)) throw new ApiFailure(403, "Open this action from your creator account.");
  return { creator, userId, market };
}
async function ownedApp(appId: string, creatorId: string) {
  const [app] = await db.select().from(creatorApiAppsTable).where(and(
    eq(creatorApiAppsTable.id, appId), eq(creatorApiAppsTable.creatorId, creatorId),
  )).limit(1);
  if (!app) throw new ApiFailure(404, "Website not found for your account.");
  return app;
}
const website = (app: CreatorApiApp) => ({ ...app, createdAt: app.createdAt.toISOString() });
const paymentResponse = (row: typeof creatorApiPaymentsTable.$inferSelect) => ({
  ...row, createdAt: row.createdAt.toISOString(),
});
async function audit(appId: string, actor: string, action: string) {
  await db.insert(creatorApiAuditTable).values({ appId, actor, action });
}
const traffic = new Map<string, { count: number; until: number }>();
function throttle(id: string, max = 120) {
  const now = Date.now();
  if (traffic.size > 10000) for (const [key, item] of traffic) if (item.until <= now) traffic.delete(key);
  const current = traffic.get(id);
  const item = current && current.until > now ? current : { count: 0, until: now + 60_000 };
  item.count++; traffic.set(id, item);
  if (item.count > max) throw new ApiFailure(429, "Too many API requests. Wait one minute and retry.");
}
router.get("/creator-api/portal", requireQtoneAuth, wrap(async (req, res) => {
  const { creator, market } = await context(req);
  const apps = await db.select().from(creatorApiAppsTable).where(eq(creatorApiAppsTable.creatorId, creator.id)).orderBy(desc(creatorApiAppsTable.createdAt));
  const ids = apps.map(app => app.id);
  const keys = ids.length ? await db.select({
    id: creatorApiKeysTable.id, appId: creatorApiKeysTable.appId, environment: creatorApiKeysTable.environment,
    prefix: creatorApiKeysTable.prefix, revokedAt: creatorApiKeysTable.revokedAt,
    lastUsedAt: creatorApiKeysTable.lastUsedAt, createdAt: creatorApiKeysTable.createdAt,
  }).from(creatorApiKeysTable).where(inArray(creatorApiKeysTable.appId, ids)).orderBy(desc(creatorApiKeysTable.createdAt)) : [];
  const payments = ids.length ? await db.select().from(creatorApiPaymentsTable).where(inArray(creatorApiPaymentsTable.appId, ids))
    .orderBy(desc(creatorApiPaymentsTable.createdAt)).limit(200) : [];
  let billing;
  try { billing = await creatorApiBilling(creator.id); }
  catch { billing = { active: false, available: false, amountMinor: 5000, currency: "USD", interval: "month", expiresAt: null }; }
  res.json(GetCreatorApiPortalResponse.parse({
    creatorName: creator.displayName, market, apiBaseUrl: `${creatorApiOrigin(market)}/api/creator-api/v1`,
    livePaymentsEnabled: await creatorMobileMoneyAvailable(market), cardPaymentsEnabled: monetixStripeReady(), apps: apps.map(website),
    keys: keys.map(key => ({ ...key, createdAt: key.createdAt.toISOString(), revokedAt: key.revokedAt?.toISOString() ?? null, lastUsedAt: key.lastUsedAt?.toISOString() ?? null })),
    payments: payments.map(paymentResponse), billing,
  }));
}));
router.post("/creator-api/apps", requireQtoneAuth, wrap(async (req, res) => {
  const { creator, userId, market } = await context(req);
  throttle(`apps:${userId}`, 20);
  const input = CreateCreatorApiAppBody.parse(req.body);
  let websiteUrl: string;
  let webhookUrl: string | null;
  try {
    websiteUrl = validateCreatorWebsite(input.websiteUrl);
    webhookUrl = input.webhookUrl ? validateCreatorWebsite(input.webhookUrl) : null;
    if (webhookUrl && new URL(webhookUrl).origin !== new URL(websiteUrl).origin) {
      throw new Error("Webhook must be on the registered website.");
    }
  } catch { throw new ApiFailure(400, "Use a public HTTPS website. The webhook, if supplied, must use the same website origin."); }
  const [app] = await db.insert(creatorApiAppsTable).values({
    creatorId: creator.id, market, name: input.name.trim(), websiteUrl, webhookUrl,
  }).returning();
  await audit(app.id, userId, "website.created");
  res.status(201).json(CreateCreatorApiAppResponse.parse({ app: website(app), webhookSecret: creatorApiSecret(app.id) }));
}));
router.post("/creator-api/apps/:appId/keys", requireQtoneAuth, wrap(async (req, res) => {
  const { creator, userId } = await context(req);
  throttle(`keys:${userId}`, 20);
  const { appId } = CreateCreatorApiKeyParams.parse(req.params);
  const { environment } = CreateCreatorApiKeyBody.parse(req.body);
  const app = await ownedApp(appId, creator.id);
  if (!app.enabled) throw new ApiFailure(403, "This website has been suspended.");
  // Creating a live key is free. Only live content requests require the paid
  // Content API plan; the Payment API must not inherit a subscription charge.
  const generated = newCreatorApiKey(environment);
  const [key] = await db.insert(creatorApiKeysTable).values({
    appId, environment, keyHash: generated.keyHash, prefix: generated.prefix,
  }).returning();
  await audit(appId, userId, `key.created.${environment}`);
  res.status(201).json(CreateCreatorApiKeyResponse.parse({
    key: { ...key, createdAt: key.createdAt.toISOString(), revokedAt: null, lastUsedAt: null }, secret: generated.secret,
  }));
}));
router.delete("/creator-api/keys/:keyId", requireQtoneAuth, wrap(async (req, res) => {
  const { creator, userId } = await context(req);
  const { keyId } = RevokeCreatorApiKeyParams.parse(req.params);
  const [key] = await db.select().from(creatorApiKeysTable).where(eq(creatorApiKeysTable.id, keyId)).limit(1);
  if (!key) throw new ApiFailure(404, "Key not found.");
  await ownedApp(key.appId, creator.id);
  await db.update(creatorApiKeysTable).set({ revokedAt: new Date() }).where(eq(creatorApiKeysTable.id, keyId));
  await audit(key.appId, userId, "key.revoked");
  res.json({ ok: true });
}));
router.post("/creator-api/payments/:paymentId/simulate", requireQtoneAuth, wrap(async (req, res) => {
  const { creator, userId } = await context(req);
  const { paymentId } = SimulateCreatorApiPaymentParams.parse(req.params);
  const { status } = SimulateCreatorApiPaymentBody.parse(req.body);
  const [payment] = await db.select().from(creatorApiPaymentsTable).where(eq(creatorApiPaymentsTable.id, paymentId)).limit(1);
  if (!payment) throw new ApiFailure(404, "Payment not found.");
  const app = await ownedApp(payment.appId, creator.id);
  if (!app.enabled || payment.environment !== "sandbox") throw new ApiFailure(403, "Only sandbox payments can be simulated.");
  const [resolved] = await db.update(creatorApiPaymentsTable).set({ status, resolvedAt: new Date() })
    .where(and(eq(creatorApiPaymentsTable.id, paymentId), eq(creatorApiPaymentsTable.status, "pending"))).returning();
  let result = resolved;
  if (!result) {
    const [current] = await db.select().from(creatorApiPaymentsTable).where(eq(creatorApiPaymentsTable.id, paymentId)).limit(1);
    if (!current || current.status !== status) throw new ApiFailure(409, "A completed sandbox result cannot be changed.");
    if (current.webhookStatus !== "failed") { res.json({ ok: true }); return; }
    result = current;
  }
  await audit(app.id, userId, resolved ? `sandbox.payment.${status}` : "sandbox.webhook.retried");
  let webhookStatus = "not_configured";
  if (app.webhookUrl) {
    try {
      await deliverCreatorWebhook(app.webhookUrl, app.id, {
        id: `sandbox-${result.id}-${status}`, type: `payment.${status}`, environment: "sandbox",
        data: paymentResponse(result),
      });
      webhookStatus = "delivered";
    } catch { webhookStatus = "failed"; }
  }
  await db.update(creatorApiPaymentsTable).set({ webhookStatus }).where(eq(creatorApiPaymentsTable.id, paymentId));
  res.json({ ok: true });
}));
router.post("/creator-api/billing/checkout", requireQtoneAuth, wrap(async (req, res) => {
  const { creator, market, userId } = await context(req); throttle(`billing:${userId}`, 8);
  res.json(CreateCreatorApiBillingResponse.parse(await createCreatorApiSubscription(creator.id, market)));
}));
router.post("/creator-api/billing/manage", requireQtoneAuth, wrap(async (req, res) => {
  const { creator, market } = await context(req);
  res.json(ManageCreatorApiBillingResponse.parse(await manageCreatorApiSubscription(creator.id, market)));
}));
router.get("/creator-api/admin", requireQtoneAdmin, wrap(async (req, res) => {
  const rows = await db.select({ app: creatorApiAppsTable, name: qtoneCreatorsTable.displayName })
    .from(creatorApiAppsTable).innerJoin(qtoneCreatorsTable, eq(qtoneCreatorsTable.id, creatorApiAppsTable.creatorId))
    .where(eq(creatorApiAppsTable.market, resolvePlatformMarket(req))).orderBy(desc(creatorApiAppsTable.createdAt)).limit(500);
  const ids = rows.map(item => item.app.id);
  const payments = ids.length ? await db.select().from(creatorApiPaymentsTable).where(inArray(creatorApiPaymentsTable.appId, ids))
    .orderBy(desc(creatorApiPaymentsTable.createdAt)).limit(500) : [];
  const events = ids.length ? await db.select().from(creatorApiAuditTable).where(inArray(creatorApiAuditTable.appId, ids))
    .orderBy(desc(creatorApiAuditTable.createdAt)).limit(500) : [];
  res.json(GetCreatorApiAdminResponse.parse({
    apps: rows.map(row => ({ ...website(row.app), creatorName: row.name })), payments: payments.map(paymentResponse),
    audit: events.map(item => ({ id: item.id, appId: item.appId, action: item.action, createdAt: item.createdAt.toISOString() })),
    livePaymentsEnabled: await creatorMobileMoneyAvailable(resolvePlatformMarket(req)), cardPaymentsEnabled: monetixStripeReady(),
  }));
}));
router.patch("/creator-api/admin/apps/:appId", requireQtoneAdmin, wrap(async (req, res) => {
  if (!isQtoneSameOriginRequest(req)) throw new ApiFailure(403, "Open administration from this platform.");
  const { appId } = UpdateCreatorApiAppStatusParams.parse(req.params);
  const { enabled } = UpdateCreatorApiAppStatusBody.parse(req.body);
  const [app] = await db.update(creatorApiAppsTable).set({ enabled }).where(and(
    eq(creatorApiAppsTable.id, appId), eq(creatorApiAppsTable.market, resolvePlatformMarket(req)),
  )).returning();
  if (!app) throw new ApiFailure(404, "Website not found.");
  await audit(app.id, (await getQtoneUserId(req))!, enabled ? "admin.website.enabled" : "admin.website.suspended");
  res.json({ ok: true });
}));

async function apiKey(req: Request) {
  if (req.get("origin") && !isQtoneSameOriginRequest(req)) {
    throw new ApiFailure(403, "Call this API from your website backend, not public browser JavaScript.");
  }
  throttle(`ip:${req.ip}`, 240);
  const secret = req.get("authorization")?.replace(/^Bearer /, "");
  if (!secret || !/^creator_(sandbox|live)_[a-f0-9]{64}$/.test(secret)) throw new ApiFailure(401, "A valid server-side creator API key is required.");
  const [key] = await db.select().from(creatorApiKeysTable).where(and(
    eq(creatorApiKeysTable.keyHash, creatorApiHash(secret)), isNull(creatorApiKeysTable.revokedAt),
  )).limit(1);
  if (!key) throw new ApiFailure(401, "This API key is invalid or revoked.");
  throttle(`key:${key.id}`);
  const [app] = await db.select().from(creatorApiAppsTable).where(eq(creatorApiAppsTable.id, key.appId)).limit(1);
  const [creator] = app ? await db.select().from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, app.creatorId)).limit(1) : [];
  if (!app?.enabled || !creator || creator.status !== "active" || app.market !== resolvePlatformMarket(req)
    || !isCountryInPlatformMarket(resolvePlatformMarket(req), creator.countryCode)) throw new ApiFailure(403, "This website is not eligible for API access on this platform.");
  await db.update(creatorApiKeysTable).set({ lastUsedAt: new Date() }).where(eq(creatorApiKeysTable.id, key.id));
  return { key, app, creator };
}
router.get("/creator-api/v1/content", wrap(async (req, res) => {
  const { key, app, creator } = await apiKey(req);
  if (key.environment === "live" && !(await creatorApiBilling(creator.id)).active) throw new ApiFailure(402, "The monthly Content API subscription is inactive.");
  const { page = 1 } = GetCreatorWebsiteContentQueryParams.parse(req.query);
  const rows = await db.select().from(qtoneContentTable).where(and(
    eq(qtoneContentTable.creatorId, creator.id), eq(qtoneContentTable.status, "published"),
  )).orderBy(desc(qtoneContentTable.createdAt), desc(qtoneContentTable.id)).limit(21).offset((page - 1) * 20);
  const base = creatorApiOrigin(app.market === "qtone" ? "qtone" : "monetix");
  res.json(GetCreatorWebsiteContentResponse.parse({
    page, nextPage: rows.length > 20 ? page + 1 : null,
    data: rows.slice(0, 20).map(item => {
      let embedUrl: string | null = null;
      if (item.embedUrl) {
        try {
          const url = new URL(item.embedUrl);
          if (url.protocol === "https:" && ["www.youtube.com", "www.youtube-nocookie.com", "player.vimeo.com"].includes(url.hostname)) embedUrl = url.href;
        } catch { /* Unsupported embeds remain platform permalinks. */ }
      }
      return {
        id: item.id, title: item.title, description: item.description, contentType: item.contentType,
        permalink: `${base}/content/${item.id}`, embedUrl, thumbnailUrl: item.sourceThumbnailUrl,
        createdAt: item.createdAt.toISOString(),
      };
    }),
  }));
}));
router.post("/creator-api/v1/payments", wrap(async (req, res) => {
  const { key, app } = await apiKey(req);
  const input = CreateCreatorWebsitePaymentBody.parse(req.body);
  let plan: ReturnType<typeof creatorMobileMoneyPlan> | undefined;
  if (key.environment === "live") {
    if (input.method === "card") {
      try { validateCreatorCard(input); } catch (error) { throw new ApiFailure(400, (error as Error).message); }
      if (!monetixStripeReady()) throw new ApiFailure(503, "Card checkout is temporarily unavailable. Retry the same payment reference.");
    } else {
      try { plan = creatorMobileMoneyPlan(input, app.market); }
      catch (error) { throw new ApiFailure(400, (error as Error).message); }
      if (!await creatorMobileMoneyAvailable(app.market)) throw new ApiFailure(503, "BeSoft mobile-money collection is temporarily unavailable. No new debit was submitted.");
    }
  }
  const idempotencyKey = req.get("Idempotency-Key");
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 120) throw new ApiFailure(400, "Supply an Idempotency-Key of 8–120 characters.");
  const requestHash = creatorApiHash(JSON.stringify(input));
  const attempt = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`creator-api-payment:${app.id}:${idempotencyKey}`}))`);
    const [existing] = await tx.select().from(creatorApiPaymentsTable).where(and(
      eq(creatorApiPaymentsTable.appId, app.id), eq(creatorApiPaymentsTable.environment, key.environment),
      eq(creatorApiPaymentsTable.idempotencyKey, idempotencyKey),
    )).limit(1);
    if (existing) {
      if (existing.requestHash !== requestHash) throw new ApiFailure(409, "This Idempotency-Key was already used with different payment details.");
      return { payment: existing, created: false };
    }
    const [created] = await tx.insert(creatorApiPaymentsTable).values({
      id: randomUUID(), appId: app.id, environment: key.environment,
      amountMinor: input.amountMinor, currency: input.currency, method: input.method, reference: input.reference,
      countryCode: input.countryCode ?? null, idempotencyKey, requestHash,
      ...(key.environment === "live" ? { provider: input.method === "card" ? "stripe" : "besoft", providerAttemptedAt: new Date() } : {}),
    }).returning();
    return { payment: created, created: true };
  });
  let payment = attempt.created && plan ? await submitCreatorCollection(attempt.payment, plan) : attempt.payment;
  let checkoutUrl: string | null = null;
  if (payment.provider === "stripe") {
    const checkout = await creatorCardCheckout(payment, app);
    payment = await refreshCreatorCard(checkout.payment, app);
    checkoutUrl = payment.status === "pending" ? checkout.checkoutUrl : null;
  }
  res.status(201).json(CreateCreatorWebsitePaymentResponse.parse({ ...paymentResponse(payment), checkoutUrl }));
}));
router.get("/creator-api/v1/payments/:paymentId", wrap(async (req, res) => {
  const { key, app } = await apiKey(req);
  const { paymentId } = GetCreatorWebsitePaymentParams.parse(req.params);
  const [payment] = await db.select().from(creatorApiPaymentsTable).where(and(
    eq(creatorApiPaymentsTable.id, paymentId), eq(creatorApiPaymentsTable.appId, app.id),
    eq(creatorApiPaymentsTable.environment, key.environment),
  )).limit(1);
  if (!payment) throw new ApiFailure(404, "Payment not found for this website.");
  res.json(GetCreatorWebsitePaymentResponse.parse(paymentResponse(payment.provider === "stripe"
    ? await refreshCreatorCard(payment, app) : await refreshCreatorCollection(payment, app))));
}));
router.post("/creator-api/payments/:paymentId/refresh", requireQtoneAuth, wrap(async (req, res) => {
  const { creator } = await context(req);
  const { paymentId } = RefreshCreatorApiPaymentParams.parse(req.params);
  const [payment] = await db.select().from(creatorApiPaymentsTable).where(eq(creatorApiPaymentsTable.id, paymentId)).limit(1);
  if (!payment) throw new ApiFailure(404, "Payment not found.");
  const app = await ownedApp(payment.appId, creator.id);
  if (!app.enabled) throw new ApiFailure(403, "Website is disabled.");
  res.json(RefreshCreatorApiPaymentResponse.parse(paymentResponse(payment.provider === "stripe"
    ? await refreshCreatorCard(payment, app) : await refreshCreatorCollection(payment, app))));
}));
export default router;
