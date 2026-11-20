import test from "node:test";
import assert from "node:assert/strict";
import { readEfasheEbmInvoice, efasheFiscalUrl } from "./qtone-electricity-invoice";
import { buildCompactQtoneReceiptLink, qtoneReceiptLinkSms } from "./qtone-utility-receipt-link";
import { gsmSmsLength } from "./qtone-utility-receipts";

const input = { origin: "https://qtone.info", appPath: "/utilities",
  orderId: "12345678-1234-4234-8234-123456789abc", token: "a".repeat(43) };
const voucher = "1234-5678-9012-3456-7890";
test("electricity SMS includes full token and secure PDF link within 150 GSM units", () => {
  for (const appPath of ["/utilities", "/qtone/utilities"]) {
    const link = buildCompactQtoneReceiptLink({ ...input, appPath })!;
    for (const amount of [100, 1000, 1_000_000, 10_000_000]) {
      const sms = qtoneReceiptLinkSms(link, { amount, voucher });
      assert.ok(sms, `SMS must fit for ${appPath} and ${amount}`);
      assert.ok(sms.smsMessage.includes(voucher));
      assert.ok(sms.smsMessage.includes(link));
      assert.ok(sms.smsCharacters <= 150);
      assert.ok(sms.smsMessage.length <= 150);
      assert.equal(gsmSmsLength(sms.smsMessage), sms.smsCharacters);
    }
  }
});
test("compact receipt ID round-trips without exposing the bearer in the request URL", () => {
  const link = new URL(buildCompactQtoneReceiptLink(input)!);
  assert.equal(link.hash, `#${input.token}`);
  assert.equal(link.search, "");
  assert.ok(!link.pathname.includes(input.token));
  assert.equal(Buffer.from(link.pathname.split("/").pop()!, "base64url").toString("hex"), input.orderId.replaceAll("-", ""));
  assert.equal(buildCompactQtoneReceiptLink({ ...input, token: "short" }), null);
  assert.equal(buildCompactQtoneReceiptLink({ ...input, origin: "http://qtone.info" }), null);
});
test("never silently drop or truncate an electricity token to fit SMS", () => {
  const link = buildCompactQtoneReceiptLink(input)!;
  assert.equal(qtoneReceiptLinkSms(link, { amount: 1000, voucher: null }), null);
  assert.equal(qtoneReceiptLinkSms(link, { amount: 1000, voucher: "1".repeat(200) }), null);
  assert.equal(qtoneReceiptLinkSms(link, { amount: 1000, voucher: "你好" }), null);
});
test("a long preview domain still sends the complete token with an honest receipt location", () => {
  const link = buildCompactQtoneReceiptLink({ ...input, origin: `https://${"x".repeat(60)}.replit.dev` })!;
  const sms = qtoneReceiptLinkSms(link, { amount: 1000, voucher })!;
  assert.ok(sms.smsMessage.includes(voucher));
  assert.ok(sms.smsMessage.includes("PDF: Utilities > My purchases."));
  assert.ok(sms.smsCharacters <= 150);
});
test("a supplier receipt or generic invoice reference is never mislabeled EBM", () => {
  assert.equal(readEfasheEbmInvoice({ invoice_ref: "RRA-TAX-123" }, { receiptNo: "REG-123", tin: "123456789" }), null);
  assert.equal(readEfasheEbmInvoice({ ebmInvoice: {} }, {}), null);
});
test("explicit supplier EBM details are retained and fiscal links are constrained", () => {
  const invoice = readEfasheEbmInvoice({ ebmInvoice: {
    invoiceNumber: "EBM-123", signature: "proof", sdcId: "SDC-1", mrc: "MRC-1", tin: "123456789",
    verificationUrl: "https://myrra.rra.gov.rw/invoice/123",
  } }, {});
  assert.equal(invoice?.invoiceNumber, "EBM-123");
  assert.equal(invoice?.signature, "proof");
  assert.equal(invoice?.verificationUrl, "https://myrra.rra.gov.rw/invoice/123");
  for (const url of ["javascript:alert(1)", "https://rra.gov.rw.evil.example/receipt", "http://127.0.0.1/",
    "https://sb-api.efashe.com/invoice?api_key=private", "https://user:pass@rra.gov.rw/invoice"]) {
    assert.equal(efasheFiscalUrl(url), null);
  }
});
