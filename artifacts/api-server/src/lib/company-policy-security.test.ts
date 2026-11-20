import assert from "node:assert/strict";
import test from "node:test";
import { policyApprovalDecision } from "./company-policy-security";

const valid = () => ({
  status: "pending", actorId: "admin-a", requestActorId: "admin-a", attempts: 0,
  expiresAt: new Date("2030-01-01T00:10:00Z"), now: new Date("2030-01-01T00:05:00Z"),
  emailHash: "registered-email-hash", registeredEmailHash: "registered-email-hash",
  expectedCodeHash: "a".repeat(64), suppliedCodeHash: "a".repeat(64), baseVersion: 2, currentVersion: 2,
});
test("only the correct code for the owning administrator and unchanged proposal can approve", () => {
  assert.equal(policyApprovalDecision(valid()), "approved");
  assert.equal(policyApprovalDecision({ ...valid(), requestActorId: "other-admin" }), "unavailable");
  assert.equal(policyApprovalDecision({ ...valid(), suppliedCodeHash: "b".repeat(64) }), "wrong_code");
});
test("expired codes, including the exact expiry boundary, cannot activate changes", () => {
  assert.equal(policyApprovalDecision({ ...valid(), now: new Date("2030-01-01T00:10:00Z") }), "expired");
  assert.equal(policyApprovalDecision({ ...valid(), now: new Date("2030-01-01T00:11:00Z") }), "expired");
});
test("five failed attempts lock verification, while fourth wrong attempt remains counted", () => {
  assert.equal(policyApprovalDecision({ ...valid(), attempts: 5 }), "expired");
  assert.equal(policyApprovalDecision({ ...valid(), attempts: 4, suppliedCodeHash: "b".repeat(64) }), "wrong_code");
});
test("used, sending, failed and superseded challenges are never reusable", () => {
  for (const status of ["approved", "superseded", "sending", "email_failed", "locked", "expired"]) {
    assert.equal(policyApprovalDecision({ ...valid(), status }), "unavailable");
  }
});
test("changing registered email or policy version requires a fresh approval", () => {
  assert.equal(policyApprovalDecision({ ...valid(), registeredEmailHash: "changed-email" }), "expired");
  assert.equal(policyApprovalDecision({ ...valid(), currentVersion: 3 }), "stale");
});
test("malformed stored or supplied hashes fail closed without timing-compare exceptions", () => {
  assert.equal(policyApprovalDecision({ ...valid(), suppliedCodeHash: "not-a-code" }), "wrong_code");
  assert.equal(policyApprovalDecision({ ...valid(), expectedCodeHash: "" }), "wrong_code");
});
