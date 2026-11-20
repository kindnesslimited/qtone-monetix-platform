import test from "node:test";
import assert from "node:assert/strict";
import { assignmentBlockReason, numberStatusBlockReason } from "./whatsapp-assignment-rules.ts";

const phone = { id: "12345678", displayPhoneNumber: "+44 7700 900123", verifiedName: "Business", providerStatus: "CONNECTED", verificationStatus: "VERIFIED", qualityRating: "GREEN", assignable: true, unavailableReason: null };
test("unapproved requests and mismatching numbers cannot be activated", () => {
  assert.match(assignmentBlockReason("request_submitted", "+447700900123", phone), /Approve/);
  assert.match(assignmentBlockReason("approved", "+447700900124", phone), /does not match/);
  assert.equal(assignmentBlockReason("approved", "+447700900123", phone), null);
  assert.match(assignmentBlockReason("approved", "+447700900123", undefined), /not present/);
});
test("unverified numbers and disconnected assignment reuse remain blocked", () => {
  assert.equal(assignmentBlockReason("approved", "+447700900123", { ...phone, assignable: false, unavailableReason: "Not verified" }), "Not verified");
  assert.match(numberStatusBlockReason("disconnected", "active"), /cannot be reopened/);
  assert.match(numberStatusBlockReason("active", "unknown"), /valid/);
  assert.equal(numberStatusBlockReason("active", "suspended"), null);
  assert.equal(numberStatusBlockReason("suspended", "active"), null);
});
