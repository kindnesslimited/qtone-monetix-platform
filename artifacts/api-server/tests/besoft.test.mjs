import assert from "node:assert/strict";
import test from "node:test";
import { checkBeSoftConnection, getBeSoftLaunchPlan, resolveBeSoftEndpoints } from "../src/lib/besoft.ts";

const env = {
  BESOFT_BASE_URL: "https://merchant.example/api/v1/public/payments",
  BESOFT_API_KEY: "test-key",
  BESOFT_API_SECRET: "test-secret",
};
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});
const catalogue = { data: [{
  name: "MTN Mobile Money", type: "mobile_money",
  payment_methods: [{
    code: "mtn_momo_collection", name: "MTN collection",
    routing: [{ country: "RW", currency: "RWF", transaction_type: "debit" }],
  }],
}] };

test("normalises documented API prefixes without duplicating paths", () => {
  for (const suffix of ["", "/api/v1", "/api/v1/public", "/api/v1/public/payments/", "/api/v1/public/payments/debit-credit"]) {
    const urls = resolveBeSoftEndpoints(`https://merchant.example${suffix}`);
    assert.equal(urls.providers.href, "https://merchant.example/api/v1/public/providers");
    assert.equal(urls.history.href, "https://merchant.example/api/v1/public/payments/history?page=1&page_size=1");
      assert.equal(urls.debitCredit.href, "https://merchant.example/api/v1/public/payments/debit-credit");
      assert.equal(urls.transactionStatus("test-id").href, "https://merchant.example/api/v1/public/payments/test-id/status");
  }
  for (const bad of ["http://merchant.example", "https://user:pass@merchant.example", "https://merchant.example/?token=x", "https://merchant.example/unrecognised"]) {
    assert.throws(() => resolveBeSoftEndpoints(bad));
  }
});

test("missing or invalid configuration makes no request", async () => {
  const neverFetch = async () => { throw new Error("Must not be called"); };
  assert.equal((await checkBeSoftConnection({}, neverFetch)).status, "missing_configuration");
  assert.equal((await checkBeSoftConnection({ ...env, BESOFT_BASE_URL: "http://merchant.example" }, neverFetch)).status, "invalid_configuration");
});

test("approved launch price and zero fee produce 700/300 allocations, not verified payouts", () => {
  const plan = getBeSoftLaunchPlan({
    BESOFT_BB_KIGALI_OWNER_MSISDN: "250700000001",
    BESOFT_MONETIX_PAYOUT_MSISDN: "250700000002",
  }, [{
    provider: "MTN", code: "mtn_momo_disbursement", name: "Payout",
    country: "RW", currency: "RWF", direction: "credit",
  }]);
  assert.equal(plan.priceRwf, 1000);
  assert.equal(plan.accessDays, 30);
  assert.equal(plan.reportedProviderFeePercent, 0);
  assert.equal(plan.ownerAllocationRwf, 700);
  assert.equal(plan.monetixAllocationRwf, 300);
  assert.equal(plan.ownerAllocationRwf + plan.monetixAllocationRwf, plan.priceRwf);
  assert.equal(plan.providerFeeVerified, false);
  assert.equal(plan.payoutOwnershipVerified, false);
  assert.equal(plan.ownerNumberFormatValid, true);
  assert.equal(plan.monetixNumberFormatValid, true);
  assert.equal(plan.payoutRouteAdvertised, true);
  assert.equal(plan.samePayoutWallets, false);
  assert.doesNotMatch(JSON.stringify(plan), /250700000001|250700000002/);
});

test("honours the B&B shared-wallet choice but fails closed without the session-signing secret", async () => {
  const same = { ...env, BESOFT_BB_KIGALI_OWNER_MSISDN: "250700000001", BESOFT_MONETIX_PAYOUT_MSISDN: "250700000001" };
  const result = await checkBeSoftConnection(same, async url => json(url.pathname.endsWith("/history") ? {} : catalogue));
  assert.equal(result.launchPlan.samePayoutWallets, true);
  assert.equal(result.launchPlan.sharedWalletApproved, true);
  assert.equal(result.launchPlan.stationSlug, "bb-kigali-fm");
  assert.equal(result.launchPlan.payoutOwnershipVerified, false);
  assert.equal(result.launchPlan.providerFeeVerified, false);
  assert.ok(!result.blockers.some(message => message.includes("same wallet")));
  assert.ok(result.blockers.some(message => message.includes("Wallet ownership")));
  assert.equal(result.billingEnabled, false);
  assert.doesNotMatch(JSON.stringify(result), /250700000001/);
  const missing = getBeSoftLaunchPlan({}, []);
  assert.equal(missing.ownerPayoutConfigured, false);
  assert.equal(missing.samePayoutWallets, null);
  const invalid = getBeSoftLaunchPlan({ BESOFT_BB_KIGALI_OWNER_MSISDN: "not-a-number", BESOFT_MONETIX_PAYOUT_MSISDN: "255700000001" }, []);
  assert.equal(invalid.ownerNumberFormatValid, false);
  assert.equal(invalid.monetixNumberFormatValid, false);
  assert.equal(invalid.payoutRouteAdvertised, false);
});

test("verifies using GET only, never exposes history or credentials, never enables billing", async () => {
  const calls = [];
  const result = await checkBeSoftConnection(env, async (url, options) => {
    calls.push(url.pathname);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    if (url.pathname.endsWith("/history")) {
      assert.equal(options.headers["X-API-Key"], env.BESOFT_API_KEY);
      assert.equal(options.headers["X-API-Secret"], env.BESOFT_API_SECRET);
      return json({ data: [{ private_customer: "do-not-expose" }] });
    }
    assert.equal(options.headers["X-API-Key"], undefined);
    return json(catalogue);
  });
  assert.equal(result.status, "connected");
  assert.equal(result.billingEnabled, false);
  assert.equal(result.methods[0].country, "RW");
  assert.equal(result.methods[0].currency, "RWF");
  assert.equal(calls.length, 2);
  assert.doesNotMatch(JSON.stringify(result), /test-secret|test-key|merchant\.example|do-not-expose/);
});

test("rejected credentials, non-JSON login pages, provider failures and network failures fail closed", async () => {
  for (const status of [401, 403]) {
    const result = await checkBeSoftConnection(env, async () => json({}, status));
    assert.equal(result.status, "authentication_failed");
    assert.equal(result.billingEnabled, false);
  }
  assert.equal((await checkBeSoftConnection(env, async () => new Response("<html>Login</html>"))).status, "unavailable");
  assert.equal((await checkBeSoftConnection(env, async url => url.pathname.endsWith("/history")
    ? json({}) : json({}, 503))).status, "unavailable");
  assert.equal((await checkBeSoftConnection(env, async url => url.pathname.endsWith("/history")
    ? json({}) : json({ unexpected: true }))).status, "unavailable");
  const result = await checkBeSoftConnection(env, async () => { throw new Error("test-secret"); });
  assert.equal(result.status, "unavailable");
  assert.doesNotMatch(JSON.stringify(result), /test-secret/);
});
