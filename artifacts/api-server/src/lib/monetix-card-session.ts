import type Stripe from "stripe";
import type { MonetixCardPass } from "@workspace/db";
import { getUncachableStripeClient } from "../stripeClient";
import { MONETIX_CARD_AMOUNT_MINOR, MONETIX_CARD_CURRENCY, MONETIX_CARD_PRODUCT, monetixStripeCheckoutParams, recoverCardCheckoutCreation } from "./monetix-card-policy";
export { monetixStripeCheckoutParams } from "./monetix-card-policy";

export async function monetixAccessPrice(stripe: Stripe, order?: Pick<MonetixCardPass, "currency" | "amountMinor">) {
  const currency = (order?.currency ?? MONETIX_CARD_CURRENCY).toLowerCase();
  const amount = order?.amountMinor ?? MONETIX_CARD_AMOUNT_MINOR;
  const legacy = currency === "eur" && amount === 100;
  const legacyDollar = currency === "usd" && amount === 50;
  if (!legacy && !legacyDollar && (currency !== MONETIX_CARD_CURRENCY || amount !== MONETIX_CARD_AMOUNT_MINOR)) {
    throw new Error("Unsupported Monetix access price.");
  }
  const lookupKey = legacy ? "monetix_30_day_access_eur_1" : legacyDollar ? "monetix_30_day_access_usd_050" : "monetix_30_day_access_eur_050";
  const existing = (await stripe.prices.list({
    lookup_keys: [lookupKey], active: true, limit: 1, expand: ["data.product"],
  })).data[0];
  if (existing) {
    const product = existing.product;
    if (existing.currency !== currency || existing.unit_amount !== amount ||
      existing.recurring || typeof product === "string" || product.deleted ||
      product.metadata.product !== MONETIX_CARD_PRODUCT) {
      throw new Error("The Monetix access price does not match the configured offer.");
    }
    return existing.id;
  }
  const product = await stripe.products.create({
    name: "Monetix · 30-day access", description: "One-time payment. No automatic renewal.",
    metadata: { product: MONETIX_CARD_PRODUCT },
  }, { idempotencyKey: "monetix-30d-access-product" });
  return (await stripe.prices.create({
    product: product.id, currency, unit_amount: amount, lookup_key: lookupKey,
  }, { idempotencyKey: legacy ? "monetix-30d-access-price-eur-1" : legacyDollar ? "monetix-30d-access-price-usd-050" : "monetix-30d-access-price-eur-050" })).id;
}

export async function recoverMonetixStripeSession(order: MonetixCardPass) {
  const stripe = await getUncachableStripeClient();
  if (order.checkoutSessionId) {
    if (order.checkoutSessionId.startsWith("paypal:")) throw new Error("This is a PayPal checkout.");
    return stripe.checkout.sessions.retrieve(order.checkoutSessionId);
  }
  // Stripe may discard old idempotency keys. Never turn an old ambiguous
  // request into a second checkout after that retention window.
  if (Date.now() - order.createdAt.getTime() > 23 * 60 * 60_000) {
    throw new Error("This payment attempt needs reconciliation before another checkout.");
  }
  return recoverCardCheckoutCreation(
    (params, options) => stripe.checkout.sessions.create(params, options),
    monetixStripeCheckoutParams(order, await monetixAccessPrice(stripe, order)),
    `monetix-card-pass:${order.id}`,
  );
}
