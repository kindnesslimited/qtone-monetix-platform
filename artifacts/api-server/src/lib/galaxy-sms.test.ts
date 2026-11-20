import { test } from "node:test";
import assert from "node:assert/strict";
import { GALAXY_SMS_ENDPOINT, submitGalaxySms } from "./galaxy-sms";

const config = { domain: "test-credential", contractId: "test-contract", httpApproved: true };
const input = { senderId: "IZERE" as const, recipient: "250788000000", message: "QTONE receipt; Airtime 1000 RWF; Ref: TEST" };
test("Galaxy uses the supplied endpoint and exact request format without redirects", async () => {
  let calls = 0;
  const result = await submitGalaxySms(input, config, async (url, init) => {
    calls++;
    assert.equal(url, GALAXY_SMS_ENDPOINT);
    assert.equal(init?.redirect, "error");
    assert.deepEqual(init?.headers, { CMD: "SEND_SMS", domain: "test-credential", "Content-Type": "application/json" });
    assert.deepEqual(JSON.parse(String(init?.body)), {
      message: input.message, src: "IZERE", dest: input.recipient, wait: 0, contractId: "test-contract",
    });
    return new Response('{"status":"OK"}', { status: 200 });
  });
  assert.equal(calls, 1);
  assert.equal(result.status, "submitted");
  assert.equal("delivered" in result, false);
});
test("BEPAY must never be sent through Galaxy", async () => {
  let calls = 0;
  await assert.rejects(submitGalaxySms({ ...input, senderId: "BEPAY" }, config, async () => {
    calls++;
    return new Response("", { status: 202 });
  }));
  assert.equal(calls, 0);
});
test("HTTP requires explicit approval and unsupported recipients/messages never call the gateway", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls++; return new Response(""); };
  await assert.rejects(submitGalaxySms(input, { ...config, httpApproved: false }, fetcher));
  await assert.rejects(submitGalaxySms({ ...input, recipient: "255743000000" }, config, fetcher));
  await assert.rejects(submitGalaxySms({ ...input, message: "x".repeat(161) }, config, fetcher));
  await assert.rejects(submitGalaxySms(input, { ...config, domain: "" }, fetcher));
  assert.equal(calls, 0);
});
test("timeouts and uncertain gateway errors never retry or claim delivery", async () => {
  let calls = 0;
  const result = await submitGalaxySms(input, config, async () => { calls++; throw new Error("timeout"); });
  assert.equal(calls, 1); assert.equal(result.status, "unknown");
  const serverError = await submitGalaxySms(input, config, async () => new Response("", { status: 500 }));
  assert.equal(serverError.status, "unknown");
});
test("definite rejections remain failed, including explicit JSON rejection with HTTP200", async () => {
  const forbidden = await submitGalaxySms(input, config, async () => new Response("", { status: 403 }));
  assert.equal(forbidden.status, "failed");
  const rejected = await submitGalaxySms(input, config, async () => new Response('{"success":false}', { status: 200 }));
  assert.equal(rejected.status, "failed");
});
