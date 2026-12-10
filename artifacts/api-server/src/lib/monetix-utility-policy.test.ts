import { test } from "node:test";
import assert from "node:assert/strict";
import {
  monetixCashbackState, monetixCustomerCashbackEvidence, monetixUtilityCredits,
  utilitySplitCreditsConfirmed,
} from "./monetix-utility-policy";
import { defaultCompanyPolicy, utilityPaymentCredits } from "./company-policy-model";

const payer = "250780000001", collection = "250790000002";
test("Monetix utility payments allocate 2% cashback and 98% collection", () => {
  const credits = monetixUtilityCredits(1000, payer, collection);
  assert.deepEqual(credits.map(c => [c.beneficiary, c.phone, c.amount]), [
    ["cashback", payer, 20], ["main", collection, 980],
  ]);
  assert.equal(credits[0].typeId, 2);
  assert.equal(credits[1].typeId, 1);
});
test("whole-RWF rounding never loses or creates funds", () => {
  for (const amount of [50, 99, 100, 101, 1500, 99999, 2_000_000_000]) {
    const credits = monetixUtilityCredits(amount, payer, collection);
    assert.equal(credits[0].amount, Math.floor(amount / 50));
    assert.equal(credits.reduce((sum, c) => sum + c.amount, 0), amount);
    assert.ok(credits.every(c => Number.isSafeInteger(c.amount) && c.amount > 0));
  }
});
test("Mobile Money transfer status alone never proves cashback reached the customer's wallet", () => {
  assert.equal(monetixCashbackState("succeeded", null), "review");
  assert.equal(monetixCashbackState("succeeded", "   "), "review");
  assert.equal(monetixCashbackState("pending", null), "pending");
  assert.equal(monetixCashbackState("failed", null), "review");
  assert.equal(monetixCashbackState("succeeded", "REAL-MOMO-TXN-ID"), "review");
  assert.equal(monetixCashbackState("succeeded", "REAL-MOMO-TXN-ID", true), "paid");
  assert.equal(monetixCashbackState("pending", "STALE-REFERENCE"), "review");
  assert.equal(monetixCashbackState("failed", "STALE-REFERENCE"), "review");
});
test("customer evidence separates provider-confirmed disbursement from wallet receipt", () => {
  const providerOnly = {
    amount: 2, collectionAmount: 98, state: "review" as const,
    providerTransferState: "succeeded" as const,
    providerDisbursementConfirmed: true, providerTransferReference: "MT-provider-transfer-ref",
  };
  assert.deepEqual(monetixCustomerCashbackEvidence(providerOnly), {
    amount: 2, collectionAmount: 98, state: "review", reference: null,
    providerReference: "MT-provider-transfer-ref", providerDisbursementConfirmed: true,
    recipientWalletConfirmed: false,
  });
  assert.deepEqual(monetixCustomerCashbackEvidence({
    amount: 2, collectionAmount: 98, state: "paid", mobileMoneyTransactionId: "REAL-MOMO-TXN-ID",
    providerTransferState: "succeeded",
  }), {
    amount: 2, collectionAmount: 98, state: "review", reference: null,
    providerReference: null, providerDisbursementConfirmed: false,
    recipientWalletConfirmed: false,
  });
  assert.deepEqual(monetixCustomerCashbackEvidence({
    amount: 2, collectionAmount: 98, state: "paid", mobileMoneyTransactionId: "REAL-MOMO-TXN-ID",
    providerTransferState: "succeeded", providerTransferReference: "PROVIDER-REF",
    providerDisbursementConfirmed: true, recipientWalletConfirmed: true,
  }), {
    amount: 2, collectionAmount: 98, state: "paid", reference: "REAL-MOMO-TXN-ID",
    providerReference: "PROVIDER-REF", providerDisbursementConfirmed: true,
    recipientWalletConfirmed: true,
  });
  assert.deepEqual(monetixCustomerCashbackEvidence({
    amount: 2, collectionAmount: 98, state: "paid", mobileMoneyTransactionId: "UNVERIFIED-REFERENCE",
  }), {
    amount: 2, collectionAmount: 98, state: "review", reference: null,
    providerReference: null, providerDisbursementConfirmed: false,
    recipientWalletConfirmed: false,
  });
});
test("a receipt requires a separate exact provider-confirmed transfer for every split credit", () => {
  const expected = [
    { beneficiary: "cashback", phone: payer, amount: 20, typeId: 2 as const },
    { beneficiary: "main", phone: collection, amount: 980, typeId: 1 as const },
  ];
  const confirmed = expected.map((credit, index) => ({
    ...credit, state: "succeeded", providerReference: `PROVIDER-REF-${index}`,
    providerDisbursementConfirmed: true, recipientWalletConfirmed: credit.typeId === 2,
  }));
  assert.equal(utilitySplitCreditsConfirmed(expected, confirmed), true);
  assert.equal(utilitySplitCreditsConfirmed(expected, confirmed.map(credit =>
    credit.typeId === 2 ? { ...credit, recipientWalletConfirmed: false } : credit)), true);
  assert.equal(utilitySplitCreditsConfirmed(expected,
    confirmed.map(({ providerDisbursementConfirmed: _providerDisbursementConfirmed, ...proof }) => proof)), false);
  assert.equal(utilitySplitCreditsConfirmed(expected, [confirmed[0]]), false);
  assert.equal(utilitySplitCreditsConfirmed(expected, [
    confirmed[0], { ...confirmed[1], state: "pending" },
  ]), false);
  assert.equal(utilitySplitCreditsConfirmed(expected, [
    confirmed[0], { ...confirmed[1], providerReference: null },
  ]), false);
  assert.equal(utilitySplitCreditsConfirmed(expected, [
    confirmed[0], { ...confirmed[1], phone: payer },
  ]), false);
  assert.equal(utilitySplitCreditsConfirmed(expected, [
    confirmed[0], { ...confirmed[1], providerDisbursementConfirmed: false },
  ]), false);
});
test("invalid amounts and non-Rwanda destinations fail before charging", () => {
  for (const amount of [0, -1, 49, 50.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => monetixUtilityCredits(amount, payer, collection));
  }
  assert.throws(() => monetixUtilityCredits(100, "255700000000", collection));
  assert.throws(() => monetixUtilityCredits(100, payer, ""));
});
test("QTONE keeps its existing 1% airtime cashback and company allocations", () => {
  const config = defaultCompanyPolicy();
  config.accounts = { siga: collection, besoft: collection, creator: collection, main: collection };
  const credits = utilityPaymentCredits(config, 1000, payer);
  assert.equal(credits.find(c => c.beneficiary === "cashback")?.amount, 10);
  assert.ok(credits.some(c => c.beneficiary === "creator"));
  assert.equal(credits.reduce((sum, c) => sum + c.amount, 0), 1000);
});
