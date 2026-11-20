import type Stripe from "stripe";
import { and, eq, sql } from "drizzle-orm";
import { db, creatorApiPaymentsTable, creatorApiAppsTable, type CreatorApiPayment, type CreatorApiApp } from "@workspace/db";
import { getUncachableStripeClient } from "../stripeClient";
import { notifyCreatorPayment } from "./creator-api-mobile-money";

const PRODUCT = "creator_website_collection";

export function validateCreatorCard(input: { amountMinor: number; currency: string }) {
  // Explicit presentment currencies with known Stripe minimums; never silently convert.
  const minimum: Record<string, number> = { EUR: 100, USD: 100, RWF: 1000, TZS: 300000 };
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < (minimum[input.currency] ?? Infinity)
    || input.amountMinor > 100000000) {
    throw new Error("Card minimum: €1, US$1, 1,000 RWF or 3,000 TZS. Use integer currency minor units.");
  }
}

export function creatorCardReturn(app: CreatorApiApp, paymentId: string, cancelled = false) {
  const url = new URL(app.websiteUrl);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("A registered HTTPS creator website is required.");
  url.searchParams.set("qtone_payment", paymentId);
  url.searchParams.set("checkout", cancelled ? "cancelled" : "returned");
  return url.toString();
}

async function priceFor(stripe: Stripe, payment: CreatorApiPayment, app: CreatorApiApp) {
  const lookup = `creator_site_${app.market}_${payment.currency.toLowerCase()}_${payment.amountMinor}`;
  const existing = (await stripe.prices.list({ lookup_keys: [lookup], active: true, limit: 1, expand: ["data.product"] })).data[0];
  if (existing) {
    const p = existing.product;
    if (existing.currency !== payment.currency.toLowerCase() || existing.unit_amount !== payment.amountMinor ||
      existing.recurring || typeof p === "string" || p.deleted || p.metadata.product !== PRODUCT) {
      throw new Error("The configured card price does not match this payment.");
    }
    return existing.id;
  }
  const product = await stripe.products.create({
    name: `${app.market === "qtone" ? "QTONE" : "Monetix"} creator content`,
    metadata: { product: PRODUCT, market: app.market },
  }, { idempotencyKey: `creator-site-product:${app.market}` });
  return (await stripe.prices.create({
    product: product.id, currency: payment.currency.toLowerCase(), unit_amount: payment.amountMinor, lookup_key: lookup,
  }, { idempotencyKey: `creator-site-price:${lookup}` })).id;
}

