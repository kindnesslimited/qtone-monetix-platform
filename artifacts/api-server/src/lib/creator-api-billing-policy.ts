import type Stripe from "stripe";

/** Authoritative Stripe subscription only; URL parameters and sandbox events never grant access. */
export function creatorContentSubscriptionAccess(subscription: Stripe.Subscription, creatorId: string, customerId: string | null, now = Date.now()) {
  const item = subscription.items.data[0];
  const customer = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  const expiresAt = item?.current_period_end ? new Date(item.current_period_end * 1000).toISOString() : null;
  const active = subscription.livemode && subscription.status === "active" && subscription.metadata.creator_id === creatorId
    && subscription.metadata.product === "creator_content_api_monthly"
    && subscription.items.data.length === 1 && item?.quantity === 1
    && item.price.currency === "usd" && item.price.unit_amount === 5000
    && item.price.recurring?.interval === "month" && item.price.recurring.interval_count === 1
    && customer === customerId && !!expiresAt && Date.parse(expiresAt) > now;
  return { active, expiresAt };
}
