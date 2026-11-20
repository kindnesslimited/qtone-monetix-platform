import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateQtoneLoginAllocation, qtoneLoginAccessExpiresAt, qtonePhoneLoginPolicy } from "../src/lib/qtone-login-policy";

test("both countries collect 100 with processing costs borne by admin", () => {
  for (const [country, currency] of [["RW", "RWF"], ["TZ", "TZS"]]) {
    const allocation = calculateQtoneLoginAllocation(country, 7);
    assert.equal(allocation.currencyCode, currency);
    assert.equal(allocation.customerAmount, 100);
    assert.equal(allocation.poolAmount, 60);
    assert.equal(allocation.adminGrossAmount, 40);
    assert.equal(allocation.adminNetAmount, 33);
    assert.equal(allocation.poolAmount + allocation.adminNetAmount! + allocation.providerFee!, 100);
  }
});

test("unknown fees do not imply zero fees or known net revenue", () => {
  assert.equal(calculateQtoneLoginAllocation("TZ", null).adminNetAmount, null);
  assert.equal(calculateQtoneLoginAllocation("RW", 0).adminNetAmount, 40);
});

test("an excessive provider fee never reduces the pool share or increases customer charge", () => {
  const allocation = calculateQtoneLoginAllocation("TZ", 50);
  assert.equal(allocation.poolAmount, 60);
  assert.equal(allocation.customerAmount, 100);
  assert.equal(allocation.adminNetAmount, -10);
});

test("invalid fees and unsupported countries are rejected", () => {
  for (const fee of [-1, 0.5, NaN, Infinity]) {
    assert.throws(() => calculateQtoneLoginAllocation("RW", fee));
  }
  assert.throws(() => calculateQtoneLoginAllocation("UG", 0));
});

test("access ends exactly 30 days after confirmation, not at calendar month end", () => {
  assert.equal(qtoneLoginAccessExpiresAt(new Date("2026-01-31T12:00:00Z")).toISOString(), "2026-03-02T12:00:00.000Z");
  assert.throws(() => qtoneLoginAccessExpiresAt(new Date("invalid")));
  assert.equal(qtonePhoneLoginPolicy.spendableCredit, false);
  assert.equal(qtonePhoneLoginPolicy.enabled, false);
});
