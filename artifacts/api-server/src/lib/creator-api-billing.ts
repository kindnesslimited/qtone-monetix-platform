import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, creatorApiAccountsTable, qtoneCreatorsTable } from "@workspace/db";
import { getUncachableStripeClient } from "../stripeClient";
import { monetixStripeReady } from "./monetix-stripe-setup";
import type { PlatformMarket } from "./platform-market";
import { creatorContentSubscriptionAccess } from "./creator-api-billing-policy";
import { recordQtoneSubscriptionInvoice } from "./qtone-subscription-fund";
import { logger } from "./logger";
import { activeCompanyPolicy } from "./company-policy-service";
import { commercePaypalReady, creatorPaypalRecord, refreshPaypalCommerce } from "./paypal-commerce";

const productTag = "creator_content_api_monthly";
const lookupKey = "creator_content_api_usd_50_month";
export const creatorApiOrigin = (market: PlatformMarket) => market === "qtone" ? "https://qtone.info" : "https://monetix.it";
const reference = (value: string | { id: string } | null) => typeof value === "string" ? value : value?.id ?? null;

async function account(creatorId: string) {
  await db.insert(creatorApiAccountsTable).values({ creatorId }).onConflictDoNothing();
  return (await db.select().from(creatorApiAccountsTable).where(eq(creatorApiAccountsTable.creatorId, creatorId)))[0];
}
export async function creatorApiBilling(creatorId: string) {
  let paypal = await creatorPaypalRecord(creatorId);
  if (paypal?.providerId && Date.now() - paypal.updatedAt.getTime() > 60_000) {
    // Never silently issue a second subscription after a timeout.
    try { paypal = await refreshPaypalCommerce(paypal.id, false); }
    catch { logger.warn({ paymentId: paypal.id }, "PayPal subscription verification pending."); }
  }
  const [creator] = await db.select({ countryCode: qtoneCreatorsTable.countryCode }).from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, creatorId));
  const market = creator?.countryCode === "RW" ? "qtone" : "monetix";
  const base = { active: false, available: monetixStripeReady(), amountMinor: 5000 as const, currency: "USD" as const, interval: "month" as const,
    expiresAt: null as string | null, paypalAvailable: commercePaypalReady(market),
    paypalPaymentId: paypal?.id ?? null, provider: null as "paypal" | "stripe" | null };
  if (paypal && ["active", "cancelled"].includes(paypal.status) && paypal.accessExpiresAt && paypal.accessExpiresAt > new Date()) {
    return { ...base, active: true, provider: "paypal" as const, expiresAt: paypal.accessExpiresAt.toISOString() };
  }
  if (paypal && ["pending", "active", "suspended"].includes(paypal.status)) base.provider = "paypal";
  let row = await account(creatorId);
  if (!base.available) return base;
  const stripe = await getUncachableStripeClient();
  if (row.checkoutSessionId && !row.stripeSubscriptionId) {
    const checkout = await stripe.checkout.sessions.retrieve(row.checkoutSessionId);
    if (checkout.livemode && checkout.status === "complete" && checkout.payment_status === "paid"
      && checkout.mode === "subscription" && checkout.client_reference_id === creatorId
      && checkout.metadata?.product === productTag && checkout.currency === "usd" && checkout.amount_total === 5000) {
      [row] = await db.update(creatorApiAccountsTable).set({
        stripeSubscriptionId: reference(checkout.subscription), stripeCustomerId: reference(checkout.customer),
      }).where(eq(creatorApiAccountsTable.creatorId, creatorId)).returning();
    }
  }
  if (!row.stripeSubscriptionId) return base;
  const subscription = await stripe.subscriptions.retrieve(row.stripeSubscriptionId);
  const latestInvoice = reference(subscription.latest_invoice);
  if (subscription.metadata.market === "qtone" && latestInvoice) {
    try { await recordQtoneSubscriptionInvoice(stripe, latestInvoice); }
    catch { logger.warn("QTONE subscription contribution awaits Stripe net-revenue reconciliation; paid access remains unchanged."); }
  }
  return { ...base, ...creatorContentSubscriptionAccess(subscription, creatorId, row.stripeCustomerId), provider: "stripe" as const };
}

async function price() {
  const stripe = await getUncachableStripeClient();
  const listed = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1, expand: ["data.product"] });
  const existing = listed.data[0];
  if (existing) {
    const product = existing.product;
    if (existing.unit_amount !== 5000 || existing.currency !== "usd" || existing.recurring?.interval !== "month"
      || existing.recurring.interval_count !== 1 || typeof product === "string" || product.deleted
      || product.metadata.product !== productTag) throw new Error("Content API billing price does not match the configured plan.");
    return existing.id;
  }
  const product = await stripe.products.create({
    name: "Creator Content API", description: "Live content API for your registered websites. Payment API has no separate fee.",
    metadata: { product: productTag },
  }, { idempotencyKey: "creator-content-api-product" });
  const created = await stripe.prices.create({
    product: product.id, currency: "usd", unit_amount: 5000, recurring: { interval: "month" }, lookup_key: lookupKey,
  }, { idempotencyKey: "creator-content-api-price-50usd" });
  return created.id;
}

