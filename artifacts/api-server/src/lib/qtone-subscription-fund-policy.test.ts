import { test } from "node:test";
import { strict as assert } from "node:assert";
import { isQtoneSubscription, subscriptionFundShare, subscriptionNetUsd } from "./qtone-subscription-fund-policy";

test("40% applies to net revenue, not gross, and conserves minor units", () => {
  assert.equal(subscriptionFundShare(4700, 4000), 1880);
  assert.equal(subscriptionFundShare(1, 4000), 0);
  assert.equal(subscriptionFundShare(0, 4000), 0);
  assert.equal(subscriptionFundShare(4700, 2500), 1175);
  assert.throws(() => subscriptionFundShare(-1, 4000));
  assert.throws(() => subscriptionFundShare(5000, 10001));
});

test("Monetix and unrelated subscriptions never enter QTONE's USD ledger", () => {
  const metadata = { product: "creator_content_api_monthly", market: "qtone", creator_id: "00000000-0000-0000-0000-000000000001" };
  assert.equal(isQtoneSubscription(metadata), true);
  assert.equal(isQtoneSubscription({ ...metadata, market: "monetix" }), false);
  assert.equal(isQtoneSubscription({ ...metadata, product: "other" }), false);
  assert.equal(isQtoneSubscription({ ...metadata, creator_id: "not-a-uuid" }), false);
});

test("net excludes tax and uses only Stripe's recorded settlement FX", () => {
  assert.equal(subscriptionNetUsd(5000, 500, 4700, "usd", null), 4200);
  assert.equal(subscriptionNetUsd(5000, 0, 4230, "eur", 0.9), 4700);
  assert.throws(() => subscriptionNetUsd(5000, 0, 4230, "eur", null));
  assert.throws(() => subscriptionNetUsd(5000, 0, 6000, "usd", null));
  assert.throws(() => subscriptionNetUsd(5000, 0, 4230, "jpy", 100));
});
