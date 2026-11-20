import assert from "node:assert/strict";
import { test } from "node:test";
import type { MonetixMonthlyReport } from "@workspace/api-zod";
import { monetixCreatorReport } from "./monetix-creator-report";

const report: MonetixMonthlyReport = {
  month: "2026-11",
  status: "approved",
  eligibleAt: "2026-12-01T00:00:00.000Z",
  canApprove: true,
  statementHash: "a".repeat(64),
  reconciliationRequired: false,
  approvedBy: "admin",
  approvedAt: "2026-12-01T00:00:00.000Z",
  groups: [{
    countryCode: "RW", currency: "RWF", exponent: 0, totalMinor: 10000, creatorFundMinor: 5000,
    besoftMinor: 2500, dmMinor: 2500, videoMinor: 0, otherMinor: 10000,
    recipients: [
      { key: "RW:RWF:creator:creator-1", name: "Creator One", role: "creator", qualifiedViews: 10, amountMinor: 5000, paidMinor: 1000, outstandingMinor: 4000 },
      { key: "RW:RWF:creator:creator-2", name: "Creator Two", role: "creator", qualifiedViews: 20, amountMinor: 0, paidMinor: 0, outstandingMinor: 0 },
      { key: "RW:RWF:besoft", name: "BESOFT", role: "besoft", qualifiedViews: 0, amountMinor: 2500, paidMinor: 0, outstandingMinor: 2500 },
    ],
  }],
  transactions: [{
    id: "pass-1", countryCode: "RW", currency: "RWF", paymentMethod: "besoft", category: "membership",
    amountMinor: 10000, reference: "provider-ref", status: "paid", receivedAt: "2026-11-01T00:00:00.000Z",
  }],
  payments: [
    { id: "payment-1", recipientKey: "RW:RWF:creator:creator-1", amountMinor: 1000, reference: "credit-1", evidenceNote: "internal proof", recordedAt: "2026-12-02T00:00:00.000Z", recordedBy: "admin" },
    { id: "payment-2", recipientKey: "RW:RWF:creator:creator-2", amountMinor: 500, reference: "credit-2", evidenceNote: "other proof", recordedAt: "2026-12-02T00:00:00.000Z", recordedBy: "admin" },
  ],
};

test("Monetix creator statement contains only that creator's earnings and no company allocations", () => {
  const result = monetixCreatorReport(report, "creator-1");
  assert.equal(result.canApprove, false);
  assert.equal(result.statementHash, "");
  assert.equal(result.transactions.length, 0);
  assert.deepEqual(result.groups.map(group => [
    group.totalMinor, group.creatorFundMinor, group.besoftMinor, group.dmMinor,
    group.recipients.map(recipient => recipient.key),
  ]), [[0, 0, 0, 0, ["RW:RWF:creator:creator-1"]]]);
  assert.deepEqual(result.payments.map(payment => [payment.id, payment.recordedBy, payment.evidenceNote]),
    [["payment-1", "", ""]]);
});
