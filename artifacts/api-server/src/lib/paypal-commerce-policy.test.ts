import { test } from "node:test";
import assert from "node:assert/strict";
import { paypalMinor, paypalUtilityPrice, safePaypalApproval, subscriptionPaidUntil } from "./paypal-commerce-policy";

test("PayPal money requires exact cents and rejects exponent/negative/rounded values", () => {
  assert.equal(paypalMinor("50.00"), 5000);
  assert.equal(paypalMinor("0.01"), 1);
  for (const input of ["50", "50.001", "-50.00", "5e1", null, 50]) assert.equal(paypalMinor(input), null);
});
test("utility USD quote covers the RWF price at the accepted online rate", () => {
  assert.equal(paypalUtilityPrice(1000, 1478.5), 68);
  assert.equal(paypalUtilityPrice(14785, 1478.5), 1000);
  for (const value of [0, -1, 1.5, NaN]) assert.throws(() => paypalUtilityPrice(value, 1478.5));
  assert.throws(() => paypalUtilityPrice(1000, 0));
});
test("approval links never redirect to an attacker or insecure PayPal page", () => {
  assert.equal(safePaypalApproval([{ rel: "approve", href: "https://www.paypal.com/checkoutnow?token=A" }]), "https://www.paypal.com/checkoutnow?token=A");
  for (const href of ["http://www.paypal.com/x", "https://www.paypal.com.attacker.test/x", "https://user:pass@www.paypal.com/x"]) {
    assert.throws(() => safePaypalApproval([{ rel: "approve", href }]));
  }
  assert.equal(safePaypalApproval([]), null);
});
test("subscription entitlement uses a calendar month, clamped at month end", () => {
  assert.equal(subscriptionPaidUntil("2024-01-31T12:30:00Z").toISOString(), "2024-02-29T12:30:00.000Z");
  assert.equal(subscriptionPaidUntil("2025-01-31T12:30:00Z").toISOString(), "2025-02-28T12:30:00.000Z");
  assert.throws(() => subscriptionPaidUntil("invalid"));
});
