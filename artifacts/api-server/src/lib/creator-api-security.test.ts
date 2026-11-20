import { test } from "node:test";
import assert from "node:assert/strict";
import { creatorApiHash, newCreatorApiKey, validateCreatorWebsite } from "./creator-api-security";
import { createHmac } from "node:crypto";
import dns from "node:dns/promises";
import https from "node:https";
import { EventEmitter } from "node:events";
import { deliverCreatorWebhook } from "./creator-api-security";

test("API key generation uses random secrets and stores only a digest and short prefix", () => {
  const first = newCreatorApiKey("sandbox");
  const second = newCreatorApiKey("sandbox");
  assert.notEqual(first.secret, second.secret);
  assert.match(first.secret, /^creator_sandbox_[a-f0-9]{64}$/);
  assert.equal(creatorApiHash(first.secret), first.keyHash);
  assert.ok(!first.prefix.includes(first.secret));
  assert.ok(first.prefix.length < first.secret.length);
});
test("website registration rejects insecure, private and credential-bearing URLs", () => {
  assert.equal(validateCreatorWebsite("https://creator.example.com/posts#hello"), "https://creator.example.com/posts");
  for (const value of [
    "http://creator.example.com", "https://127.0.0.1", "https://[::1]", "https://localhost",
    "https://user:password@example.com", "https://example.com:8080/", "file:///etc/passwd", "https://app.internal/",
  ]) assert.throws(() => validateCreatorWebsite(value));
});
test("webhooks pin a public address, sign the exact event and reject redirects/private destinations", async () => {
  process.env.SESSION_SECRET = "creator-api-unit-test-secret-not-a-real-credential";
  const originalLookup = dns.lookup;
  const originalRequest = https.request;
  let destination = "93.184.216.34";
  let status = 200;
  let calls = 0;
  let capturedBody = "";
  let capturedHeaders: Record<string, string | number> = {};
  try {
    dns.lookup = (async () => [{ address: destination, family: 4 }]) as unknown as typeof dns.lookup;
    https.request = ((_url: URL, options: https.RequestOptions, callback: (response: unknown) => void) => {
      calls++;
      assert.equal(options.family, 4, "Auto family selection cannot bypass the pinned public IPv4 lookup");
      capturedHeaders = options.headers as Record<string, string | number>;
      const emitter = new EventEmitter() as EventEmitter & { end: (body: string) => void };
      emitter.end = body => { capturedBody = body; callback({ statusCode: status, destroy: () => undefined }); };
      return emitter;
    }) as typeof https.request;
    const event = { id: "sandbox-event-123", type: "payment.succeeded", environment: "sandbox" };
    await deliverCreatorWebhook("https://creator.example.com/hooks", "app-one", event);
    assert.equal(calls, 1);
    assert.equal(capturedBody, JSON.stringify(event));
    assert.equal(capturedHeaders["X-Creator-API-Event-Id"], event.id);
    const signingSecret = createHmac("sha256", process.env.SESSION_SECRET).update("creator-api-webhook:app-one").digest("hex");
    const expected = createHmac("sha256", signingSecret).update(`${capturedHeaders["X-Creator-API-Timestamp"]}.${capturedBody}`).digest("hex");
    assert.equal(capturedHeaders["X-Creator-API-Signature"], expected);
    status = 302;
    await assert.rejects(deliverCreatorWebhook("https://creator.example.com/hooks", "app-one", event));
    assert.equal(calls, 2, "A redirect is never followed");
    destination = "169.254.169.254";
    await assert.rejects(deliverCreatorWebhook("https://creator.example.com/hooks", "app-one", event));
    assert.equal(calls, 2, "Metadata/private destinations never receive a request");
  } finally {
    dns.lookup = originalLookup;
    https.request = originalRequest;
  }
});
