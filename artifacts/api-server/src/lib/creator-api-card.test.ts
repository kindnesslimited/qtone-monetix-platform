import assert from "node:assert/strict";
import { test } from "node:test";
import type Stripe from "stripe";
import type { CreatorApiPayment, CreatorApiApp } from "@workspace/db";
import { creatorCardResult, creatorCardReturn, validateCreatorCard } from "./creator-api-card";

const payment = { id: "payment-fixture", appId: "app-fixture", providerTransactionId: "cs_fixture",
  amountMinor: 100, currency: "EUR" } as CreatorApiPayment;
const app = { id: "app-fixture", market: "monetix", websiteUrl: "https://example.com/shop?keep=yes#content" } as CreatorApiApp;
function session() {
  return { id: "cs_fixture", livemode: true, mode: "payment", client_reference_id: payment.id,
    metadata: { product: "creator_website_collection", payment_id: payment.id, app_id: app.id, market: app.market },
    amount_total: 100, currency: "eur", status: "complete", payment_status: "paid",
    payment_intent: { status: "succeeded", amount_received: 100, currency: "eur", latest_charge: { amount_refunded: 0 } },
  } as unknown as Stripe.Checkout.Session;
}
test("card validation enforces currencies, safe integers and minimum amounts", () => {
  for (const [currency, amountMinor] of [["EUR", 100], ["USD", 100], ["RWF", 1000], ["TZS", 300000]] as const) {
    assert.doesNotThrow(() => validateCreatorCard({ currency, amountMinor }));
    assert.throws(() => validateCreatorCard({ currency, amountMinor: amountMinor - 1 }));
  }
  assert.throws(() => validateCreatorCard({ currency: "GBP", amountMinor: 1000 }));
  assert.throws(() => validateCreatorCard({ currency: "EUR", amountMinor: 100.5 }));
});
test("card returns are bound to the registered HTTPS website, not arbitrary user input", () => {
  const url = new URL(creatorCardReturn(app, payment.id));
  assert.equal(url.origin, "https://example.com");
  assert.equal(url.pathname, "/shop");
  assert.equal(url.searchParams.get("keep"), "yes");
  assert.equal(url.searchParams.get("qtone_payment"), payment.id);
  assert.equal(url.searchParams.get("checkout"), "returned");
  assert.equal(new URL(creatorCardReturn(app, payment.id, true)).searchParams.get("checkout"), "cancelled");
  assert.throws(() => creatorCardReturn({ ...app, websiteUrl: "http://example.com" }, payment.id));
});
test("paid card status requires live, matching provider ID, ownership, currency and full amount", () => {
  assert.equal(creatorCardResult(session(), payment, app), "succeeded");
  for (const change of [
    { livemode: false }, { id: "cs_other" }, { client_reference_id: "someone-else" }, { amount_total: 99 },
    { currency: "usd" }, { payment_status: "unpaid" }, { payment_intent: null }, { status: "open" },
    { metadata: { ...session().metadata, app_id: "other-app" } },
    { metadata: { ...session().metadata, market: "qtone" } },
  ]) assert.equal(creatorCardResult({ ...session(), ...change } as Stripe.Checkout.Session, payment, app), null);
});
test("expired sessions fail without a new charge; refunds override previously paid status", () => {
  assert.equal(creatorCardResult({ ...session(), status: "expired", payment_status: "unpaid" }, payment, app), "failed");
  const refunded = session();
  const intent = refunded.payment_intent as Stripe.PaymentIntent;
  (intent.latest_charge as Stripe.Charge).amount_refunded = 100;
  assert.equal(creatorCardResult(refunded, payment, app), "refunded");
});
