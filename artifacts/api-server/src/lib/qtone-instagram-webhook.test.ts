import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  getInstagramWebhookVerifyToken,
  parseInstagramWebhookSummary,
  verifyInstagramHubToken,
  verifyInstagramWebhookSignature,
} from "./qtone-instagram-webhook";

test("webhook verification prefers the requested secret name and supports the existing name", () => {
  assert.equal(getInstagramWebhookVerifyToken({
    INSTAGRAM_WEBHOOK_VERIFY_TOKEN: "new-token",
    QTONE_INSTAGRAM_WEBHOOK_VERIFY_TOKEN: "legacy-token",
  }), "new-token");
  assert.equal(getInstagramWebhookVerifyToken({
    QTONE_INSTAGRAM_WEBHOOK_VERIFY_TOKEN: "legacy-token",
  }), "legacy-token");
  assert.equal(getInstagramWebhookVerifyToken({}), "");
});

test("verification token comparison requires a strong configured token and matches exactly", () => {
  assert.equal(verifyInstagramHubToken("a".repeat(64), "a".repeat(64)), true);
  assert.equal(verifyInstagramHubToken("a".repeat(64), "b".repeat(64)), false);
  assert.equal(verifyInstagramHubToken("short", "short"), false);
});

test("webhook signatures validate the exact raw request bytes", () => {
  const body = Buffer.from('{"object":"instagram","entry":[]}');
  const secret = "local-test-only";
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(verifyInstagramWebhookSignature(body, `sha256=${signature}`, secret), true);
  assert.equal(verifyInstagramWebhookSignature(body, `sha256=${signature}`, "wrong"), false);
  assert.equal(verifyInstagramWebhookSignature(Buffer.from(`${body.toString()} `), `sha256=${signature}`, secret), false);
  assert.equal(verifyInstagramWebhookSignature(body, "sha256=invalid", secret), false);
});

test("webhook parser returns only safe event counts and rejects malformed payloads", () => {
  const summary = parseInstagramWebhookSummary(Buffer.from(JSON.stringify({
    object: "instagram",
    entry: [{ changes: [{ field: "comments", value: { text: "private content" } }, { field: "unknown" }] }],
  })));
  assert.deepEqual(summary, { entryCount: 1, eventTypeCounts: { comments: 1, other: 1 } });
  assert.equal(JSON.stringify(summary).includes("private content"), false);
  assert.equal(parseInstagramWebhookSummary(Buffer.from('{"object":"page","entry":[]}')), null);
  assert.equal(parseInstagramWebhookSummary(Buffer.from("{")), null);
});
