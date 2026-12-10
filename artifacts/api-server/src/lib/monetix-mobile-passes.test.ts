import assert from "node:assert/strict";
import test from "node:test";
import { monetixMobileMoneyPassCollection, monetixMobileMoneyPassCollectionConfirmed } from "./monetix-mobile-passes";
import { playPawaCombinedRequest } from "./qtone-playpawa";

test("Rwanda Mobile Money pass collects and transfers the full approved amount to Monetix", () => {
  const request = monetixMobileMoneyPassCollection({
    payer: "250788123456", payee: "250788312998", amount: 100, passId: "d0627e3f-3d81-48c9-b1a0-f50ce9dc80d6",
  });
  assert.deepEqual(playPawaCombinedRequest(request), {
    collection: { phoneNumber: "250788123456", amount: 100, message: "MONETIX PASS D0627E3F" },
    transfers: [{ phoneNumber: "250788312998", typeId: 1, amount: 100, message: "MONETIX PASS D0627E3F" }],
  });
});

test("Rwanda Mobile Money access requires matching collection, amount and payer", () => {
  const body = {
    id: 42, transactionId: "MC-pass-100", amount: 100, status: { name: "SUCCESS" },
    payer: { paymentNumber: "250788123456" },
  };
  assert.equal(monetixMobileMoneyPassCollectionConfirmed(body, "42", 100, "250788123456"), true);
  assert.equal(monetixMobileMoneyPassCollectionConfirmed(body, "43", 100, "250788123456"), false);
  assert.equal(monetixMobileMoneyPassCollectionConfirmed(body, "42", 101, "250788123456"), false);
  assert.equal(monetixMobileMoneyPassCollectionConfirmed(body, "42", 100, "250788654321"), false);
  assert.equal(monetixMobileMoneyPassCollectionConfirmed({
    ...body, status: { name: "PENDING" },
  }, "42", 100, "250788123456"), false);
});
