import { test, after } from "node:test";
import assert from "node:assert/strict";
import { directRadioOrigin } from "./direct-radio";

const fetchBefore = globalThis.fetch;
const timeBefore = Date.now;
const originBefore = process.env.RADIO_DIRECT_ORIGIN;
let now = Date.now();
Date.now = () => now;
after(() => {
  globalThis.fetch = fetchBefore;
  Date.now = timeBefore;
  if (originBefore === undefined) delete process.env.RADIO_DIRECT_ORIGIN;
  else process.env.RADIO_DIRECT_ORIGIN = originBefore;
});

test("disabled unless explicitly configured", async () => {
  delete process.env.RADIO_DIRECT_ORIGIN;
  assert.equal(await directRadioOrigin(), null);
});
test("rejects plaintext and credential-bearing endpoints", async () => {
  for (const value of ["http://example.com", "https://user:password@example.com", "https://example.com/path"]) {
    process.env.RADIO_DIRECT_ORIGIN = value;
    assert.equal(await directRadioOrigin(), null);
  }
});
test("unready gateway preserves relay", async () => {
  process.env.RADIO_DIRECT_ORIGIN = "https://example.com";
  now += 11_000;
  globalThis.fetch = async () => Response.json({ ready: false }, { status: 503 });
  assert.equal(await directRadioOrigin(), null);
});
test("only explicit healthy protocol readiness enables direct delivery", async () => {
  now += 11_000;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    assert.equal(url, "https://example.com/health");
    return Response.json({ ready: true });
  };
  assert.equal(await directRadioOrigin(), "https://example.com");
  assert.equal(await directRadioOrigin(), "https://example.com");
  assert.equal(calls, 1);
});
test("network failure restores the authorized relay", async () => {
  now += 11_000;
  globalThis.fetch = async () => { throw new Error("unreachable"); };
  assert.equal(await directRadioOrigin(), null);
});
test("partner proxies receive the relay even with a healthy cached gateway", async () => {
  process.env.RADIO_DIRECT_ORIGIN = "https://example.com";
  now += 11_000;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ ready: true });
  };
  assert.equal(await directRadioOrigin(), "https://example.com");
  assert.equal(await directRadioOrigin({ allowRedirect: false }), null);
  // A partner request neither probes the gateway nor changes browser delivery.
  assert.equal(await directRadioOrigin({ allowRedirect: false }), null);
  assert.equal(await directRadioOrigin(), "https://example.com");
  assert.equal(calls, 1);
});
test("a redirect-refusing proxy never waits for gateway readiness", async () => {
  now += 11_000;
  globalThis.fetch = async () => { throw new Error("must not be called"); };
  assert.equal(await directRadioOrigin({ allowRedirect: false }), null);
});
test("malformed readiness cannot enable delivery", async () => {
  now += 11_000;
  globalThis.fetch = async () => Response.json({ ready: "true" });
  assert.equal(await directRadioOrigin(), null);
});
