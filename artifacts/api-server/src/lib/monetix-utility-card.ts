import type Stripe from "stripe";
import { and, eq } from "drizzle-orm";
import { db, qtoneUtilityOrdersTable } from "@workspace/db";
import { getUncachableStripeClient } from "../stripeClient";

type UtilityOrder = typeof qtoneUtilityOrdersTable.$inferSelect;

export const MONETIX_UTILITY_CARD_PRODUCT = "monetix_utility_checkout";
export const MONETIX_UTILITY_CARD_MIN_RWF = 1_000;

function monetixOrigin() {
  const origin = new URL(process.env.MONETIX_PUBLIC_ORIGIN || "https://monetix.it");
  if (origin.protocol !== "https:" || origin.hostname !== "monetix.it" || origin.username || origin.password) {
    throw new Error("Monetix card checkout origin is invalid.");
  }
  return origin.origin;
}

async function productFor(stripe: Stripe) {
  const found = await stripe.products.list({ active: true, limit: 100 });
  const product = found.data.find(item => item.metadata.product === MONETIX_UTILITY_CARD_PRODUCT);
  if (product) return product.id;
  return (await stripe.products.create({
    name: "Monetix utility payment",
    description: "One-time Rwanda utility service payment.",
    metadata: { product: MONETIX_UTILITY_CARD_PRODUCT, market: "monetix" },
  }, { idempotencyKey: "monetix-utility-card-product-v1" })).id;
}

async function priceFor(stripe: Stripe, amount: number) {
  if (!Number.isSafeInteger(amount) || amount < MONETIX_UTILITY_CARD_MIN_RWF) {
    throw new Error(`Bank-card utility payments start at ${MONETIX_UTILITY_CARD_MIN_RWF.toLocaleString()} RWF.`);
  }
  const lookupKey = `monetix_utility_rwf_${amount}`;
  const existing = (await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1, expand: ["data.product"] })).data[0];
  if (existing) {
    const product = existing.product;
    if (existing.currency !== "rwf" || existing.unit_amount !== amount || existing.recurring ||
        typeof product === "string" || product.deleted || product.metadata.product !== MONETIX_UTILITY_CARD_PRODUCT) {
      throw new Error("The saved bank-card price does not match this utility order.");
    }
    return existing.id;
  }
  const productId = await productFor(stripe);
  return (await stripe.prices.create({
    product: productId,
    currency: "rwf",
    unit_amount: amount,
    lookup_key: lookupKey,
  }, { idempotencyKey: `monetix-utility-card-price:${amount}` })).id;
}

export async function createMonetixUtilityCardCheckout(order: UtilityOrder, providedStripe?: Stripe) {
  if (order.market !== "monetix" || order.collectionProvider !== "stripe" || order.status !== "payment_pending" ||
      order.paymentStatus !== "pending" || !order.customerChargeAmount) {
    throw new Error("This Monetix utility order is not ready for bank-card checkout.");
  }
  if (order.customerChargeAmount < MONETIX_UTILITY_CARD_MIN_RWF) {
    throw new Error(`Bank-card utility payments start at ${MONETIX_UTILITY_CARD_MIN_RWF.toLocaleString()} RWF.`);
  }
  if (order.providerPaymentTransactionId) {
    const session = await (providedStripe ?? await getUncachableStripeClient())
      .checkout.sessions.retrieve(order.providerPaymentTransactionId);
    return { order, session, checkoutUrl: session.status === "open" ? session.url : null };
  }
  if (order.paymentStartedAt && Date.now() - order.paymentStartedAt.getTime() > 23 * 60 * 60_000) {
    throw new Error("This old bank-card attempt needs reconciliation before another checkout.");
  }
  const stripe = providedStripe ?? await getUncachableStripeClient();
  const metadata = {
    product: MONETIX_UTILITY_CARD_PRODUCT,
    utility_order_id: order.id,
    market: "monetix",
  };
  const origin = monetixOrigin();
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    payment_method_types: ["card"],
    client_reference_id: order.id,
    metadata,
    payment_intent_data: { metadata },
    line_items: [{ price: await priceFor(stripe, order.customerChargeAmount), quantity: 1 }],
    success_url: `${origin}/utilities?orderId=${encodeURIComponent(order.id)}&checkout=success`,
    cancel_url: `${origin}/utilities?orderId=${encodeURIComponent(order.id)}&checkout=cancelled`,
  } as Stripe.Checkout.SessionCreateParams & { payment_method_types: ["card"] }, {
    idempotencyKey: `monetix-utility-card:${order.id}`,
  });
  if (session.mode !== "payment" || session.client_reference_id !== order.id ||
      session.status !== "open" || !session.url || new URL(session.url).hostname !== "checkout.stripe.com") {
    throw new Error("Stripe did not return a valid hosted bank-card checkout.");
  }
  const [saved] = await db.update(qtoneUtilityOrdersTable).set({
    providerPaymentTransactionId: session.id,
    collectionProviderStatus: "stripe_checkout_open",
    updatedAt: new Date(),
  }).where(and(
    eq(qtoneUtilityOrdersTable.id, order.id),
    eq(qtoneUtilityOrdersTable.market, "monetix"),
    eq(qtoneUtilityOrdersTable.collectionProvider, "stripe"),
    eq(qtoneUtilityOrdersTable.status, "payment_pending"),
  )).returning();
  if (!saved) throw new Error("The bank-card checkout order changed before the session could be saved.");
  return { order: saved, session, checkoutUrl: session.url };
}

