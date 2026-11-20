import { test } from "node:test";
import assert from "node:assert/strict";
import { submitSwiftcomeSms, swiftcomeSmsEndpoint } from "./swiftcome-sms";
import { providerForSmsSender, smsConfigurationFor } from "./qtone-sms-routing";

// Reserved .test domain; these tests never contact a live provider.
const config = { baseUrl: "https://sms-provider.test", apiKey: "test-api-key" };
const input = { senderId: "BEPAY" as const, recipient: "250788000000", message: "QTONE receipt; Ref: TEST" };
test("Swiftcome sends the exact supplied contract and lowercase bepay sender", async () => {
  let calls = 0;
  const result = await submitSwiftcomeSms(input, config, async (url, init) => {
    calls++;
    assert.equal(url, "https://sms-provider.test/api/v1/send_sms");
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    assert.deepEqual(init?.headers, { "x-api-key": "test-api-key", "Content-Type": "application/json" });
    assert.deepEqual(JSON.parse(String(init?.body)), { sender_id: "bepay", phone: input.recipient, message: input.message });
    return new Response('{"success":true}', { status: 200 });
  });
  assert.equal(calls, 1);
  assert.equal(result.status, "submitted");
});
test("Swiftcome requires a supplied HTTPS URL without credentials, fragments or query secrets", () => {
  assert.equal(swiftcomeSmsEndpoint(undefined), null);
  assert.equal(swiftcomeSmsEndpoint("http://sms-provider.test"), null);
  assert.equal(swiftcomeSmsEndpoint("https://user:password@sms-provider.test"), null);
  assert.equal(swiftcomeSmsEndpoint("https://sms-provider.test?key=test"), null);
  assert.equal(swiftcomeSmsEndpoint("https://sms-provider.test#fragment"), null);
  assert.equal(swiftcomeSmsEndpoint("https://sms-provider.test/"), "https://sms-provider.test/api/v1/send_sms");
  assert.equal(swiftcomeSmsEndpoint("https://sms-provider.test/api/dev"), "https://sms-provider.test/api/dev/api/v1/send_sms");
  assert.equal(swiftcomeSmsEndpoint("https://sms-provider.test/api/v1/send_sms"), "https://sms-provider.test/api/v1/send_sms");
});
test("wrong sender, missing key and oversized receipts never call Swiftcome", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls++; return new Response(""); };
  await assert.rejects(submitSwiftcomeSms({ ...input, senderId: "IZERE" }, config, fetcher));
  await assert.rejects(submitSwiftcomeSms(input, { ...config, apiKey: "" }, fetcher));
  await assert.rejects(submitSwiftcomeSms({ ...input, message: "x".repeat(161) }, config, fetcher));
  assert.equal(calls, 0);
});
test("Swiftcome timeout remains unknown and is attempted only once", async () => {
  let calls = 0;
  const result = await submitSwiftcomeSms(input, config, async () => { calls++; throw new Error("timeout"); });
  assert.equal(calls, 1); assert.equal(result.status, "unknown");
});
test("provider failures are not mistaken for delivery", async () => {
  const result = await submitSwiftcomeSms(input, config, async () => new Response('{"success":false}', { status: 200 }));
  assert.equal(result.status, "failed");
});
test("sender routes are fixed and legacy mismatches are blocked", () => {
  assert.equal(providerForSmsSender("IZERE"), "galaxy");
  assert.equal(providerForSmsSender("BEPAY"), "swiftcome");
  assert.equal(smsConfigurationFor("BEPAY", "galaxy").ready, false);
  assert.equal(smsConfigurationFor("IZERE", "swiftcome").ready, false);
});
