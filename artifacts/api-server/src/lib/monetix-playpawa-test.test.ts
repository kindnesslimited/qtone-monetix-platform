import assert from "node:assert/strict";
import test from "node:test";
import { aggregateMonetixPlayPawaTestStatus } from "./monetix-playpawa-test";
import type { PlayPawaTransferEvidence } from "./qtone-playpawa";

const transfer = (
  state: PlayPawaTransferEvidence["state"],
  mobileMoneyTransactionId: string | null = null,
  providerDisbursementConfirmed = false,
): PlayPawaTransferEvidence => ({
  id: "123",
  transactionId: "provider-transfer",
  providerStatus: state,
  state,
  mobileMoneyTransactionId,
  providerDisbursementConfirmed,
});
const base = {
  collectionMatches: true,
  collectionPayerMatches: true,
  collectionTransfer: transfer("pending"),
  cashbackTransfer: transfer("pending"),
};

test("test remains awaiting payer until the collection is confirmed", () => {
  assert.equal(aggregateMonetixPlayPawaTestStatus({ ...base, collection: "pending" }), "awaiting_payer");
});

test("both credits require provider-confirmed disbursement and financial references", () => {
  assert.equal(aggregateMonetixPlayPawaTestStatus({
    ...base,
    collection: "succeeded",
    collectionTransfer: transfer("succeeded", "network-98"),
    cashbackTransfer: transfer("succeeded", "network-2"),
  }), "review");
  assert.equal(aggregateMonetixPlayPawaTestStatus({
    ...base,
    collection: "succeeded",
    collectionTransfer: transfer("succeeded", "network-98", true),
    cashbackTransfer: transfer("succeeded", null, true),
  }), "review");
  assert.equal(aggregateMonetixPlayPawaTestStatus({
    ...base,
    collection: "succeeded",
    collectionTransfer: transfer("succeeded", "network-98", true),
    cashbackTransfer: transfer("succeeded", "network-2", true),
  }), "paid");
});

test("payer or amount mismatch is never reported as paid", () => {
  assert.equal(aggregateMonetixPlayPawaTestStatus({
    ...base,
    collection: "succeeded",
    collectionMatches: false,
    collectionTransfer: transfer("succeeded", "network-98"),
    cashbackTransfer: transfer("succeeded", "network-2"),
  }), "review");
});

test("a failed collection is terminal only when both credits also failed", () => {
  assert.equal(aggregateMonetixPlayPawaTestStatus({
    ...base,
    collection: "failed",
    collectionTransfer: transfer("failed"),
    cashbackTransfer: transfer("failed"),
  }), "failed");
  assert.equal(aggregateMonetixPlayPawaTestStatus({ ...base, collection: "failed" }), "review");
});
