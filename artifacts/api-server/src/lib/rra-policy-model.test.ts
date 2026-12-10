import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultRraPolicy, rraChargeQuote, rraPaymentCredits, rraSettlementIdempotencyKey, validateRraPolicy,
} from "./rra-policy-model";

const recipients = { besoft: "250780000001", admin: "250780000002", main: "250780000003" };

test("RRA quotes match supplied table brackets and conserve every RWF", () => {
    const policy = defaultRraPolicy(recipients);
    const rows = [
      [1, 160, 80, 40, 20, 20],
      [1_000, 160, 80, 40, 20, 20],
      [1_001, 300, 150, 75, 37, 38],
      [10_000, 300, 150, 75, 37, 38],
      [10_001, 500, 250, 125, 62, 63],
      [40_001, 1_000, 500, 250, 125, 125],
      [75_001, 1_500, 750, 375, 187, 188],
      [150_001, 2_000, 1_000, 500, 250, 250],
      [500_001, 3_000, 1_500, 750, 375, 375],
      [1_000_001, 5_000, 2_500, 1_250, 625, 625],
      [5_000_001, 10_000, 5_000, 2_500, 1_250, 1_250],
    ] as const;
    for (const [amount, charge, shared, customer, besoft, admin] of rows) {
      const quote = rraChargeQuote(policy, amount)!;
      assert.deepEqual(
        { serviceCharge: quote.serviceCharge, sharedAmount: quote.sharedAmount,
          customerCashback: quote.customerCashback, besoft: quote.besoft, admin: quote.admin },
        { serviceCharge: charge, sharedAmount: shared, customerCashback: customer, besoft, admin },
      );
      assert.equal(quote.totalAmount, quote.serviceAmount + quote.serviceCharge);
      assert.equal(quote.customerCashback + quote.besoft + quote.admin + quote.main, quote.totalAmount);
    }
});

test("RRA rounding gives the whole-RWF remainder to Admin by default", () => {
    const policy = defaultRraPolicy(recipients);
    const quote = rraChargeQuote(policy, 1_001)!;
    assert.deepEqual(
      { customerCashback: quote.customerCashback, besoft: quote.besoft, admin: quote.admin, main: quote.main },
      { customerCashback: 75, besoft: 37, admin: 38, main: 1_151 },
    );
    assert.equal(quote.customerCashback + quote.besoft + quote.admin + quote.main, quote.totalAmount);
});

test("RRA policy rejects gaps, overlaps and unbalanced allocations", () => {
    const policy = defaultRraPolicy(recipients);
    policy.bands[1]!.min += 1;
    assert.throws(() => validateRraPolicy(policy), /continuous/);
    policy.bands = defaultRraPolicy(recipients).bands;
    policy.allocationBps.admin -= 1;
    assert.throws(() => validateRraPolicy(policy), /total 100%/);
});

test("RRA idempotency keys are stable and market-scoped", () => {
  assert.equal(rraSettlementIdempotencyKey("qtone", "abc"), "qtone-rra-abc");
  assert.equal(rraSettlementIdempotencyKey("monetix", "abc"), "monetix-rra-abc");
});

test("both brands route cashback to the payer or chosen savings destination and separately fund every share", () => {
  const policy = defaultRraPolicy(recipients), payer = "250780000004", savings = "250790000005";
  for (const brand of ["QTONE", "MONETIX"] as const) {
    const amounts = rraChargeQuote(policy, 1_001)!;
    for (const destination of [{ kind: "payer" }, { kind: "configured", phone: savings }] as const) {
      const credits = rraPaymentCredits(policy, amounts, payer, destination, brand);
      assert.equal(credits.reduce((sum, credit) => sum + credit.amount, 0), 1_301);
      assert.equal(credits.find(c => c.beneficiary === "cashback")?.phone,
        destination.kind === "payer" ? payer : savings);
      assert.equal(credits.find(c => c.beneficiary === "besoft")?.phone, recipients.besoft);
      assert.equal(credits.find(c => c.beneficiary === "admin")?.amount, 38);
      assert.equal(credits.find(c => c.beneficiary === "admin")?.phone, recipients.admin);
      assert.equal(credits.find(c => c.beneficiary === "main")?.amount, 1_151);
    }
  }
});

test("boundary amounts and zero/100% configurations conserve funds without zero-value transfers", () => {
  for (const amounts of [
    { customerCashback: 0, besoft: 0, admin: 10000 },
    { customerCashback: 10000, besoft: 0, admin: 0 },
    { customerCashback: 5000, besoft: 2500, admin: 2500 },
  ]) {
    const policy = defaultRraPolicy(recipients);
    policy.allocationBps = amounts;
    for (const band of policy.bands) {
      for (const amount of [band.min, band.max ?? 2_000_000_000]) {
        const quote = rraChargeQuote(policy, amount)!;
        const credits = rraPaymentCredits(policy, quote, "250780000004");
        assert.equal(credits.reduce((sum, c) => sum + c.amount, 0), quote.totalAmount);
        assert.ok(credits.every(c => c.amount > 0));
      }
    }
  }
});
