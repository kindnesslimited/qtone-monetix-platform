import { test } from "node:test";
import assert from "node:assert/strict";
import { makeQtoneUtilityPdf } from "./qtone-utility-pdf";

test("QTONE PDF receipt is a valid A4 PDF with verified payment and full token proof", () => {
  const pdf = makeQtoneUtilityPdf({
    orderId: "order-123", date: "03 Nov 2026", serviceName: "Electricity", productName: "Prepaid power",
    maskedServiceAccount: "*****4321", maskedPaymentPhone: "*******0137",
    value: 1000, totalPaid: 1000, serviceCharge: 0, paymentReference: "MC12345",
    accountName: "Amelie", voucher: "1234-5678-9012-3456-7890", receiptNumber: "EF-987",
    units: "5.2", unitsWorth: 1000,
  });
  const source = pdf.toString("ascii");
  assert.ok(source.startsWith("%PDF-1.4"));
  assert.ok(source.includes("/MediaBox [0 0 595 842]"));
  const xrefOffset = Number(source.match(/startxref\n(\d+)/)?.[1]);
  assert.equal(source.slice(xrefOffset, xrefOffset + 4), "xref");
  for (const text of ["PAID", "SERVICE DELIVERED", "1,000 RWF", "MC12345", "1234-5678-9012-3456-7890", "EF-987", "order-123"]) {
    assert.ok(source.includes(text), `missing receipt field: ${text}`);
  }
  assert.ok(source.endsWith("%%EOF\n"));
});

test("PDF receipt treats untrusted text as text and does not emit binary control bytes", () => {
  const pdf = makeQtoneUtilityPdf({
    orderId: "order-456", date: "today", serviceName: "Service (one)", productName: "X\\Y",
    maskedServiceAccount: "***", maskedPaymentPhone: "***",
    value: 1, totalPaid: 1, serviceCharge: 0, paymentReference: "A)",
    accountName: null, voucher: null, receiptNumber: null, units: null, unitsWorth: null,
  });
  assert.ok(pdf.toString("ascii").includes("Service \\(one\\)"));
  assert.ok(pdf.toString("ascii").includes("X\\\\Y"));
  assert.ok(![...pdf].some(byte => byte < 0x09 || (byte > 0x0d && byte < 0x20)));
});

test("long supplier vouchers remain complete and paginate instead of being cut off", () => {
  const voucher = "Z".repeat(6000);
  const source = makeQtoneUtilityPdf({
    orderId: "order-789", date: "today", serviceName: "Electricity", productName: "Power",
    maskedServiceAccount: "***", maskedPaymentPhone: "***",
    value: 1, totalPaid: 1, serviceCharge: 0, paymentReference: "REF",
    accountName: null, voucher, receiptNumber: null, units: null, unitsWorth: null,
  }).toString("ascii");
  assert.match(source, /\/Count [2-9]/);
  assert.equal([...source].filter(character => character === "Z").length, voucher.length);
});
