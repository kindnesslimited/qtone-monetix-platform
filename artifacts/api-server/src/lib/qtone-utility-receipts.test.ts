import { test } from "node:test";
import assert from "node:assert/strict";
import { gsmSmsLength, utilityReceiptMessage, utilityDeliveryRecoveryAllowed, utilityReceiptAvailable, receiptSmsState } from "./qtone-utility-receipts";
const purchase = {
  orderId: "test-order", verticalId: "electricity", serviceName: "Electricity", amount: 1000,
  createdAt: new Date("2026-11-03T00:00:00Z"),
  receipt: { voucher: "1234-5678-9012-3456-7890", receiptNumber: "SUPPLIER-123", units: "5.2" },
};
test("electricity receipt preserves complete token, reference, amount and date in one SMS", () => {
  const result = utilityReceiptMessage(purchase);
  assert.ok(result.smsMessage);
  for (const value of ["1000 RWF", purchase.receipt.voucher, "SUPPLIER-123", "2026-11-03", "Units: 5.2"]) {
    assert.ok(result.smsMessage.includes(value));
  }
  assert.ok(result.smsCharacters! <= 160);
});
test("long proof is kept intact for copying, never silently truncated into SMS", () => {
  const result = utilityReceiptMessage({ ...purchase, receipt: { ...purchase.receipt, receiptNumber: "X".repeat(180) } });
  assert.equal(result.smsMessage, null);
  assert.ok(result.fullMessage.includes("X".repeat(180)));
  assert.ok(result.fullMessage.includes(purchase.receipt.voucher));
});
test("SMS size accounts for GSM extensions and rejects a Unicode single-SMS claim", () => {
  assert.equal(gsmSmsLength("a".repeat(160)), 160);
  assert.equal(gsmSmsLength("^{}[]\\~|€"), 18);
  assert.equal(gsmSmsLength("你好"), null);
  assert.equal(utilityReceiptMessage({ ...purchase, receipt: { ...purchase.receipt, voucher: "你好" } }).smsMessage, null);
});
test("receipt without a provider reference retains the full order reference", () => {
  const result = utilityReceiptMessage({ ...purchase, receipt: { voucher: null, receiptNumber: null, units: null } });
  assert.ok(result.fullMessage.includes("Ref: test-order"));
});
test("a service charge remains visible as part of the actual paid total", () => {
  const result = utilityReceiptMessage({ ...purchase, totalAmount: 1160 });
  assert.ok(result.fullMessage.includes("Total paid: 1160 RWF"));
  assert.ok(result.fullMessage.includes("Electricity 1000 RWF"));
});
test("delivery recovery only checks paid in-progress or already-attempted supplier requests", () => {
  assert.equal(utilityDeliveryRecoveryAllowed({ paymentStatus: "succeeded", status: "fulfilling", executionStarted: false }), true);
  assert.equal(utilityDeliveryRecoveryAllowed({ paymentStatus: "succeeded", status: "delivery_failed", executionStarted: true }), true);
  assert.equal(utilityDeliveryRecoveryAllowed({ paymentStatus: "succeeded", status: "delivery_failed", executionStarted: false }), false);
  for (const paymentStatus of ["pending", "review", "failed"]) {
    assert.equal(utilityDeliveryRecoveryAllowed({ paymentStatus, status: "delivery_failed", executionStarted: true }), false);
    assert.equal(utilityDeliveryRecoveryAllowed({ paymentStatus, status: "fulfilling", executionStarted: false }), false);
  }
  for (const status of ["delivered", "payment_failed", "payment_pending", "quoted"]) {
    assert.equal(utilityDeliveryRecoveryAllowed({ paymentStatus: "succeeded", status, executionStarted: true }), false);
  }
});
test("receipt proof requires payment and delivery confirmation even if an order label says delivered", () => {
  const delivered = { status: "delivered", paymentStatus: "succeeded", deliveryStatus: "succeeded" };
  assert.equal(utilityReceiptAvailable(delivered), true);
  for (const paymentStatus of ["pending", "failed", "review"]) {
    assert.equal(utilityReceiptAvailable({ ...delivered, paymentStatus }), false);
  }
  for (const deliveryStatus of ["pending", "failed"]) {
    assert.equal(utilityReceiptAvailable({ ...delivered, deliveryStatus }), false);
  }
  assert.equal(utilityReceiptAvailable({ ...delivered, status: "fulfilling" }), false);
});
test("only a configured, single-SMS receipt can start a new SMS request", () => {
  assert.equal(receiptSmsState(undefined, true, true).smsAvailable, true);
  assert.equal(receiptSmsState(undefined, false, true).smsAvailable, false);
  assert.equal(receiptSmsState(undefined, true, false).smsAvailable, false);
});
test("submitted, sending and unknown messages cannot be resent regardless of age", () => {
  for (const status of ["submitted", "sending", "unknown"] as const) {
    assert.equal(receiptSmsState({ status, updatedAt: new Date(0) }, true, true).smsAvailable, false);
  }
});
test("definite SMS rejection can be retried deliberately only after cooldown", () => {
  const now = 200_000;
  assert.equal(receiptSmsState({ status: "failed", updatedAt: new Date(now - 1000) }, true, true, now).smsAvailable, false);
  assert.equal(receiptSmsState({ status: "failed", updatedAt: new Date(now - 60_001) }, true, true, now).smsAvailable, true);
});
