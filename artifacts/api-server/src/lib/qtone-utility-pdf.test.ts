import { test } from "node:test";
import assert from "node:assert/strict";
import { makeQtoneUtilityPdf } from "./qtone-utility-pdf";

test("Ejoheza PDF receipts identify collections rather than cashback or official account credit", () => {
  const source = makeQtoneUtilityPdf({
    brand: "MONETIX", language: "en",
    cashback: {
      amount: 20, state: "paid", mobileMoneyTransactionId: "SYNTHETIC-MOMO",
      recipientWalletConfirmed: true, rewardDestination: "ejoheza",
    },
    orderId: "synthetic-savings", date: "2026-11-27", serviceName: "Electricity", productName: "Prepaid power",
    maskedServiceAccount: "***0001", maskedPaymentPhone: "***0002",
    value: 1000, totalPaid: 1000, serviceCharge: 0, paymentReference: "SYNTHETIC",
    accountName: null, voucher: "123456", receiptNumber: null, units: null, unitsWorth: null,
  }).toString("ascii");
  assert.ok(source.includes("Ejoheza savings"));
  assert.ok(source.includes("received for savings collection"));
  assert.ok(source.includes("not confirmed official Ejoheza"));
  assert.ok(!source.includes("Cashback Mobile Money reference"));
});

test("Monetix receipts show cashback evidence without claiming a pending payout is paid", () => {
  const source = makeQtoneUtilityPdf({
    brand: "MONETIX", cashback: { amount: 2, state: "pending" },
    orderId: "test-monetix", date: "2026-11-21", serviceName: "Airtime", productName: "Airtime",
    maskedServiceAccount: "***0001", maskedPaymentPhone: "***0001",
    value: 100, totalPaid: 100, serviceCharge: 0, paymentReference: "TEST",
    accountName: null, voucher: null, receiptNumber: null, units: null, unitsWorth: null,
  }).toString("ascii");
  assert.ok(source.includes("MONETIX"));
  assert.ok(!source.includes("QTONE"));
  assert.ok(source.includes("2 RWF - being sent to Mobile Money"));
  const offset = Number(source.match(/startxref\n(\d+)/)?.[1]);
  assert.equal(source.slice(offset, offset + 4), "xref");
});

test("Monetix receipt PDFs default to clear Kinyarwanda labels", () => {
  const source = makeQtoneUtilityPdf({
    brand: "MONETIX", language: "rw",
    orderId: "test-rwanda", date: "2026-11-26", serviceName: "Electricity", productName: "Prepaid power",
    maskedServiceAccount: "***4321", maskedPaymentPhone: "***0137",
    value: 1200, totalPaid: 1200, serviceCharge: 0, paymentReference: "TEST-RW",
    accountName: null, voucher: "123456", receiptNumber: "EF-123", units: "5.2", unitsWorth: 1200,
  }).toString("ascii");
  for (const text of ["IKIMENYETSO CY'UBWISHYU", "YISHYUWE - SERIVISI YATANZWE", "Amafaranga yose yishyuwe", "Kode yuzuye ya serivisi"]) {
    assert.ok(source.includes(text), `missing Kinyarwanda receipt text: ${text}`);
  }
});

test("Rwanda BEPAY POCHI receipts show the five-digit reference and EJOHEZA partnership", () => {
  const source = makeQtoneUtilityPdf({
    brand: "BEPAY POCHI APP", language: "rw", businessReceiptNumber: "00042",
    orderId: "test-bepay-rwanda", date: "2026-11-26", serviceName: "Electricity", productName: "Prepaid power",
    maskedServiceAccount: "***4321", maskedPaymentPhone: "***0137",
    value: 1500, totalPaid: 1500, serviceCharge: 0, paymentReference: "TEST-RW",
    accountName: null, voucher: "123456", receiptNumber: "EF-123", units: "5.2", unitsWorth: 1500,
    ebmInvoice: { invoiceNumber: "EBM-123", signature: null, sdcId: null, mrc: null, tin: null, issuedAt: null, verificationUrl: null },
  }).toString("ascii");
  for (const text of ["BEPAY POCHI APP", "PARTNERSHIP WITH EJOHEZA", "00042", "EBM-123"]) {
    assert.ok(source.includes(text), `missing Rwanda receipt detail: ${text}`);
  }
});

test("Monetix receipts distinguish provider references from recipient-side confirmation", () => {
  const unverified = makeQtoneUtilityPdf({
    brand: "BEPAY POCHI APP", language: "rw",
    cashback: { amount: 100, state: "review" },
    orderId: "test-cashback", date: "2026-11-26", serviceName: "Airtime", productName: "Airtime",
    maskedServiceAccount: "***4321", maskedPaymentPhone: "***0137",
    value: 5000, totalPaid: 5000, serviceCharge: 0, paymentReference: "TEST-RW",
    accountName: null, voucher: null, receiptNumber: "EF-123", units: null, unitsWorth: null,
  }).toString("ascii");
  assert.ok(unverified.includes("100 RWF - biracyagenzurwa"));
  assert.ok(!unverified.includes("Cashback Mobile Money transaction reference"));
  assert.ok(!unverified.includes("Nomero ya Mobile Money y'amafaranga yasubijwe"));

  const providerConfirmed = makeQtoneUtilityPdf({
    brand: "BEPAY POCHI APP", language: "rw",
    cashback: {
      amount: 100, state: "review", providerDisbursementConfirmed: true,
      providerReference: "PROVIDER-UUID", destinationPhone: "*******0137",
    },
    orderId: "test-cashback-provider-confirmed", date: "2026-11-26", serviceName: "Airtime", productName: "Airtime",
    maskedServiceAccount: "***4321", maskedPaymentPhone: "***0137",
    value: 5000, totalPaid: 5000, serviceCharge: 0, paymentReference: "TEST-RW",
    accountName: null, voucher: null, receiptNumber: "EF-123", units: null, unitsWorth: null,
  }).toString("ascii");
  assert.ok(providerConfirmed.includes("100 RWF - utanga serivisi yemeje kohereza"));
  assert.ok(providerConfirmed.includes("PROVIDER-UUID"));
  assert.ok(providerConfirmed.includes("ntibyemejwe"));
  assert.ok(!providerConfirmed.includes("100 RWF - yoherejwe kuri Mobile Money"));

  const verified = makeQtoneUtilityPdf({
    brand: "BEPAY POCHI APP", language: "rw",
    cashback: {
      amount: 100, state: "paid", mobileMoneyTransactionId: "RW-MOMO-verified-123",
      recipientWalletConfirmed: true,
      destinationPhone: "*******0137",
    },
    orderId: "test-cashback-verified", date: "2026-11-26", serviceName: "Airtime", productName: "Airtime",
    maskedServiceAccount: "***4321", maskedPaymentPhone: "***0137",
    value: 5000, totalPaid: 5000, serviceCharge: 0, paymentReference: "TEST-RW",
    accountName: null, voucher: null, receiptNumber: "EF-123", units: null, unitsWorth: null,
  }).toString("ascii");
  assert.ok(verified.includes("RW-MOMO-verified-123"));
  assert.ok(verified.includes("Nomero yo koherezaho cashback: Mobile Money *******0137"));
  assert.ok(verified.includes("Kode y'ikorwa rya cashback muri Mobile Money"));
  assert.ok(verified.includes("100 RWF - byemejwe ko yageze kuri Mobile Money"));
  assert.ok(verified.includes("Yishyuwe na: Mobile Money ***0137"));
});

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
