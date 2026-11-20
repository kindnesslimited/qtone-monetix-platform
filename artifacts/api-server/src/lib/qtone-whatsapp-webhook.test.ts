import assert from "node:assert/strict";
import test from "node:test";
import {
  getWhatsAppWebhookVerifyToken,
  parseWhatsAppWebhookSummary,
} from "./qtone-whatsapp-webhook";

test("WhatsApp webhook token uses its dedicated secret then falls back to the Meta token", () => {
  assert.equal(getWhatsAppWebhookVerifyToken({
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: "whatsapp-token",
    INSTAGRAM_WEBHOOK_VERIFY_TOKEN: "meta-token",
  }), "whatsapp-token");
  assert.equal(getWhatsAppWebhookVerifyToken({
    INSTAGRAM_WEBHOOK_VERIFY_TOKEN: " meta-token ",
  }), "meta-token");
  assert.equal(getWhatsAppWebhookVerifyToken({}), "");
});

test("WhatsApp webhook parser records event types without retaining message content", () => {
  const summary = parseWhatsAppWebhookSummary(Buffer.from(JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{
      changes: [
        { field: "messages", value: { messages: [{ text: { body: "private message" } }] } },
        { field: "unknown" },
      ],
    }],
  })));
  assert.deepEqual(summary, {
    entryCount: 1,
    eventTypeCounts: { messages: 1, other: 1 },
  });
  assert.equal(JSON.stringify(summary).includes("private message"), false);
  assert.equal(parseWhatsAppWebhookSummary(Buffer.from('{"object":"page","entry":[]}')), null);
  assert.equal(parseWhatsAppWebhookSummary(Buffer.from("{")), null);
});