export async function createCreatorApiSubscription(creatorId: string, market: PlatformMarket) {
  if (!monetixStripeReady()) throw new Error("Subscription checkout is unavailable.");
  if ((await creatorApiBilling(creatorId)).active) return { url: null };
  const stripe = await getUncachableStripeClient();
  const fundShareBps = market === "qtone"
    ? (await activeCompanyPolicy())?.config.subscriptionCreatorShareBps ?? 4000 : 0;
  const priceId = await price();
  const row = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`creator-api-billing:${creatorId}`}))`);
    const paypal = await creatorPaypalRecord(creatorId);
    if (paypal && (["pending", "active", "suspended"].includes(paypal.status) ||
      paypal.accessExpiresAt && paypal.accessExpiresAt > new Date())) {
      throw new Error("Manage or reconcile the existing PayPal subscription before selecting Stripe.");
    }
    let current = (await tx.select().from(creatorApiAccountsTable).where(eq(creatorApiAccountsTable.creatorId, creatorId)))[0];
    if (current.stripeSubscriptionId) {
      const prior = await stripe.subscriptions.retrieve(current.stripeSubscriptionId);
      if (!["canceled", "incomplete_expired"].includes(prior.status)) {
        throw new Error("Manage your existing subscription instead of starting another one.");
      }
      [current] = await tx.update(creatorApiAccountsTable).set({
        stripeSubscriptionId: null, checkoutSessionId: null, billingAttemptId: null,
      }).where(eq(creatorApiAccountsTable.creatorId, creatorId)).returning();
    }
    if (current.checkoutSessionId) {
      const old = await stripe.checkout.sessions.retrieve(current.checkoutSessionId);
      if (old.status !== "expired") return current;
      [current] = await tx.update(creatorApiAccountsTable).set({
        checkoutSessionId: null, billingAttemptId: null,
      }).where(eq(creatorApiAccountsTable.creatorId, creatorId)).returning();
    }
    if (!current.billingAttemptId) {
      [current] = await tx.update(creatorApiAccountsTable).set({ billingAttemptId: `${Date.now()}-${randomUUID()}` })
        .where(eq(creatorApiAccountsTable.creatorId, creatorId)).returning();
    }
    return current;
  });
  if (row.checkoutSessionId) {
    const previous = await stripe.checkout.sessions.retrieve(row.checkoutSessionId);
    return { url: previous.status === "open" ? previous.url : null };
  }
  const attemptStarted = Number(row.billingAttemptId?.split("-")[0]);
  if (!Number.isFinite(attemptStarted) || Date.now() - attemptStarted > 23 * 60 * 60_000) {
    throw new Error("This subscription attempt needs reconciliation before another checkout can be created.");
  }
  const checkout = await stripe.checkout.sessions.create({
    mode: "subscription", line_items: [{ price: priceId, quantity: 1 }],
    managed_payments: { enabled: false }, adaptive_pricing: { enabled: false },
    client_reference_id: creatorId, ...(row.stripeCustomerId ? { customer: row.stripeCustomerId } : {}),
    metadata: { product: productTag, creator_id: creatorId, market, creator_fund_share_bps: String(fundShareBps) },
    subscription_data: { metadata: { product: productTag, creator_id: creatorId, market, creator_fund_share_bps: String(fundShareBps) } },
    success_url: `${creatorApiOrigin(market)}/payment-api?billing=success`,
    cancel_url: `${creatorApiOrigin(market)}/payment-api?billing=cancelled`,
  }, { idempotencyKey: `creator-api-${row.billingAttemptId}` });
  await db.update(creatorApiAccountsTable).set({ checkoutSessionId: checkout.id })
    .where(eq(creatorApiAccountsTable.creatorId, creatorId));
  return { url: checkout.url };
}

export async function manageCreatorApiSubscription(creatorId: string, market: PlatformMarket) {
  await creatorApiBilling(creatorId); // Reconcile a completed return first.
  const row = await account(creatorId);
  if (!row.stripeCustomerId) throw new Error("No subscription exists for this creator.");
  const stripe = await getUncachableStripeClient();
  const headline = "Manage your creator Content API subscription";
  const configurations = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  let config = configurations.data.find(item => item.business_profile?.headline === headline);
  if (!config) config = await stripe.billingPortal.configurations.create({
    business_profile: { headline },
    features: {
      subscription_cancel: { enabled: true, mode: "at_period_end" },
      payment_method_update: { enabled: true }, invoice_history: { enabled: true },
    },
  }, { idempotencyKey: "creator-content-api-billing-portal" });
  const session = await stripe.billingPortal.sessions.create({
    customer: row.stripeCustomerId, configuration: config.id, return_url: `${creatorApiOrigin(market)}/payment-api`,
  });
  return { url: session.url };
}
