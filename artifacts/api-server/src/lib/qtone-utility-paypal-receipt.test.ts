import { test } from "node:test";
import assert from "node:assert/strict";
import { makeQtoneUtilityPdf } from "./qtone-utility-pdf";

test("PayPal PDF distinguishes captured USD from the RWF service value", () => {
  const pdf = makeQtoneUtilityPdf({
    orderId: "receipt-fixture", date: "2026-11-04", serviceName: "Airtime", productName: "Airtime",
    maskedServiceAccount: "***123", maskedPaymentPhone: "***456", value: 1000, totalPaid: 1000,
    serviceCharge: 0, paypalAmountMinor: 68, paymentReference: "paypal:fixture",
    accountName: null, voucher: null, receiptNumber: null, units: null, unitsWorth: null,
  }).toString("latin1");
  assert.ok(pdf.startsWith("%PDF"));
  assert.ok(pdf.includes("USD 0.68"));
  assert.ok(pdf.includes("Local service total"));
  assert.ok(!pdf.includes("Mobile Money"));
});
