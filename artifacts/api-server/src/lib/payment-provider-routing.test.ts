import assert from "node:assert/strict";
import { test } from "node:test";
import { creatorMobileMoneyPlan } from "./creator-api-mobile-money";
import { monetixStripeCheckoutParams } from "./monetix-card-policy";
import { utilityCollectionStatus } from "./qtone-utility-rules";
import type { MonetixCardPass } from "@workspace/db";

test("creator mobile money selects BeSoft Rwanda and Tanzania routes with correct units", () => {
  assert.deepEqual(creatorMobileMoneyPlan({
    countryCode: "RW", currency: "RWF", amountMinor: 1000, payerPhone: "0780000000", method: "mobile_money",
  }, "qtone"), { country: "RW", currency: "RWF", amount: 1000, phone: "250780000000", method: "mtn_momo_collection" });
  const tz = creatorMobileMoneyPlan({
    countryCode: "TZ", currency: "TZS", amountMinor: 100000, payerPhone: "0710000000", method: "mobile_money",
  }, "monetix");
  assert.equal(tz.amount, 1000);
  assert.equal(tz.phone, "255710000000");
  assert.equal(tz.method, "azam_pay_collection");
});

test("creator mobile money rejects cross-market, card, fractional TZS and invalid phones", () => {
  const input = { countryCode: "TZ", currency: "TZS", amountMinor: 100000, payerPhone: "255710000000", method: "mobile_money" };
  assert.throws(() => creatorMobileMoneyPlan(input, "qtone"));
  assert.throws(() => creatorMobileMoneyPlan({ ...input, method: "card" }, "monetix"));
  assert.throws(() => creatorMobileMoneyPlan({ ...input, amountMinor: 100001 }, "monetix"));
  assert.throws(() => creatorMobileMoneyPlan({ ...input, currency: "RWF" }, "monetix"));
  assert.throws(() => creatorMobileMoneyPlan({ ...input, payerPhone: "bad-number" }, "monetix"));
});

test("BeSoft confirmation requires matching transaction, currency and full amount", () => {
  const body = { data: { transaction_id: "be-123", status: "successful", currency: "TZS", amount: 1000 } };
  assert.equal(utilityCollectionStatus(body, "be-123", 1000, "TZS"), "succeeded");
  assert.equal(utilityCollectionStatus(body, "other", 1000, "TZS"), null);
  assert.equal(utilityCollectionStatus(body, "be-123", 100000, "TZS"), null);
  assert.equal(utilityCollectionStatus(body, "be-123", 1000, "RWF"), null);
});

test("Monetix card checkout opts out of incompatible account-default Managed Payments", () => {
  const prior = process.env.MONETIX_PUBLIC_ORIGIN;
  process.env.MONETIX_PUBLIC_ORIGIN = "https://monetix.it";
  try {
    const params = monetixStripeCheckoutParams({ id: "pass-fixture", userId: "user-fixture" } as MonetixCardPass, "price_fixture");
    assert.deepEqual(params.managed_payments, { enabled: false });
    assert.deepEqual(params.payment_method_types, ["card"]);
    assert.deepEqual(params.line_items, [{ price: "price_fixture", quantity: 1 }]);
    assert.equal(params.success_url, "https://monetix.it/access?checkout={CHECKOUT_SESSION_ID}");
    assert.equal(params.client_reference_id, "user-fixture");
    assert.equal(params.metadata?.pass_id, "pass-fixture");
  } finally {
    if (prior === undefined) delete process.env.MONETIX_PUBLIC_ORIGIN;
    else process.env.MONETIX_PUBLIC_ORIGIN = prior;
  }
});
