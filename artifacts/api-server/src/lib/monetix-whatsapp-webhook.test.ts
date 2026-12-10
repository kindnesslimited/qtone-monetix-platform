import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import express from "express";
import pino from "pino";
import type { AddressInfo } from "node:net";
import { monetixWebhookVerifyToken, parseMonetixWhatsAppSummary, receiveMonetixWhatsAppWebhook, scopeMonetixWhatsAppPayload, verifyMonetixWhatsAppWebhook } from "./monetix-whatsapp-webhook";
import { monetixReplySenderReady } from "./monetix-whatsapp-cloud";

const wabaId = "123456789";
const senderId = "987654321";
const event = {
  object: "whatsapp_business_account",
  entry: [{ id: wabaId, changes: [{ field: "messages", value: {
    metadata: { phone_number_id: senderId },
    statuses: [{ status: "failed", recipient_id: "15551234567", id: "private-message-id", errors: [{ code: 131026, title: "private error details" }] }],
    messages: [{ text: { body: "Private OTP 123456" } }],
  } }] }],
};

test("Monetix delivery summaries retain statuses and error codes, not customer data", () => {
  const summary = parseMonetixWhatsAppSummary(Buffer.from(JSON.stringify(event)), wabaId, senderId);
  assert.deepEqual(summary?.deliveryStatuses, { failed: 1 });
  assert.deepEqual(summary?.deliveryErrorCodes, { "131026": 1 });
  const text = JSON.stringify(summary);
  for (const privateValue of ["15551234567", "private-message-id", "Private OTP", "123456", "private error details"]) {
    assert.equal(text.includes(privateValue), false);
  }
  assert.equal(parseMonetixWhatsAppSummary(Buffer.from("{"), wabaId, senderId), null);
  assert.equal(parseMonetixWhatsAppSummary(Buffer.from(JSON.stringify(event)), "999999999", senderId), null);
  assert.deepEqual(parseMonetixWhatsAppSummary(Buffer.from(JSON.stringify(event)), wabaId, "555555555")?.deliveryStatuses, {});
});

test("independent webhook verifies challenges and rejects missing or shared-app signatures", async () => {
  const keys = ["MONETIX_WHATSAPP_APP_SECRET", "MONETIX_WHATSAPP_WEBHOOK_VERIFY_TOKEN", "MONETIX_WHATSAPP_WABA_ID", "MONETIX_WHATSAPP_PHONE_NUMBER_ID"];
  const saved = keys.map(key => process.env[key]);
  const secret = "test-only-monetix-secret-not-a-real-credential";
  const token = "test-only-verification-token-32-characters";
  process.env.MONETIX_WHATSAPP_APP_SECRET = secret;
  process.env.MONETIX_WHATSAPP_WEBHOOK_VERIFY_TOKEN = token;
  process.env.MONETIX_WHATSAPP_WABA_ID = wabaId;
  process.env.MONETIX_WHATSAPP_PHONE_NUMBER_ID = senderId;
  const app = express();
  const silentLogger = pino({ level: "silent" });
  app.use((req, _res, next) => { req.log = silentLogger; next(); });
  app.get("/webhook", verifyMonetixWhatsAppWebhook);
  app.post("/webhook", express.raw({ type: "application/json" }), receiveMonetixWhatsAppWebhook);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/webhook`;
  const body = JSON.stringify(event);
  try {
    const valid = await fetch(`${base}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=challenge-ok`);
    assert.equal(valid.status, 200);
    assert.equal(await valid.text(), "challenge-ok");
    assert.equal((await fetch(`${base}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=test`)).status, 403);
    delete process.env.MONETIX_WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    const derived = monetixWebhookVerifyToken();
    assert.equal((await fetch(`${base}?hub.mode=subscribe&hub.verify_token=${derived}&hub.challenge=derived-ok`)).status, 200);
    delete process.env.MONETIX_WHATSAPP_APP_SECRET;
    assert.equal((await fetch(`${base}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=test`)).status, 503);
    process.env.MONETIX_WHATSAPP_APP_SECRET = secret;
    const post = (signature?: string) => fetch(base, {
      method: "POST", headers: { "Content-Type": "application/json", ...(signature ? { "x-hub-signature-256": signature } : {}) }, body,
    });
    assert.equal((await post()).status, 401);
    assert.equal((await post(`sha256=${createHmac("sha256", "other-app-secret").update(body).digest("hex")}`)).status, 401);
    assert.equal((await post(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`)).status, 200);
    delete process.env.MONETIX_WHATSAPP_APP_SECRET;
    assert.equal((await post()).status, 503);
  } finally {
    server.close();
    keys.forEach((key, index) => saved[index] === undefined ? delete process.env[key] : process.env[key] = saved[index]);
  }
});

test("verification token cannot fall back to any shared-app secret or token", () => {
  assert.equal(monetixWebhookVerifyToken({ META_APP_SECRET: "legacy", WHATSAPP_WEBHOOK_VERIFY_TOKEN: "legacy" }), "");
  const derived = monetixWebhookVerifyToken({ MONETIX_WHATSAPP_APP_SECRET: "test-only-secret" });
  assert.match(derived, /^[a-f0-9]{64}$/);
  assert.notEqual(derived, "test-only-secret");
});

test("signed events for other WhatsApp accounts are acknowledged without reaching the queue", () => {
  const foreign = { ...event, entry: [{ ...event.entry[0], id: "111111111" }] };
  assert.deepEqual(scopeMonetixWhatsAppPayload(Buffer.from(JSON.stringify(foreign)), wabaId), { kind: "ignored", reason: "other_account", ignoredEntries: 1 });
  assert.deepEqual(scopeMonetixWhatsAppPayload(Buffer.from(JSON.stringify({ object: "page", entry: [] })), wabaId), { kind: "ignored", reason: "not_whatsapp", ignoredEntries: 0 });
  assert.deepEqual(scopeMonetixWhatsAppPayload(Buffer.from("{"), wabaId), { kind: "malformed" });
  const mixed = { ...event, entry: [event.entry[0], { ...event.entry[0], id: "111111111" }] };
  const scoped = scopeMonetixWhatsAppPayload(Buffer.from(JSON.stringify(mixed)), wabaId);
  assert.equal(scoped.kind, "scoped");
  if (scoped.kind !== "scoped") return;
  assert.equal(scoped.ignoredEntries, 1);
  assert.equal(JSON.parse(scoped.body.toString()).entry.length, 1);
  assert.ok(parseMonetixWhatsAppSummary(scoped.body, wabaId, senderId));
});

test("service replies need a connected sender, not OTP ownership or display-name approval", () => {
  const phone = { id: senderId, displayPhoneNumber: "+250700000000", verifiedName: null, providerStatus: "CONNECTED", verificationStatus: "EXPIRED", qualityRating: null, assignable: false, unavailableReason: null };
  assert.equal(monetixReplySenderReady({ authorizationReady: true, phoneNumbers: [phone] }, senderId), true);
  assert.equal(monetixReplySenderReady({ authorizationReady: false, phoneNumbers: [phone] }, senderId), false);
  assert.equal(monetixReplySenderReady({ authorizationReady: true, phoneNumbers: [{ ...phone, providerStatus: "DISCONNECTED" }] }, senderId), false);
  assert.equal(monetixReplySenderReady({ authorizationReady: true, phoneNumbers: [phone] }, "555555555"), false);
});
