import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAirtelRwandaPhone, isAirtelPhoneService, parseAirtelRecipient, getAirtelRecipient } from "./airtel-rwanda-kyc";

test("normalizes only Rwanda Airtel numbers, without accepting malformed input", () => {
  for (const value of ["+250730000001", "250730000001", "0730000001", "730000001"]) {
    assert.equal(normalizeAirtelRwandaPhone(value), "250730000001");
  }
  for (const value of ["+250780000001", "255730000001", "abc0730000001", "073000000100", ""]) {
    assert.equal(normalizeAirtelRwandaPhone(value), null);
  }
  assert.equal(normalizeAirtelRwandaPhone("0720000001"), "250720000001");
});

test("only looks up Airtel recipients for airtime and voice/data bundles", () => {
  assert.equal(isAirtelPhoneService("airtime", "0730000001"), true);
  assert.equal(isAirtelPhoneService("ers", "+250720000001"), true);
  assert.equal(isAirtelPhoneService("electricity", "0730000001"), false);
  assert.equal(isAirtelPhoneService("airtime", "0780000001"), false);
});

test("projects only name/phone, requires provider success, rejects mismatched recipients", () => {
  const success = { status: { success: true }, data: {
    first_name: " Example ", last_name: " Customer ", msisdn: "730000001",
    id_number: "sensitive", dob: "sensitive",
  } };
  assert.deepEqual(parseAirtelRecipient(success, "+250730000001"),
    { phoneNumber: "250730000001", registeredName: "Example Customer" });
  assert.throws(() => parseAirtelRecipient({ ...success, status: { success: false } }, "0730000001"));
  assert.throws(() => parseAirtelRecipient(success, "0730000002"));
  assert.throws(() => parseAirtelRecipient({ status: { success: true }, data: {} }, "0730000001"));
});

test("tries v2 first, falls back only on ROUTER007, and caches v2 unavailability briefly", async () => {
  const originalFetch = globalThis.fetch;
  const oldId = process.env.AIRTEL_RW_CLIENT_ID;
  const oldSecret = process.env.AIRTEL_RW_CLIENT_SECRET;
  const oldGatewayToken = process.env.AIRTEL_EGRESS_GATEWAY_TOKEN;
  process.env.AIRTEL_RW_CLIENT_ID = "unit-test-id";
  process.env.AIRTEL_RW_CLIENT_SECRET = "unit-test-secret";
  process.env.AIRTEL_EGRESS_GATEWAY_TOKEN = "unit-test-gateway-token-with-more-than-32-chars";
  let authCalls = 0;
  const lookups: Array<{ version: string; msisdn: string }> = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "https://openapi.airtel.co.rw/auth/oauth2/token") {
      assert.equal(init?.method, "POST");
      authCalls++;
      return Response.json({ access_token: "unit-test-token", expires_in: 180 });
    }
    assert.equal(url, "https://185.198.244.241:8443/verify");
    assert.equal(init?.method, "POST");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Authorization"), "Bearer unit-test-gateway-token-with-more-than-32-chars");
    assert.equal(headers.get("X-Airtel-Access-Token"), "unit-test-token");
    const body = JSON.parse(String(init?.body)) as { msisdn: string; api_version: string };
    lookups.push({ version: body.api_version, msisdn: body.msisdn });
    if (body.api_version === "v2") {
      return Response.json({ status: { success: false, status_code: "ROUTER007" } }, { status: 502 });
    }
    return Response.json({ status: { success: true }, data: { first_name: "Example", last_name: "Customer", msisdn: "730000001" } });
  };
  try {
    const first = await getAirtelRecipient("0730000001");
    const second = await getAirtelRecipient("+250730000001");
    assert.equal(authCalls, 1);
    assert.deepEqual(lookups, [
      { version: "v2", msisdn: "730000001" },
      { version: "v1", msisdn: "730000001" },
      { version: "v1", msisdn: "730000001" },
    ]);
    assert.equal(first.registeredName, "Example Customer");
    assert.equal(second.registeredName, "Example Customer");
  } finally {
    globalThis.fetch = originalFetch;
    if (oldId === undefined) delete process.env.AIRTEL_RW_CLIENT_ID; else process.env.AIRTEL_RW_CLIENT_ID = oldId;
    if (oldSecret === undefined) delete process.env.AIRTEL_RW_CLIENT_SECRET; else process.env.AIRTEL_RW_CLIENT_SECRET = oldSecret;
    if (oldGatewayToken === undefined) delete process.env.AIRTEL_EGRESS_GATEWAY_TOKEN;
    else process.env.AIRTEL_EGRESS_GATEWAY_TOKEN = oldGatewayToken;
  }
});
