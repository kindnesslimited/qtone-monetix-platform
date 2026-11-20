import { test } from "node:test";
import assert from "node:assert/strict";
import { completedPaypalCapture, paypalApprovalUrl, validPaypalOrder, type PaypalOrder } from "./monetix-paypal-policy";

const order: PaypalOrder = {
  id: "ORDER123456", status: "COMPLETED", intent: "CAPTURE",
  purchase_units: [{
    reference_id: "pass-id", custom_id: "monetix:pass-id", invoice_id: "pass-id",
    amount: { currency_code: "EUR", value: "1.00" },
    payments: { captures: [{ id: "CAPTURE123", status: "COMPLETED", amount: { currency_code: "EUR", value: "1.00" } }] },
  }],
};
test("PayPal access requires the exact server-priced order and account-owned pass", () => {
  assert.equal(validPaypalOrder(order, "pass-id", order.id), true);
  for (const patch of [
    { id: "OTHER123456" }, { intent: "AUTHORIZE" }, { purchase_units: [] },
    { purchase_units: [{ ...order.purchase_units![0], custom_id: "monetix:another-pass" }] },
    { purchase_units: [{ ...order.purchase_units![0], amount: { currency_code: "USD", value: "1.00" } }] },
    { purchase_units: [{ ...order.purchase_units![0], amount: { currency_code: "EUR", value: "0.01" } }] },
  ]) assert.equal(validPaypalOrder({ ...order, ...patch }, "pass-id", order.id), false);
});
test("approval, pending captures, multiple captures and refunds never qualify as payment", () => {
  assert.equal(completedPaypalCapture(order)?.id, "CAPTURE123");
  assert.equal(completedPaypalCapture({ ...order, status: "APPROVED" }), null);
  for (const status of ["PENDING", "REFUNDED", "DECLINED", "REVERSED"]) {
    const changed = structuredClone(order);
    changed.purchase_units![0].payments!.captures![0].status = status;
    assert.equal(completedPaypalCapture(changed), null);
  }
  const multiple = structuredClone(order);
  multiple.purchase_units![0].payments!.captures!.push(multiple.purchase_units![0].payments!.captures![0]);
  assert.equal(completedPaypalCapture(multiple), null);
});
test("PayPal approval redirects reject lookalike hosts and insecure URLs", () => {
  assert.equal(paypalApprovalUrl({ ...order, links: [{ rel: "payer-action", href: "https://www.paypal.com/checkoutnow?token=ORDER123456" }] }),
    "https://www.paypal.com/checkoutnow?token=ORDER123456");
  for (const href of ["https://www.paypal.com.evil.test/", "http://www.paypal.com/", "javascript:alert(1)"]) {
    assert.throws(() => paypalApprovalUrl({ ...order, links: [{ rel: "approve", href }] }));
  }
});
