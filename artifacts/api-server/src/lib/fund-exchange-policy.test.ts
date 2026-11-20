import test from "node:test";
import assert from "node:assert/strict";
import { currencyDigits, exchangeAmount, canApproveExchange, canCompleteExchange } from "./fund-exchange-policy";
import { paypalNetMinor, validPaypalOrder, completedPaypalCapture, type PaypalOrder } from "./monetix-paypal-policy";

test("USD cents convert to whole RWF, not a 100x larger balance", () => {
  assert.equal(exchangeAmount(10000, 0, "USD", "RWF", "1478.505259000000"), 147850);
  assert.equal(currencyDigits("RWF"), 0);
  assert.equal(currencyDigits("EUR"), 2);
  assert.equal(currencyDigits("TZS"), 0);
  assert.equal(exchangeAmount(100, 0, "EUR", "TZS", "2800.000000000000"), 2800);
  assert.equal(exchangeAmount(500, 0, "TZS", "EUR", "0.000400000000", 0, 2), 20);
});
test("fees are included in the source debit, never added invisibly", () => {
  assert.equal(exchangeAmount(10000, 100, "USD", "RWF", "1500.000000000000"), 148500);
});
test("fractional local units round down with exact integer arithmetic", () => {
  assert.equal(exchangeAmount(2, 0, "USD", "EUR", "0.893426000000"), 1);
  assert.throws(() => exchangeAmount(1, 0, "USD", "EUR", "0.893426000000"));
});
test("invalid, unsafe, same-currency or fully consumed amounts are rejected", () => {
  for (const [source, fee] of [[0, 0], [-1, 0], [2.5, 0], [100, 100], [100, -1], [Number.MAX_SAFE_INTEGER + 1, 0]]) {
    assert.throws(() => exchangeAmount(source, fee, "USD", "RWF", "1500.000000000000"));
  }
  assert.throws(() => exchangeAmount(100, 0, "USD", "USD", "1.000000000000"));
  assert.throws(() => exchangeAmount(100, 0, "USD", "RWF", "NaN"));
});
test("only an unexpired requested quote can be approved", () => {
  const now = new Date("2026-11-04T10:00:00Z");
  assert.equal(canApproveExchange("requested", new Date("2026-11-04T10:01:00Z"), now), true);
  assert.equal(canApproveExchange("requested", now, now), false);
  assert.equal(canApproveExchange("completed", new Date("2026-11-04T10:01:00Z"), now), false);
});
test("manual payout requires approval, proof and at least the creator's promised amount", () => {
  assert.equal(canCompleteExchange("creator", "approved", 1000, 999, true), false);
  assert.equal(canCompleteExchange("creator", "requested", 1000, 1000, true), false);
  assert.equal(canCompleteExchange("creator", "approved", 1000, 1000, false), false);
  assert.equal(canCompleteExchange("creator", "approved", 1000, 1000, true), true);
  assert.equal(canCompleteExchange("creator", "approved", 1000, 1001, true), true);
  assert.equal(canCompleteExchange("pool", "approved", 1000, 999, true), true);
  assert.equal(canCompleteExchange("pool", "completed", 1000, 1000, true), false);
});
test("PayPal fee/net evidence must reconcile exactly in EUR", () => {
  const capture = { id: "CAPTURE12345", status: "COMPLETED", amount: { currency_code: "EUR", value: "0.50" },
    seller_receivable_breakdown: { net_amount: { currency_code: "EUR", value: "0.15" }, paypal_fee: { currency_code: "EUR", value: "0.35" } } };
  assert.equal(paypalNetMinor(capture, 50), 15);
  assert.equal(paypalNetMinor(capture, 100), null);
  assert.equal(paypalNetMinor({ ...capture, seller_receivable_breakdown: undefined }, 50), null);
  capture.seller_receivable_breakdown.net_amount.currency_code = "USD";
  assert.equal(paypalNetMinor(capture, 50), null);
});
test("new 50-cent PayPal orders preserve legacy 1-euro recovery without accepting underpayment", () => {
  const order: PaypalOrder = { id: "ORDER123456", intent: "CAPTURE", status: "COMPLETED", purchase_units: [{
    reference_id: "pass", invoice_id: "pass", custom_id: "monetix:pass", amount: { currency_code: "EUR", value: "0.50" },
    payments: { captures: [{ id: "CAPTURE123", status: "COMPLETED", amount: { currency_code: "EUR", value: "0.50" } }] },
  }] };
  assert.equal(validPaypalOrder(order, "pass", order.id, 50), true);
  assert.equal(validPaypalOrder(order, "pass", order.id, 100), false);
  assert.ok(completedPaypalCapture(order, 50));
  assert.equal(completedPaypalCapture(order, 100), null);
});
