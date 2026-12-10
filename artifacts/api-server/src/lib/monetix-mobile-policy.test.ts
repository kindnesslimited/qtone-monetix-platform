import assert from "node:assert/strict";
import test from "node:test";
import { monetixMobilePhone, monetixMobilePrice } from "./monetix-mobile-policy";
import { utilityCollectionStatus } from "./qtone-utility-rules";

test("mobile pass prices require an explicit whole TZS amount", () => {
  for (const value of ["", "0", "99", "1.5", "-100", "NaN", "1000001"]) {
    assert.equal(monetixMobilePrice(value), null);
  }
  assert.equal(monetixMobilePrice("1000"), 1000);
  assert.equal(monetixMobilePrice("100"), 100);
});

test("Tanzania phone normalization accepts local and international formats", () => {
  assert.equal(monetixMobilePhone("0712345678"), "255712345678");
  assert.equal(monetixMobilePhone("+255 712 345 678"), "255712345678");
  assert.equal(monetixMobilePhone("250788000000"), null);
  assert.equal(monetixMobilePhone("255512345678"), null);
});

test("access requires matching provider reference, currency, amount and confirmed status", () => {
  const body = { data: { transaction: { transaction_id: "mobile-pass-test", amount: "1000", currency: "TZS", status: "completed" } } };
  assert.equal(utilityCollectionStatus(body, "mobile-pass-test", 1000, "TZS"), "succeeded");
  assert.equal(utilityCollectionStatus(body, "other", 1000, "TZS"), null);
  assert.equal(utilityCollectionStatus(body, "mobile-pass-test", 100, "TZS"), null);
  assert.equal(utilityCollectionStatus(body, "mobile-pass-test", 1000, "RWF"), null);
  body.data.transaction.status = "pending";
  assert.equal(utilityCollectionStatus(body, "mobile-pass-test", 1000, "TZS"), "pending");
  body.data.transaction.status = "rejected";
  assert.equal(utilityCollectionStatus(body, "mobile-pass-test", 1000, "TZS"), "failed");
});