export async function refreshMonetixUtilityCardOrder(order: UtilityOrder) {
  if (order.market !== "monetix" || order.collectionProvider !== "stripe" || order.status !== "payment_pending") return order;
  try {
    if (!order.providerPaymentTransactionId) {
      const created = await createMonetixUtilityCardCheckout(order);
      await reconcileMonetixUtilityCardSession(created.session);
    } else {
      const stripe = await getUncachableStripeClient();
      const session = await stripe.checkout.sessions.retrieve(order.providerPaymentTransactionId);
      await reconcileMonetixUtilityCardSession(session);
    }
  } catch {
    return order;
  }
  const [current] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, order.id));
  return current ?? order;
}

export async function reconcileMonetixUtilityCardSession(session: Stripe.Checkout.Session) {
  const orderId = session.metadata?.utility_order_id;
  if (session.metadata?.product !== MONETIX_UTILITY_CARD_PRODUCT || session.metadata.market !== "monetix" ||
      !orderId || session.client_reference_id !== orderId) return false;
  const [order] = await db.select().from(qtoneUtilityOrdersTable).where(and(
    eq(qtoneUtilityOrdersTable.id, orderId),
    eq(qtoneUtilityOrdersTable.market, "monetix"),
    eq(qtoneUtilityOrdersTable.collectionProvider, "stripe"),
  )).limit(1);
  if (!order) return false;
  if (order.providerPaymentTransactionId && order.providerPaymentTransactionId !== session.id) return false;
  const amount = order.customerChargeAmount ?? order.amount;
  const validIdentity = session.mode === "payment" && session.currency === "rwf" &&
    session.amount_total === amount && amount !== null && amount !== undefined;
  if (!validIdentity) {
    await db.update(qtoneUtilityOrdersTable).set({
      paymentStatus: "review",
      collectionProviderStatus: "stripe_amount_or_currency_mismatch",
      updatedAt: new Date(),
    }).where(eq(qtoneUtilityOrdersTable.id, order.id));
    return true;
  }
  if (session.status === "expired") {
    if (order.status === "payment_pending" && order.paymentStatus === "pending") {
      await db.update(qtoneUtilityOrdersTable).set({
        status: "payment_failed", paymentStatus: "failed",
        collectionProviderStatus: "stripe_checkout_expired",
        updatedAt: new Date(),
      }).where(eq(qtoneUtilityOrdersTable.id, order.id));
    }
    return true;
  }
  if (session.status === "complete" && session.payment_status === "unpaid") {
    if (order.status === "payment_pending" && order.paymentStatus === "pending") {
      await db.update(qtoneUtilityOrdersTable).set({
        status: "payment_failed", paymentStatus: "failed",
        collectionProviderStatus: "stripe_payment_failed",
        updatedAt: new Date(),
      }).where(eq(qtoneUtilityOrdersTable.id, order.id));
    }
    return true;
  }
  if (session.status !== "complete" || session.payment_status !== "paid" || !session.livemode) return true;
  const stripe = await getUncachableStripeClient();
  const intentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!intentId) return true;
  const intent = await stripe.paymentIntents.retrieve(intentId, { expand: ["latest_charge.balance_transaction"] });
  const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  if (intent.status !== "succeeded" || intent.currency !== "rwf" || intent.amount_received !== amount ||
      (charge && charge.amount_refunded > 0)) {
    await db.update(qtoneUtilityOrdersTable).set({
      paymentStatus: "review",
      collectionProviderStatus: charge?.amount_refunded ? "stripe_refund_review" : "stripe_payment_not_confirmed",
      updatedAt: new Date(),
    }).where(eq(qtoneUtilityOrdersTable.id, order.id));
    return true;
  }
  const balance = charge && typeof charge.balance_transaction === "object" ? charge.balance_transaction : null;
  const now = new Date();
  await db.update(qtoneUtilityOrdersTable).set({
    status: order.status === "payment_pending" ? "fulfilling" : order.status,
    paymentStatus: "succeeded",
    collectionConfirmed: true,
    collectedAmount: amount,
    providerPaymentTransactionId: session.id,
    providerFeeAmount: balance?.currency === "rwf" ? balance.fee : null,
    providerNetAmount: balance?.currency === "rwf" ? balance.net : null,
    paymentConfirmedAt: order.paymentConfirmedAt ?? now,
    collectionProviderStatus: "stripe_card_paid",
    updatedAt: now,
  }).where(and(
    eq(qtoneUtilityOrdersTable.id, order.id),
    eq(qtoneUtilityOrdersTable.market, "monetix"),
    eq(qtoneUtilityOrdersTable.collectionProvider, "stripe"),
    eq(qtoneUtilityOrdersTable.status, "payment_pending"),
  ));
  return true;
}

export async function reconcileMonetixUtilityCardRefund(paymentIntentId: string) {
  const stripe = await getUncachableStripeClient();
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
  if (typeof intent.latest_charge === "string" || !intent.latest_charge || intent.latest_charge.amount_refunded <= 0) return false;
  const orderId = intent.metadata?.utility_order_id;
  if (!orderId || intent.metadata?.product !== MONETIX_UTILITY_CARD_PRODUCT || intent.metadata.market !== "monetix") return false;
  await db.update(qtoneUtilityOrdersTable).set({
    paymentStatus: "review",
    collectionProviderStatus: "stripe_refund_review",
    updatedAt: new Date(),
  }).where(and(
    eq(qtoneUtilityOrdersTable.id, orderId),
    eq(qtoneUtilityOrdersTable.market, "monetix"),
    eq(qtoneUtilityOrdersTable.collectionProvider, "stripe"),
  ));
  return true;
}
