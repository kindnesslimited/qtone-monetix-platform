import assert from "node:assert/strict";
import test from "node:test";
import { parseManagedMetaWebhookSummary } from "./qtone-managed-meta-webhook";

test("Managed Meta webhook parser accepts migration expiry events without retaining payload data", () => {
  const summary = parseManagedMetaWebhookSummary(Buffer.from(JSON.stringify({
    object: "managed_meta_account",
    entry: [{
      changes: [{
        field: "migration_expire_time",
        value: { user_id: "123456", migration_expire_time: "2030-01-01T00:00:00Z" },
      }],
    }],
  })));
  assert.deepEqual(summary, {
    entryCount: 1,
    eventTypeCounts: { migration_expire_time: 1 },
  });
  assert.equal(JSON.stringify(summary).includes("123456"), false);
});

test("Managed Meta webhook parser rejects malformed and unrelated objects", () => {
  assert.equal(parseManagedMetaWebhookSummary(Buffer.from("{")), null);
  assert.equal(parseManagedMetaWebhookSummary(Buffer.from('{"object":"page","entry":[]}')), null);
  assert.equal(parseManagedMetaWebhookSummary(Buffer.from(
    '{"object":"managed_meta_account","entry":[{"changes":"invalid"}]}',
  )), null);
});
