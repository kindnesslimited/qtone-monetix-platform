import assert from "node:assert/strict";
import test from "node:test";
import { collectionEvidence, collectionRequest, type CollectionRoute } from "./besoft-collection-rules";

const route: CollectionRoute = {
  key: "utility-test", amount: 1000, country: "RW", currency: "RWF",
  payer: "250780000001", payee: "250780000002",
  method: "mtn_momo_collection", creditMethod: "mtn_momo_disbursement",
};
function response() {
  return { data: {
    id: "debit-1", amount: 1000, currency: "RWF", status: "success", payer_identifier: route.payer,
    metadata: { fee_amount: 0, credits: [{
      ...collectionRequest(route).credits[0], transaction_id: "credit-1", status: "success",
    }] },
  } };
}
test("one debit and one explicit full-value credit with distinct stable keys", () => {
  const request = collectionRequest(route);
  assert.equal(request.debit.amount, 1000);
  assert.equal(request.credits[0].amount, 1000);
  assert.equal(request.credits[0].payee_identifier, route.payee);
  assert.notEqual(request.debit.idempotency_key, request.credits[0].idempotency_key);
  assert.equal(collectionEvidence(response(), route, "debit-1").status, "succeeded");
});
test("airtime splits one debit across separate cashback, partner and collection credits", () => {
  const split: CollectionRoute = {
    ...route,
    credits: [
      { beneficiary: "cashback", payee: route.payer, amount: 10, description: "QTONE Airtime cashback" },
      { beneficiary: "siga", payee: "250780000003", amount: 10, description: "QTONE SIGA share" },
      { beneficiary: "besoft", payee: "250780000004", amount: 10, description: "QTONE BESOFT share" },
      { beneficiary: "main", payee: route.payee, amount: 970, description: "QTONE collection" },
    ],
  };
  const request = collectionRequest(split);
  assert.equal(request.credits.reduce((sum, row) => sum + row.amount, 0), 1000);
  assert.equal(new Set(request.credits.map(row => row.idempotency_key)).size, 4);
  const responseBody = {
    data: {
      id: "debit-1", amount: 1000, currency: "RWF", status: "success", payer_identifier: route.payer,
      metadata: { fee_amount: 0, credits: request.credits.map((credit, index) => ({
        ...credit, transaction_id: `credit-${index}`, status: "success",
      })) },
    },
  };
  const evidence = collectionEvidence(responseBody, split, "debit-1");
  assert.equal(evidence.status, "succeeded");
  assert.equal(evidence.creditStatus, "succeeded");
  assert.equal(evidence.creditEvidence.length, 4);
});
test("multi-credit collection rejects an allocation total that differs from the debit", () => {
  assert.throws(() => collectionRequest({ ...route, credits: [
    { beneficiary: "cashback", payee: route.payer, amount: 10, description: "cashback" },
    { beneficiary: "main", payee: route.payee, amount: 980, description: "collection" },
  ] }));
});
test("Tanzania gets matching collection and disbursement routes", () => {
  const request = collectionRequest({ ...route, country: "TZ", currency: "TZS",
    payer: "255740000001", payee: "255740000002", method: "azam_pay_collection", creditMethod: "azam_pay_disbursement" });
  assert.equal(request.credits[0].payment_method, "azam_pay_disbursement");
  assert.equal(request.credits[0].currency, "TZS");
});
test("invalid account, currency, amount or route is rejected before any charge", () => {
  for (const change of [{ payee: "" }, { amount: 0 }, { amount: 1.5 }, { currency: "TZS" as const },
    { payee: "255740000002" }, { creditMethod: "azam_pay_disbursement" }]) {
    assert.throws(() => collectionRequest({ ...route, ...change }));
  }
});
test("debit success alone never proves receiving-account settlement", () => {
  const value = response();
  value.data.metadata.credits = [];
  assert.equal(collectionEvidence(value, route, "debit-1").status, "pending");
});
test("pending or failed credits keep a confirmed debit for reconciliation", () => {
  for (const state of ["pending", "failed"]) {
    const value = response(); value.data.metadata.credits[0].status = state;
    const evidence = collectionEvidence(value, route, "debit-1");
    assert.equal(evidence.status, "pending");
    assert.equal(evidence.debitStatus, "succeeded");
  }
});
test("wrong receiving account, amount, reference, fee or key cannot prove payment", () => {
  for (const change of [{ payee_identifier: "250780000099" }, { amount: 999 },
    { currency: "TZS" }, { country: "TZ" }, { idempotency_key: "other" },
    { transaction_id: "" }, { payment_method: "azam_pay_disbursement" }]) {
    const value = response(); Object.assign(value.data.metadata.credits[0], change);
    assert.equal(collectionEvidence(value, route, "debit-1").status, "pending");
  }
  const fee = response(); fee.data.metadata.fee_amount = 15;
  assert.equal(collectionEvidence(fee, route, "debit-1").status, "pending");
  assert.equal(collectionEvidence(response(), route, "wrong-id").status, "pending");
  const payer = response(); payer.data.payer_identifier = "250780000099";
  assert.equal(collectionEvidence(payer, route, "debit-1").status, "pending");
});
test("a definitive failed debit releases nothing; contradictory evidence stays pending", () => {
  const value = response(); value.data.status = "failed";
  value.data.metadata.credits[0].status = "pending";
  assert.equal(collectionEvidence(value, route, "debit-1").status, "failed");
  value.data.metadata.credits[0].status = "success";
  assert.equal(collectionEvidence(value, route, "debit-1").status, "pending");
});

test("individual credit GET must match and succeed even when debit metadata says success", () => {
  const credit = { data: {
    id: "credit-1", transaction_type: "credit", status: "success", amount: 1000, currency: "RWF",
    payment_method: route.creditMethod, payee_identifier: route.payee,
  } };
  const check = (body: unknown) => collectionEvidence(response(), route, "debit-1", new Map([["credit-1", body]]));
  assert.equal(check(credit).creditStatus, "succeeded");
  assert.equal(collectionEvidence(response(), route, "debit-1", new Map()).creditStatus, "pending");
  for (const status of ["pending", "failed", "reversed", "expired"]) {
    assert.notEqual(check({ data: { ...credit.data, status } }).creditStatus, "succeeded");
  }
  for (const patch of [{ id: "other" }, { transaction_type: "debit" }, { amount: 999 },
    { payee_identifier: "250780000099" }, { currency: "TZS" }, { payment_method: "azam_pay_disbursement" }]) {
    assert.equal(check({ data: { ...credit.data, ...patch } }).creditStatus, "pending");
  }
});
