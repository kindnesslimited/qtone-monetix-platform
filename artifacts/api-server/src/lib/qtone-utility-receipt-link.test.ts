import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQtoneReceiptLink, qtoneReceiptLinkSms } from "./qtone-utility-receipt-link";

const data = {
  origin: "https://qtone.info",
  appPath: "/qtone/utilities",
  orderId: "123e4567-e89b-12d3-a456-426614174000",
  token: "a".repeat(43),
};
test("receipt link works on the verified QTONE origin without placing its secret in the request path", () => {
  const link = buildQtoneReceiptLink(data)!;
  assert.equal(new URL(link).origin, data.origin);
  assert.equal(new URL(link).pathname, "/qtone/utilities");
  assert.equal(new URL(link).searchParams.get("orderId"), data.orderId);
  assert.equal(new URL(link).search, `?orderId=${data.orderId}`);
  assert.equal(new URL(link).hash, `#receiptToken=${data.token}`);
  assert.equal(qtoneReceiptLinkSms(link)?.smsCharacters, `QTONE receipt: ${link}`.length);
  assert.ok((qtoneReceiptLinkSms(link)?.smsCharacters ?? 161) <= 160);
});
test("receipt link supports a standalone-root route and rejects untrusted origins or tokens", () => {
  assert.equal(new URL(buildQtoneReceiptLink({ ...data, origin: "https://qtone.info", appPath: "/utilities" })!).pathname, "/utilities");
  assert.equal(buildQtoneReceiptLink({ ...data, origin: "http://qtone.info" }), null);
  assert.equal(buildQtoneReceiptLink({ ...data, appPath: "/other-route" }), null);
  assert.equal(buildQtoneReceiptLink({ ...data, token: "short" }), null);
  assert.equal(buildQtoneReceiptLink({ ...data, origin: "https://other.example" })?.startsWith("https://other.example/"), true);
  assert.equal(qtoneReceiptLinkSms(`https://${"a".repeat(200)}`), null);
});
