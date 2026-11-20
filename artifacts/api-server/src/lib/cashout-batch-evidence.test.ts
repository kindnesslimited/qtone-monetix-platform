import assert from "node:assert/strict";
import test from "node:test";
import { batchEvidence, type BatchSnapshot } from "./cashout-batch-evidence";

// In-memory evidence validation only: no payment calls and no database writes.
const snapshot: BatchSnapshot = {
  payer: "250700000001", debitKey: "batch-debit", total: 100,
  credits: [
    { requestId: "a", amountMinor: 60, payee: "250700000002", key: "creator-a-credit" },
    { requestId: "b", amountMinor: 40, payee: "250700000003", key: "creator-b-credit" },
  ],
};
const debit = { id: "debit-reference", idempotency_key: "batch-debit", amount: 100, currency: "RWF", transaction_type: "debit", payer_identifier: snapshot.payer, status: "success" };
const credit = { id: "credit-a-reference", idempotency_key: "creator-a-credit", amount: 60, currency: "RWF", transaction_type: "credit", payee_identifier: snapshot.credits[0].payee, status: "success" };
test("each credit requires its own correlated provider evidence", () => {
  const result = batchEvidence(snapshot, [{ data: { debit, credits: [credit], settlement_status: "paid" } }]);
  assert.equal(result.debit.state, "paid");
  assert.equal(result.credits[0].state, "paid");
  assert.equal(result.credits[1].state, "unknown");
});
test("aggregate settlement success never proves creator payment", () => {
  assert.ok(batchEvidence(snapshot, [{ data: { debit, settlement_status: "paid" } }]).credits.every(item => item.state === "unknown"));
});
test("incorrect currency, amount, payer or payee is rejected", () => {
  for (const altered of [
    { ...credit, currency: "TZS" }, { ...credit, amount: 59 },
    { ...credit, payee_identifier: "250700000099" }, { ...credit, transaction_type: "debit" },
  ]) assert.equal(batchEvidence(snapshot, [altered]).credits[0].state, "unknown");
  assert.equal(batchEvidence(snapshot, [{ ...debit, payer_identifier: "250700000099" }]).debit.state, "unknown");
});
test("a different key cannot settle an identically valued credit", () => {
  assert.equal(batchEvidence(snapshot, [{ ...credit, idempotency_key: "unrelated-credit" }]).credits[0].state, "unknown");
});
test("explicit wrapper keys correlate nested provider transactions", () => {
  const { idempotency_key, ...transaction } = credit;
  assert.equal(batchEvidence(snapshot, [{ idempotency_key, transaction }]).credits[0].reference, credit.id);
});
test("known individual references support documented transaction-detail responses", () => {
  const known: BatchSnapshot = { ...snapshot, debitReference: debit.id, credits: snapshot.credits.map((item, i) => ({ ...item, reference: i === 0 ? credit.id : null })) };
  const { idempotency_key, ...transaction } = credit;
  assert.equal(batchEvidence(known, [{ data: transaction }]).credits[0].state, "paid");
});
test("a saved credit reference cannot be replaced by another transaction using the key", () => {
  const known: BatchSnapshot = { ...snapshot, credits: snapshot.credits.map((item, i) => ({ ...item, reference: i === 0 ? "original-reference" : null })) };
  assert.equal(batchEvidence(known, [credit]).credits[0].state, "unknown");
});
test("conflicting terminal evidence remains unresolved", () => {
  assert.equal(batchEvidence(snapshot, [credit, { ...credit, status: "failed" }]).credits[0].state, "unknown");
});
test("positive or invalid fees require review", () => {
  for (const value of [1, "1.5", "unknown"]) assert.equal(batchEvidence(snapshot, [{ fee_amount: value }]).hasFee, true);
  assert.equal(batchEvidence(snapshot, [{ fee_amount: "0", charge_percent: 0 }]).hasFee, false);
});
test("missing or ambiguous credit IDs do not yield a settlement reference", () => {
  assert.equal(batchEvidence(snapshot, [{ ...credit, id: undefined }]).credits[0].reference, null);
  assert.equal(batchEvidence(snapshot, [credit, { ...credit, id: "different-reference" }]).credits[0].reference, null);
});
test("pending and failed debit evidence stay distinct from paid", () => {
  assert.equal(batchEvidence(snapshot, [{ ...debit, status: "pending" }]).debit.state, "pending");
  assert.equal(batchEvidence(snapshot, [{ ...debit, status: "failed" }]).debit.state, "failed");
});
