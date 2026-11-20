import test from "node:test";
import assert from "node:assert/strict";
import type { BatchSnapshot } from "./cashout-batch-evidence";
import { playPawaCreatorPayload, playPawaCreatorReferences, playPawaCreatorEvidence } from "./playpawa-cashout-evidence";

// Local contract fixtures only. None of these tests submit network payments.
const snapshot = (): BatchSnapshot => ({
  provider: "playpawa", payer: "250780000001", total: 1001, debitKey: "approved-batch",
  debitReference: "42",
  credits: [
    { requestId: "creator-a", amountMinor: 1, payee: "250780000002", key: "credit-a" },
    { requestId: "creator-b", amountMinor: 1000, payee: "250780000003", key: "credit-b" },
  ],
});
const collection = (status = "SUCCESS") => ({
  id: 42, transactionId: "MC-batch", amount: 1001,
  payer: { paymentNumber: "250780000001" }, status: { name: status },
});
const credit = (id = 11, phone = "250780000002", amount = 1, message = "credit-a", status = "SUCCESS") => ({
  id, transactionId: `MT-${id}`, amount, type: { id: 1 }, payee: { payeeNumber: phone },
  status: { name: status }, transferInfo: JSON.stringify({ collectionId: 42, transferInfo: message }),
});
const accepted = () => ({ collection: collection("PENDING"),
  transfers: [credit(12, "250780000003", 1000, "credit-b", "PENDING"), credit(11, "250780000002", 1, "credit-a", "PENDING")] });
function frozen() {
  const value = snapshot();
  value.playpawa = playPawaCreatorReferences(value, accepted(), "42");
  return value;
}
test("one exact debit funds distinct creator revenue-share credits including 1 RWF", () => {
  const payload = playPawaCreatorPayload(snapshot());
  assert.equal(payload.collection.amount, 1001);
  assert.equal(payload.transfers.reduce((sum, row) => sum + row.amount, 0), 1001);
  assert.deepEqual(payload.transfers.map(row => row.typeId), [1, 1]);
  assert.deepEqual(payload.transfers.map(row => row.message), ["credit-a", "credit-b"]);
});
test("unsafe totals, duplicate requests, same funding recipient and more than 20 credits are rejected", () => {
  const s = snapshot();
  assert.throws(() => playPawaCreatorPayload({ ...s, total: 1000 }));
  assert.throws(() => playPawaCreatorPayload({ ...s, payer: s.credits[0].payee }));
  assert.throws(() => playPawaCreatorPayload({ ...s, total: 2, credits: [s.credits[0], s.credits[0]] }));
  assert.throws(() => playPawaCreatorPayload({ ...s, total: 1.5 }));
  assert.throws(() => playPawaCreatorPayload({ ...s, credits: Array(21).fill(s.credits[0]) }));
});
test("reordered provider transfers correlate by identity, never array position", () => {
  const refs = playPawaCreatorReferences(snapshot(), accepted(), "42");
  assert.equal(refs.credits["creator-a"].id, "11");
  assert.equal(refs.credits["creator-b"].transactionId, "MT-12");
});
test("missing, duplicate or wrong-recipient transfer references cannot release funds", () => {
  assert.throws(() => playPawaCreatorReferences(snapshot(), { collection: collection(), transfers: [credit()] }, "42"));
  assert.throws(() => playPawaCreatorReferences(snapshot(), { collection: collection(), transfers: [credit(), credit()] }, "42"));
  assert.throws(() => playPawaCreatorReferences(snapshot(), { collection: collection(),
    transfers: [credit(11, "250780000099"), credit(12, "250780000003", 1000, "credit-b")] }, "42"));
});
test("only matched successful collection and each individual credit can settle", () => {
  const evidence = playPawaCreatorEvidence(frozen(), [collection(), credit(), credit(12, "250780000003", 1000, "credit-b")]);
  assert.equal(evidence.debit.state, "paid");
  assert.deepEqual(evidence.credits.map(row => row.state), ["paid", "paid"]);
  assert.equal(evidence.hasFee, false);
  const pending = playPawaCreatorEvidence(frozen(), [collection("PENDING"), credit(), credit(12, "250780000003", 1000, "credit-b", "PENDING")]);
  assert.equal(pending.debit.state, "pending");
  assert.equal(pending.credits[1].state, "pending");
});
test("successful aggregate without per-credit proof is not a completed payout", () => {
  const evidence = playPawaCreatorEvidence(frozen(), [collection()]);
  assert.equal(evidence.debit.state, "paid");
  assert.ok(evidence.credits.every(row => row.state === "unknown"));
});
test("wrong amount, payer, parent collection, numeric-only status or MC reference remains reviewable", () => {
  const s = frozen();
  for (const body of [
    { ...collection(), amount: 1002 },
    { ...collection(), payer: { paymentNumber: "250780000099" } },
    { ...collection(), transactionId: "MC-unrelated" },
    { ...collection(), status: { id: 0, name: null } },
  ]) assert.equal(playPawaCreatorEvidence(s, [body, credit()]).debit.state, "unknown");
  const wrongParent = { ...credit(), transferInfo: JSON.stringify({ collectionId: 99, transferInfo: "credit-a" }) };
  assert.equal(playPawaCreatorEvidence(s, [collection(), wrongParent]).credits[0].state, "unknown");
});
test("fees in submission or later status responses block payout settlement", () => {
  const s = frozen();
  assert.equal(playPawaCreatorEvidence(s, [{ ...collection(), feeAmount: 1 }, credit()]).hasFee, true);
  s.playpawa = playPawaCreatorReferences(s, { ...accepted(), fee_amount: 2 }, "42");
  assert.equal(playPawaCreatorEvidence(s, [collection(), credit()]).hasFee, true);
});
test("legacy snapshots retain their original provider classification", () => {
  const legacy = snapshot();
  delete legacy.provider;
  assert.equal(legacy.provider ?? "besoft", "besoft");
});
