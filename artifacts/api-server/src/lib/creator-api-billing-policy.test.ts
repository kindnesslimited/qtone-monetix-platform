import { test } from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { creatorContentSubscriptionAccess } from "./creator-api-billing-policy";

const NOW = 1800000000000;
function subscription() {
  return {
    livemode: true, status: "active", customer: "cus_creator",
    metadata: { creator_id: "creator-one", product: "creator_content_api_monthly" },
    items: { data: [{ quantity: 1, current_period_end: NOW / 1000 + 30 * 86400,
      price: { currency: "usd", unit_amount: 5000, recurring: { interval: "month", interval_count: 1 } } }] },
  } as unknown as Stripe.Subscription;
}
test("only a current live $50/month subscription for the matching creator and Stripe customer grants Content API access", () => {
  const current = subscription();
  assert.equal(creatorContentSubscriptionAccess(current, "creator-one", "cus_creator", NOW).active, true);
  assert.equal(creatorContentSubscriptionAccess(current, "another-creator", "cus_creator", NOW).active, false);
  assert.equal(creatorContentSubscriptionAccess(current, "creator-one", "cus_other", NOW).active, false);
  for (const status of ["past_due", "canceled", "unpaid", "incomplete", "trialing"] as const) {
    current.status = status;
    assert.equal(creatorContentSubscriptionAccess(current, "creator-one", "cus_creator", NOW).active, false);
  }
});
test("test mode, wrong price/currency/interval, extra quantity and expiry cannot grant the paid plan", () => {
  const cases = [
    (s: Stripe.Subscription) => { s.livemode = false; },
    (s: Stripe.Subscription) => { s.items.data[0].price.unit_amount = 100; },
    (s: Stripe.Subscription) => { s.items.data[0].price.currency = "eur"; },
    (s: Stripe.Subscription) => { s.items.data[0].price.recurring!.interval = "year"; },
    (s: Stripe.Subscription) => { s.items.data[0].quantity = 2; },
    (s: Stripe.Subscription) => { s.items.data[0].current_period_end = NOW / 1000; },
    (s: Stripe.Subscription) => { s.metadata.product = "public_access_pass"; },
  ];
  for (const mutate of cases) {
    const s = subscription(); mutate(s);
    assert.equal(creatorContentSubscriptionAccess(s, "creator-one", "cus_creator", NOW).active, false);
  }
});
