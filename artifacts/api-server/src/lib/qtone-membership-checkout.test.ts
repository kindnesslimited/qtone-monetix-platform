import test from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import { createMembershipCardSession, MEMBERSHIP_CARD_CONTRACT } from "./qtone-membership-checkout";
const params = { mode: "payment", payment_method_types: ["card"],
  metadata: { product: "fixture", membershipOrderId: "fixture-order" } } as
  Stripe.Checkout.SessionCreateParams & { payment_method_types: ["card"] };
const session = { id: "cs_fixture" } as Stripe.Checkout.Session;
test("new membership checkout uses the approved merchant and explicit card API contract", async () => {
  const calls: unknown[] = [];
  await createMembershipCardSession(async (body, options) => {
    calls.push(body);
    assert.deepEqual(body.managed_payments, { enabled: false });
    assert.deepEqual(body.adaptive_pricing, { enabled: false });
    assert.deepEqual(body.payment_intent_data?.metadata, params.metadata);
    assert.match(options.idempotencyKey!, /merchant-card-v1$/);
    assert.equal(options.apiVersion, "2025-09-30.clover");
    return session;
  }, params, "fixture-order", MEMBERSHIP_CARD_CONTRACT, async () => assert.fail("Already frozen"));
  assert.equal(calls.length, 1);
});
test("a historical checkout is recovered unchanged before any corrected request", async () => {
  let calls = 0;
  const result = await createMembershipCardSession(async (body, options) => {
    calls++;
    assert.equal(body, params);
    assert.equal(options.idempotencyKey, "qtone-membership:fixture-order");
    return session;
  }, params, "fixture-order", undefined, async () => assert.fail("Do not replace a recovered session"));
  assert.equal(result, session);
  assert.equal(calls, 1);
});
test("an uncertain historical payment never rotates its key", async () => {
  for (const failure of [new Error("Timeout"), { type: "StripeAPIError", statusCode: 500 },
    { type: "StripeIdempotencyError", statusCode: 400 }]) {
    let calls = 0;
    await assert.rejects(createMembershipCardSession(async () => {
      calls++; throw failure;
    }, params, "fixture-order", undefined, async () => assert.fail("Ambiguous payment")));
    assert.equal(calls, 1);
  }
});
test("only a definitive historical rejection freezes the corrected request before submission", async () => {
  let calls = 0, frozen = false;
  await createMembershipCardSession(async () => {
    if (++calls === 1) throw { type: "StripeInvalidRequestError", statusCode: 400 };
    assert.ok(frozen);
    return session;
  }, params, "fixture-order", undefined, async () => { frozen = true; });
  assert.equal(calls, 2);
});