export async function creatorCardCheckout(payment: CreatorApiPayment, app: CreatorApiApp, providedStripe?: Stripe) {
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`creator-card:${payment.id}`}))`);
    const [current] = await tx.select().from(creatorApiPaymentsTable).where(eq(creatorApiPaymentsTable.id, payment.id));
    if (!current || current.provider !== "stripe" || current.environment !== "live" || current.status !== "pending") {
      return { payment: current ?? payment, checkoutUrl: null };
    }
    const stripe = providedStripe ?? await getUncachableStripeClient();
    // Preserve the original attempt across network failures. Never recreate an
    // ambiguous session after Stripe's idempotency retention window.
    if (!current.providerTransactionId && Date.now() - current.createdAt.getTime() > 23 * 3600_000) {
      throw new Error("This old payment needs reconciliation before another checkout.");
    }
    const metadata = { product: PRODUCT, payment_id: current.id, app_id: app.id, market: app.market };
    const session = current.providerTransactionId
      ? await stripe.checkout.sessions.retrieve(current.providerTransactionId)
      : await stripe.checkout.sessions.create({
        mode: "payment", allowed_payment_method_types: ["card"], managed_payments: { enabled: false },
        adaptive_pricing: { enabled: false }, client_reference_id: current.id,
        metadata, payment_intent_data: { metadata },
        line_items: [{ price: await priceFor(stripe, current, app), quantity: 1 }],
        success_url: creatorCardReturn(app, current.id), cancel_url: creatorCardReturn(app, current.id, true),
        custom_text: { submit: { message: `Payment to ${app.market === "qtone" ? "QTONE" : "Monetix"} for creator content. Seller: ${app.name}.` } },
      }, { idempotencyKey: `creator-card:${current.id}` });
    const [saved] = await tx.update(creatorApiPaymentsTable).set({
      providerTransactionId: session.id, providerStatus: session.status,
    }).where(eq(creatorApiPaymentsTable.id, current.id)).returning();
    return { payment: saved, checkoutUrl: session.status === "open" ? session.url : null };
  });
}

export function creatorCardResult(session: Stripe.Checkout.Session, payment: CreatorApiPayment, app: CreatorApiApp) {
  if (!session.livemode || session.mode !== "payment" || session.id !== payment.providerTransactionId ||
    session.client_reference_id !== payment.id || session.metadata?.product !== PRODUCT ||
    session.metadata.payment_id !== payment.id || session.metadata.app_id !== app.id || session.metadata.market !== app.market ||
    session.amount_total !== payment.amountMinor || session.currency !== payment.currency.toLowerCase()) return null;
  const intent = session.payment_intent;
  if (session.status === "complete" && session.payment_status === "paid" && intent && typeof intent !== "string" &&
    intent.status === "succeeded" && intent.amount_received === payment.amountMinor && intent.currency === session.currency) {
    const charge = intent.latest_charge;
    if (charge && typeof charge !== "string" && charge.amount_refunded > 0) return "refunded" as const;
    return "succeeded" as const;
  }
  return session.status === "expired" ? "failed" as const : null;
}

export async function refreshCreatorCard(payment: CreatorApiPayment, app: CreatorApiApp, providedStripe?: Stripe) {
  if (payment.environment !== "live" || payment.provider !== "stripe" || !payment.providerTransactionId) return payment;
  const stripe = providedStripe ?? await getUncachableStripeClient();
  const session = await stripe.checkout.sessions.retrieve(payment.providerTransactionId, { expand: ["payment_intent.latest_charge"] });
  const status = creatorCardResult(session, payment, app);
  let current = payment;
  if (status && (payment.status === "pending" || (status === "refunded" && payment.status === "succeeded"))) {
    const [updated] = await db.update(creatorApiPaymentsTable).set({
      status, providerStatus: status, resolvedAt: new Date(), webhookStatus: "not_sent", providerCheckedAt: new Date(),
    }).where(and(eq(creatorApiPaymentsTable.id, payment.id), eq(creatorApiPaymentsTable.status, payment.status))).returning();
    if (updated) current = updated;
    else [current] = await db.select().from(creatorApiPaymentsTable).where(eq(creatorApiPaymentsTable.id, payment.id));
  }
  return notifyCreatorPayment(current, app);
}

export async function creatorCardWebhook(object: { id: string; metadata?: Record<string, string> | null }) {
  if (object.metadata?.product !== PRODUCT || !object.metadata.payment_id) return;
  const [payment] = await db.select().from(creatorApiPaymentsTable).where(eq(creatorApiPaymentsTable.id, object.metadata.payment_id));
  if (!payment || payment.provider !== "stripe" || payment.environment !== "live") return;
  // A webhook can recover a session created just before the application lost its response.
  if (object.id.startsWith("cs_") && !payment.providerTransactionId) {
    await db.update(creatorApiPaymentsTable).set({ providerTransactionId: object.id }).where(and(
      eq(creatorApiPaymentsTable.id, payment.id), eq(creatorApiPaymentsTable.provider, "stripe"),
      sql`${creatorApiPaymentsTable.providerTransactionId} IS NULL`,
    ));
    payment.providerTransactionId = object.id;
  }
  const [app] = await db.select().from(creatorApiAppsTable).where(eq(creatorApiAppsTable.id, payment.appId));
  if (!app) return;
  const result = await refreshCreatorCard(payment, app);
  if (["failed", "sending"].includes(result.webhookStatus)) throw new Error("Creator website notification needs redelivery.");
}
