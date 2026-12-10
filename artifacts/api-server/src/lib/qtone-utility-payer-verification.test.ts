import assert from "node:assert/strict";
import test from "node:test";
import { verifyUtilityPayerName } from "./qtone-utility-payer-verification";

test("payer verification returns only a registered MTN name and successful status", async () => {
  const result = await verifyUtilityPayerName("0788000001", async phone => ({
    phoneNumber: phone,
    givenName: "Sample",
    familyName: "Customer",
    registeredName: "Sample Customer",
  }));
  assert.deepEqual(result, {
    network: "MTN",
    verified: true,
    registeredName: "Sample Customer",
    reason: null,
  });
});

test("unsupported payer number returns a short reason without calling the lookup", async () => {
  let called = false;
  const result = await verifyUtilityPayerName("0722000001", async () => {
    called = true;
    throw new Error("must not call");
  });
  assert.equal(called, false);
  assert.equal(result.verified, false);
  assert.equal(result.registeredName, null);
  assert.match(result.reason ?? "", /MTN Rwanda/);
});

test("payer lookup failure does not pretend the name was verified", async () => {
  const result = await verifyUtilityPayerName("0788000001", async () => {
    throw new Error("synthetic lookup failure");
  });
  assert.equal(result.verified, false);
  assert.equal(result.registeredName, null);
  assert.match(result.reason ?? "", /did not return a registered name/);
});
