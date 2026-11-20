import type Stripe from "stripe";
import type { MonetixCardPass } from "@workspace/db";

export const MONETIX_CARD_AMOUNT_MINOR = 50;
export const MONETIX_CARD_CURRENCY = "eur" as const;
export const MONETIX_CARD_ACCESS_MS = 30 * 86_400_000;
export const MONETIX_CARD_PRODUCT = "monetix_30_day_access";
// Keep the checkout request on the explicit card-only API contract. Newer SDKs
// expose a dynamic-method filter instead of the legacy writable card list.
export const MONETIX_CHECKOUT_API_VERSION = "2025-09-30.clover";
type CardOnlyCheckoutParams = Stripe.Checkout.SessionCreateParams & { payment_method_types: ["card"] };

export function rejectedLegacyDollarPass(
  order: Pick<MonetixCardPass, "currency" | "amountMinor" | "status" | "checkoutSessionId">,
  error: unknown,
) {
  const failure = error as { type?: string; code?: string; statusCode?: number } | null;
  return order.currency.toLowerCase() === "usd" && order.amountMinor === 50 &&
    order.status === "pending" && !order.checkoutSessionId &&
    failure?.type === "StripeInvalidRequestError" && failure.code === "amount_too_small" && failure.statusCode === 400;
}

export function monetixStripeCheckoutParams(order: MonetixCardPass, priceId: string): CardOnlyCheckoutParams {
  const origin = new URL(process.env.MONETIX_PUBLIC_ORIGIN!).origin;
  const metadata = { product: MONETIX_CARD_PRODUCT, pass_id: order.id, market: "monetix" };
  return {
    mode: "payment", payment_method_types: ["card"],
    managed_payments: { enabled: false }, adaptive_pricing: { enabled: false },
    client_reference_id: order.userId, metadata, payment_intent_data: { metadata },
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${origin}/access?checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/access?cancelled=1`,
  };
}

type CheckoutCreator = (params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) => Promise<Stripe.Checkout.Session>;

export async function recoverCardCheckoutCreation(create: CheckoutCreator, params: CardOnlyCheckoutParams, key: string) {
  const options = { idempotencyKey: key, apiVersion: MONETIX_CHECKOUT_API_VERSION };
  try {
    return await create(params, options);
  } catch (error) {
    if ((error as { type?: string }).type !== "StripeIdempotencyError") throw error;
  }
  // Never rotate an ambiguous payment key. Replay its ORIGINAL payload first.
  // A recovered session wins; only a definitive cached rejection permits the
  // corrected, separately idempotent request on this same local order.
  const { payment_method_types: _cards, ...original } = params;
  try {
    return await create({ ...original, allowed_payment_method_types: ["card"] }, { idempotencyKey: key });
  } catch (error) {
    const rejection = error as { type?: string; statusCode?: number; param?: string };
    if (rejection.type !== "StripeInvalidRequestError" || rejection.statusCode !== 400 ||
      rejection.param !== "allowed_payment_method_types") throw error;
  }
  return create(params, { ...options, idempotencyKey: `${key}:card-only` });
}

export function validMonetixPaidCheckout(
  session: Stripe.Checkout.Session,
  order: { id: string; userId: string; checkoutSessionId: string | null; amountMinor?: number; currency?: string },
): boolean {
  return session.id === order.checkoutSessionId
    && session.mode === "payment"
    && session.status === "complete"
    && session.payment_status === "paid"
    && session.currency === (order.currency ?? MONETIX_CARD_CURRENCY).toLowerCase()
    && session.amount_total === (order.amountMinor ?? MONETIX_CARD_AMOUNT_MINOR)
    && session.client_reference_id === order.userId
    && session.metadata?.product === MONETIX_CARD_PRODUCT
    && session.metadata?.pass_id === order.id
    && session.metadata?.market === "monetix";
}
