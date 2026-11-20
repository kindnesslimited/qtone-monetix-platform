import type Stripe from "stripe";
import { MONETIX_CHECKOUT_API_VERSION } from "./monetix-card-policy";

export const MEMBERSHIP_CARD_CONTRACT = "merchant-card-v1";
type Create = (params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) => Promise<Stripe.Checkout.Session>;
type BaseParams = Stripe.Checkout.SessionCreateParams & { payment_method_types: ["card"] };

/** Replay historical payloads before migrating their durable idempotency key.
 * Only a definitive provider 400 allows the corrected merchant-card request.
 */
export async function createMembershipCardSession(
  create: Create, params: BaseParams, orderId: string, contract: unknown,
  persistContract: () => Promise<void>,
) {
  const key = `qtone-membership:${orderId}`;
  if (contract !== MEMBERSHIP_CARD_CONTRACT) {
    try { return await create(params, { idempotencyKey: key }); }
    catch (error) {
      const failure = error as { type?: string; statusCode?: number };
      if (failure.type !== "StripeInvalidRequestError" || failure.statusCode !== 400) throw error;
    }
    await persistContract();
  }
  return create({
    ...params, managed_payments: { enabled: false }, adaptive_pricing: { enabled: false },
    payment_intent_data: { metadata: params.metadata },
  }, { idempotencyKey: `${key}:${MEMBERSHIP_CARD_CONTRACT}`, apiVersion: MONETIX_CHECKOUT_API_VERSION });
}
