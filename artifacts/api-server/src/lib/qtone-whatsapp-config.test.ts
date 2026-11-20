import assert from "node:assert/strict";
import test from "node:test";
import { WHATSAPP_SENDER_PHONE_ID, WHATSAPP_WABA_ID } from "./qtone-whatsapp-config";

test("WhatsApp uses the connected Cloud API sender, not the pending sender", () => {
  assert.equal(WHATSAPP_SENDER_PHONE_ID, "1104157706117764");
  assert.notEqual(WHATSAPP_SENDER_PHONE_ID, "1190758184111955");
  assert.equal(WHATSAPP_WABA_ID, "1682132929701991");
});
