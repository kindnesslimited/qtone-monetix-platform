import test from "node:test";
import assert from "node:assert/strict";
import { canonicalWhatsAppPhone, otpTemplateApproved, providerFailureReason, providerPhone } from "./whatsapp-provider-state.ts";

test("phone matching accepts Meta formatting without accepting local-only or malformed numbers", () => {
  assert.equal(canonicalWhatsAppPhone("+44 7700 900123"), "+447700900123");
  assert.equal(canonicalWhatsAppPhone("447700900123"), "+447700900123");
  assert.equal(canonicalWhatsAppPhone("0788312608"), null);
  assert.equal(canonicalWhatsAppPhone("39abc123456789"), null);
});
test("assignment requires a connected, verified, named business number and never the central OTP sender", () => {
  const data = { id: "12345678", display_phone_number: "+44 7700 900123", status: "CONNECTED", code_verification_status: "VERIFIED", verified_name: "Test Business", name_status: "APPROVED" };
  assert.equal(providerPhone(data, "87654321").assignable, true);
  for (const changed of [{ ...data, status: "DISCONNECTED" }, { ...data, code_verification_status: "NOT_VERIFIED" }, { ...data, verified_name: "" }, { ...data, name_status: "PENDING_REVIEW" }, { ...data, name_status: undefined }]) {
    assert.equal(providerPhone(changed, "87654321").assignable, false);
  }
  assert.equal(providerPhone(data, "12345678").assignable, false);
});
test("OTP readiness requires the exact approved authentication template and language", () => {
  const template = { name: "bbk_login_code", status: "APPROVED", category: "AUTHENTICATION", language: "en" };
  assert.equal(otpTemplateApproved([template]), true);
  for (const changed of [{ ...template, status: "PENDING" }, { ...template, category: "MARKETING" }, { ...template, language: "en_US" }, { ...template, name: "other" }]) {
    assert.equal(otpTemplateApproved([changed]), false);
  }
});
test("expired tokens and permissions have distinct, actionable failure messages", () => {
  assert.match(providerFailureReason(401, 190), /expired/);
  assert.match(providerFailureReason(403, 200), /permissions/);
  assert.match(providerFailureReason(429), /rate limiting/);
});
