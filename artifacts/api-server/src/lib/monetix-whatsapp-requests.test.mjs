import test from "node:test";
import assert from "node:assert/strict";
import {
  canAdminSetMonetixWhatsAppStatus,
  canTransitionMonetixWhatsAppRequest,
  normalizeMonetixWhatsAppPhone,
  protectMonetixWhatsAppPhone,
  revealMonetixWhatsAppPhone,
} from "./monetix-whatsapp-requests.ts";

test("normalizes international phone formatting and rejects local-only numbers", () => {
  assert.equal(normalizeMonetixWhatsAppPhone("+44 (7700) 900-123"), "+447700900123");
  assert.equal(normalizeMonetixWhatsAppPhone("00250788312608"), "+250788312608");
  assert.throws(() => normalizeMonetixWhatsAppPhone("0788312608"), RangeError);
});

test("protects numbers at rest and returns a stable, non-reversible duplicate-check digest", () => {
  const first = protectMonetixWhatsAppPhone("+250788312608", "a".repeat(40));
  const second = protectMonetixWhatsAppPhone("+250788312608", "a".repeat(40));
  assert.notEqual(first.ciphertext, second.ciphertext);
  assert.equal(first.hash, second.hash);
  assert.equal(revealMonetixWhatsAppPhone(first.ciphertext, "a".repeat(40)), "+250788312608");
  assert.throws(() => revealMonetixWhatsAppPhone(first.ciphertext, "b".repeat(40)));
});

test("admin review cannot mark a request active; a real Meta confirmation is required", () => {
  assert.equal(canAdminSetMonetixWhatsAppStatus("pending_meta_approval"), true);
  assert.equal(canAdminSetMonetixWhatsAppStatus("active"), false);
  assert.equal(canTransitionMonetixWhatsAppRequest("request_submitted", "approved"), true);
  assert.equal(canTransitionMonetixWhatsAppRequest("rejected", "approved"), false);
});
