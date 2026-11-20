import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMsisdn, PAID_RADIO_PRODUCTS } from "../src/lib/radio-products.ts";

test("normalizes customer mobile numbers without accepting letters", () => {
  assert.equal(normalizeMsisdn("+250 788 123 456"), "250788123456");
  assert.equal(normalizeMsisdn("255 712 345 678"), "255712345678");
  assert.equal(normalizeMsisdn("250abc123456"), null);
  assert.equal(normalizeMsisdn("12345"), null);
});

test("uses the approved local price and payment route for each station", () => {
  assert.deepEqual(
    {
      amount: PAID_RADIO_PRODUCTS["bb-kigali-fm"].amount,
      currency: PAID_RADIO_PRODUCTS["bb-kigali-fm"].currency,
      country: PAID_RADIO_PRODUCTS["bb-kigali-fm"].country,
      collection: PAID_RADIO_PRODUCTS["bb-kigali-fm"].collectionMethod,
      payout: PAID_RADIO_PRODUCTS["bb-kigali-fm"].payoutMethod,
    },
    { amount: 1000, currency: "RWF", country: "RW", collection: "mtn_momo_collection", payout: "mtn_momo_disbursement" },
  );
  assert.deepEqual(
    {
      amount: PAID_RADIO_PRODUCTS["efm-tanzania"].amount,
      currency: PAID_RADIO_PRODUCTS["efm-tanzania"].currency,
      country: PAID_RADIO_PRODUCTS["efm-tanzania"].country,
      collection: PAID_RADIO_PRODUCTS["efm-tanzania"].collectionMethod,
      payout: PAID_RADIO_PRODUCTS["efm-tanzania"].payoutMethod,
    },
    { amount: 500, currency: "TZS", country: "TZ", collection: "azam_pay_collection", payout: "azam_pay_disbursement" },
  );
});
