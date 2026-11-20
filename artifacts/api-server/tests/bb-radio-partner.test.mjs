import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { bbRadioConfigurationStatus, verifyBbRadioGrant } from "../src/lib/bb-radio-partner.ts";

const secret = "synthetic-unit-test-key-not-a-live-credential";
const now = 1800000000000;
const claims = { aud: "bb-kigali-radio", site: "bbkigali.com", sub: "synthetic-member", iat: now / 1000, exp: now / 1000 + 120 };
function sign(payload, key = secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", key).update(`bb1.${encoded}`).digest("base64url");
  return `BBRadio bb1.${encoded}.${signature}`;
}
const verify = (token, slug = "bb-kigali-fm", key = secret) => verifyBbRadioGrant(token, slug, key, now);

test("authorizes only the two confirmed B&B websites with a signed bounded grant", () => {
  for (const site of ["bbkigali.com", "web.bbkigali.com"]) {
    const result = verify(sign({ ...claims, site }));
    assert.equal(result.status, "authorized");
    assert.equal(result.site, site);
    assert.equal(result.expiresAt.getTime(), claims.exp * 1000);
  }
});
test("does not treat normal Clerk bearer authentication as partner authentication", () => {
  assert.equal(verify(undefined).status, "none");
  assert.equal(verify("Bearer ordinary-session-token").status, "none");
});
test("fails closed when partner configuration is absent or too short", () => {
  assert.equal(bbRadioConfigurationStatus(""), "missing");
  assert.equal(bbRadioConfigurationStatus("short"), "too_short");
  assert.equal(bbRadioConfigurationStatus(secret), "ready");
  assert.equal(bbRadioConfigurationStatus("x".repeat(31)), "too_short");
  assert.equal(bbRadioConfigurationStatus("x".repeat(32)), "ready");
  assert.equal(verify(sign(claims), "bb-kigali-fm", "").status, "unavailable");
  assert.equal(verify(sign(claims), "bb-kigali-fm", "short").status, "unavailable");
});
test("rejects altered signatures, malformed payloads and overlong headers", () => {
  assert.equal(verify(sign(claims, "wrong-synthetic-signing-key")).status, "invalid");
  assert.equal(verify("BBRadio bb1.invalid.invalid").status, "invalid");
  assert.equal(verify("BBRadio " + "x".repeat(2100)).status, "invalid");
  const raw = Buffer.from("not-json").toString("base64url");
  const signature = createHmac("sha256", secret).update(`bb1.${raw}`).digest("base64url");
  assert.equal(verify(`BBRadio bb1.${raw}.${signature}`).status, "invalid");
});
test("rejects other stations, domains, audiences, unexpected fields and empty identities", () => {
  assert.equal(verify(sign(claims), "efm-tanzania").status, "invalid");
  for (const changes of [
    { site: "we.bbkigali.com" }, { site: "bbkigali.com.attacker.test" },
    { site: "www.bbkigali.com" }, { aud: "different-service" }, { sub: "" },
    { additional: "unrecognized" },
  ]) assert.equal(verify(sign({ ...claims, ...changes })).status, "invalid");
});
test("rejects expired, future, reversed and overlong access grants", () => {
  for (const changes of [
    { exp: now / 1000 }, { exp: now / 1000 - 1 },
    { iat: now / 1000 + 20 }, { exp: now / 1000 + 301 },
    { iat: claims.exp }, { exp: 1.5 },
  ]) assert.equal(verify(sign({ ...claims, ...changes })).status, "invalid");
});
