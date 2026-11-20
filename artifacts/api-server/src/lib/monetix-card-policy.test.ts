import assert from "node:assert/strict";
import test from "node:test";
import type Stripe from "stripe";
import { MONETIX_CARD_ACCESS_MS, MONETIX_CARD_PRODUCT, validMonetixPaidCheckout } from "./monetix-card-policy";
import { getQtonePaidAccessExpiry, setQtonePaidAccessCookie } from "./qtone-membership";
import type { Request, Response } from "express";
import { monetixStripeCheckoutParams, recoverCardCheckoutCreation, rejectedLegacyDollarPass } from "./monetix-card-policy";
import type { MonetixCardPass } from "@workspace/db";

const order = { id: "pass-one", userId: "member-one", checkoutSessionId: "cs_live_example", currency: "eur", amountMinor: 50 };
const checkout = {
  id: order.checkoutSessionId, mode: "payment", status: "complete", payment_status: "paid",
  currency: "eur", amount_total: 50, client_reference_id: order.userId,
  metadata: { product: MONETIX_CARD_PRODUCT, pass_id: order.id, market: "monetix" },
} as unknown as Stripe.Checkout.Session;

test("only the exact server-priced and account-bound paid checkout qualifies", () => {
  assert.equal(validMonetixPaidCheckout(checkout, order), true);
  for (const changed of [
    { amount_total: 100 }, { amount_total: 0 }, { amount_total: 200 },
    { payment_status: "unpaid" }, { status: "open" }, { currency: "usd" },
    { mode: "subscription" }, { client_reference_id: "different-member" }, { id: "another-session" },
    { metadata: { ...checkout.metadata, market: "qtone" } },
    { metadata: { ...checkout.metadata, pass_id: "different-order" } },
  ]) {
    assert.equal(validMonetixPaidCheckout({ ...checkout, ...changed } as Stripe.Checkout.Session, order), false);
  }
});

test("access is exactly thirty days, not a recurring calendar-month subscription", () => {
  assert.equal(MONETIX_CARD_ACCESS_MS, 30 * 24 * 60 * 60 * 1000);
});

test("legacy payments verify against their own stored amount and currency", () => {
  const legacy = { ...order, currency: "eur", amountMinor: 100 };
  assert.equal(validMonetixPaidCheckout({ ...checkout, currency: "eur", amount_total: 100 } as Stripe.Checkout.Session, legacy), true);
  assert.equal(validMonetixPaidCheckout(checkout, legacy), false);
  assert.equal(validMonetixPaidCheckout({ ...checkout, currency: "usd" } as Stripe.Checkout.Session, { ...order, currency: "usd" }), true);
});

test("only a definitively rejected, unlinked old dollar attempt can be retired", () => {
  const old = { currency: "usd", amountMinor: 50, status: "pending" as const, checkoutSessionId: null };
  const rejection = { type: "StripeInvalidRequestError", code: "amount_too_small", statusCode: 400 };
  assert.equal(rejectedLegacyDollarPass(old, rejection), true);
  assert.equal(rejectedLegacyDollarPass(old, { type: "StripeConnectionError" }), false);
  assert.equal(rejectedLegacyDollarPass({ ...old, checkoutSessionId: "cs_existing" }, rejection), false);
  assert.equal(rejectedLegacyDollarPass({ ...old, status: "paid" }, rejection), false);
  assert.equal(rejectedLegacyDollarPass({ ...old, currency: "eur" }, rejection), false);
});

test("card-only checkout uses Stripe's supported payment_method_types parameter", () => {
  process.env.MONETIX_PUBLIC_ORIGIN = "https://monetix.it";
  const params = monetixStripeCheckoutParams(order as MonetixCardPass, "price_unit_fixture");
  assert.deepEqual(params.payment_method_types, ["card"]);
  assert.equal("allowed_payment_method_types" in params, false);
  assert.deepEqual(params.managed_payments, { enabled: false });
  assert.deepEqual(params.line_items, [{ price: "price_unit_fixture", quantity: 1 }]);
});

test("a rejected legacy request is checked before rotating its key; ambiguous failures never rotate", async () => {
  const params = monetixStripeCheckoutParams(order as MonetixCardPass, "price_unit_fixture");
  const calls: Stripe.RequestOptions[] = [];
  const recovered = await recoverCardCheckoutCreation(async (_params, options) => {
    calls.push(options);
    if (calls.length === 1) throw { type: "StripeIdempotencyError" };
    if (calls.length === 2) throw { type: "StripeInvalidRequestError", statusCode: 400, param: "allowed_payment_method_types" };
    return checkout;
  }, params, "unit-fixture");
  assert.equal(recovered, checkout);
  assert.equal(calls[0].idempotencyKey, calls[1].idempotencyKey);
  assert.equal(calls[2].idempotencyKey, "unit-fixture:card-only");
  let attempts = 0;
  await assert.rejects(recoverCardCheckoutCreation(async () => {
    attempts++;
    throw { type: attempts === 1 ? "StripeIdempotencyError" : "StripeConnectionError" };
  }, params, "ambiguous-unit-fixture"));
  assert.equal(attempts, 2);
});

test("Monetix access cookies never unlock QTONE and expire at the recorded instant", () => {
  process.env.SESSION_SECRET = "synthetic-only-monetix-card-cookie-test-secret";
  const req = (host: string, cookie = "") => ({
    headers: { host, cookie }, hostname: host, secure: true, get: () => undefined,
  }) as unknown as Request;
  const cookies: string[] = [];
  const res = { append: (_key: string, value: string) => cookies.push(value) } as unknown as Response;
  const expiry = new Date(Date.now() + MONETIX_CARD_ACCESS_MS);
  setQtonePaidAccessCookie(req("monetix.it"), res, order.id, expiry);
  const cookie = cookies[0].split(";")[0];
  assert.match(cookie, /^monetix_member_access=/);
  assert.ok(getQtonePaidAccessExpiry(req("monetix.it", cookie)));
  assert.equal(getQtonePaidAccessExpiry(req("qtone.info", cookie)), null);
  assert.equal(getQtonePaidAccessExpiry(req("qtone.info", cookie.replace("monetix_member_access", "qtone_member_access"))), null);
  assert.equal(getQtonePaidAccessExpiry(req("monetix.it", cookie), expiry.getTime()), null);
});
