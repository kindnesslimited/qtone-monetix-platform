import assert from "node:assert/strict";
import test from "node:test";
import {
  monetixOtpPayload,
  monetixOtpSenderBlockReason,
  monetixOtpTemplateApproved,
  monetixWhatsAppAssets,
  sendMonetixWhatsAppPdf,
  sendMonetixWhatsAppText,
} from "./monetix-whatsapp-cloud";

test("Monetix assets never fall back to shared B&B or QTONE configuration", () => {
  const assets = monetixWhatsAppAssets({
    WHATSAPP_WABA_ID: "old-account", META_APP_ID: "old-app",
    MONETIX_WHATSAPP_WABA_ID: "123456789", MONETIX_WHATSAPP_PHONE_NUMBER_ID: "987654321",
  });
  assert.equal(assets.wabaId, "123456789");
  assert.equal(assets.senderId, "987654321");
  assert.equal(monetixWhatsAppAssets({}).wabaId, "");
  assert.equal(monetixWhatsAppAssets({}).senderId, "");
});

test("Monetix OTP readiness requires the exact approved authentication template and language", () => {
  const approved = { name: "monetix_login_code", language: "en_US", status: "APPROVED", category: "AUTHENTICATION" };
  assert.equal(monetixOtpTemplateApproved([approved], {}), true);
  for (const altered of [
    { ...approved, name: "bbk_login_code" },
    { ...approved, language: "en" },
    { ...approved, status: "PENDING" },
    { ...approved, category: "MARKETING" },
  ]) assert.equal(monetixOtpTemplateApproved([altered], {}), false);
  assert.equal(monetixOtpTemplateApproved([], {}), false);
});

test("copy-code OTP uses the new template and identical code parameters", () => {
  const payload = monetixOtpPayload("+15551234567", "123456", {});
  assert.equal(payload.to, "15551234567");
  assert.equal(payload.template.name, "monetix_login_code");
  assert.equal(payload.template.language.code, "en_US");
  assert.equal(payload.template.components[0]?.parameters[0]?.text, "123456");
  assert.equal(payload.template.components[1]?.parameters[0]?.text, "123456");
  assert.equal(payload.template.components[1]?.sub_type, "url");
  assert.throws(() => monetixOtpPayload("invalid", "123456", {}));
  assert.throws(() => monetixOtpPayload("+15551234567", "12345", {}));
});

test("Meta-issued 555 senders stay blocked until their display name is approved", () => {
  const sender = {
    display_phone_number: "+1 555-123-4567", status: "CONNECTED",
    code_verification_status: "VERIFIED", name_status: "PENDING_REVIEW",
  };
  assert.match(monetixOtpSenderBlockReason(sender)!, /555 sender requires an approved display name/);
  assert.match(monetixOtpSenderBlockReason({ ...sender, name_status: "DECLINED" })!, /approved display name/);
  assert.equal(monetixOtpSenderBlockReason({ ...sender, name_status: "APPROVED" }), null);
  // The special 555 requirement must not silently block other verified numbers.
  assert.equal(monetixOtpSenderBlockReason({ ...sender, display_phone_number: "+250700000001" }), null);
  assert.match(monetixOtpSenderBlockReason({ ...sender, name_status: "APPROVED", status: "DISCONNECTED" })!, /not connected/);
  assert.match(monetixOtpSenderBlockReason({ ...sender, code_verification_status: "NOT_VERIFIED" })!, /not connected/);
  assert.match(monetixOtpSenderBlockReason({ ...sender, display_phone_number: undefined })!, /valid sender number/);
  assert.match(monetixOtpSenderBlockReason(undefined)!, /not found/);
});

test("service replies go straight to Meta without waiting for inventory or OTP-template checks", async () => {
  const keys = ["MONETIX_WHATSAPP_ACCESS_TOKEN", "MONETIX_WHATSAPP_PHONE_NUMBER_ID"];
  const saved = keys.map(key => process.env[key]);
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  process.env.MONETIX_WHATSAPP_ACCESS_TOKEN = "synthetic-test-token";
  process.env.MONETIX_WHATSAPP_PHONE_NUMBER_ID = "987654321";
  globalThis.fetch = async (input, init) => {
    calls.push(String(input));
    assert.equal(init?.method, "POST");
    return new Response(JSON.stringify({ messages: [{ id: "wamid.synthetic" }] }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await sendMonetixWhatsAppText("+250788123456", "MONETISE\nWelcome to BePay Pochi app.");
    assert.deepEqual(result, { accepted: true, status: 200, errorCode: null });
    assert.equal(calls.length, 1);
    assert.match(calls[0]!, /987654321\/messages$/);
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((key, index) => saved[index] === undefined
      ? delete process.env[key]
      : process.env[key] = saved[index]!);
  }
});

test("a utility receipt is uploaded and sent as a WhatsApp PDF document, never as a link", async () => {
  const keys = ["MONETIX_WHATSAPP_ACCESS_TOKEN", "MONETIX_WHATSAPP_PHONE_NUMBER_ID"];
  const saved = keys.map(key => process.env[key]);
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  process.env.MONETIX_WHATSAPP_ACCESS_TOKEN = "synthetic-test-token";
  process.env.MONETIX_WHATSAPP_PHONE_NUMBER_ID = "987654321";
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/media")) {
      return new Response(JSON.stringify({ id: "media.synthetic" }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ messages: [{ id: "wamid.receipt" }] }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await sendMonetixWhatsAppPdf(
      "+250788123456", Buffer.from("%PDF-1.4 test"), "BEPAY-POCHI-01234.pdf", "Inyemezabwishyu yawe.",
    );
    assert.deepEqual(result, {
      accepted: true, status: 200, errorCode: null, providerMessageId: "wamid.receipt",
    });
    assert.equal(calls.length, 2);
    assert.match(calls[0]!.url, /987654321\/media$/);
    const upload = calls[0]!.init?.body as FormData;
    assert.equal(upload.get("type"), "application/pdf");
    assert.equal((upload.get("file") as File).name, "BEPAY-POCHI-01234.pdf");
    assert.match(calls[1]!.url, /987654321\/messages$/);
    const documentMessage = JSON.parse(String(calls[1]!.init?.body));
    assert.equal(documentMessage.type, "document");
    assert.equal(documentMessage.to, "250788123456");
    assert.equal(documentMessage.document.id, "media.synthetic");
    assert.equal(documentMessage.document.filename, "BEPAY-POCHI-01234.pdf");
    assert.equal(JSON.stringify(documentMessage).includes("http"), false);
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((key, index) => saved[index] === undefined
      ? delete process.env[key]
      : process.env[key] = saved[index]!);
  }
});
