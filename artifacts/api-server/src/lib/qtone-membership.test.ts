import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import type { Request, Response } from "express";
import { getQtonePaidAccessExpiry, setQtonePaidAccessCookie } from "./qtone-membership";
import { startQtonePreview, getQtonePlaybackDeadline } from "./qtone-preview";

// Synthetic signing key used only in this isolated test process.
process.env.SESSION_SECRET = "membership-test-key-not-a-production-secret-12345";

function request(cookie = "", host = "localhost") {
  return {
    headers: { cookie, host }, secure: true, hostname: host,
    get: () => undefined,
  } as unknown as Request;
}

function response() {
  const cookies: string[] = [];
  return {
    cookies,
    res: { append: (_name: string, value: string) => cookies.push(value) } as unknown as Response,
  };
}

test("paid access suppresses the preview until the exact expiry", () => {
  const expiresAt = new Date(Date.now() + 30 * 86400_000);
  const { res, cookies } = response();
  setQtonePaidAccessCookie(request(), res, "test-order", expiresAt);
  const cookie = cookies[0].split(";")[0];
  assert.match(cookies[0], /HttpOnly; SameSite=Lax; Secure/);
  const maxAge = Number(cookies[0].match(/Max-Age=(\d+)/)?.[1]);
  assert.ok(maxAge >= 2_591_900 && maxAge <= 2_592_000);
  const req = request(cookie);
  const status = startQtonePreview(req, response().res);
  assert.equal(status.state, "paid");
  assert.equal(status.canPlay, true);
  assert.equal(status.expiresAt, expiresAt.toISOString());
  assert.ok(getQtonePaidAccessExpiry(req, expiresAt.getTime() - 1));
  assert.equal(getQtonePaidAccessExpiry(req, expiresAt.getTime()), null);
});

test("changing the cookie cannot grant paid access", () => {
  const { res, cookies } = response();
  setQtonePaidAccessCookie(request(), res, "test-order", new Date(Date.now() + 86400_000));
  const cookie = cookies[0].split(";")[0];
  const tampered = cookie.slice(0, -1) + (cookie.endsWith("a") ? "b" : "a");
  assert.equal(getQtonePaidAccessExpiry(request(tampered)), null);
  assert.notEqual(startQtonePreview(request(tampered), response().res).state, "paid");
});

test("a later payment check never shortens existing valid access", () => {
  const first = response();
  setQtonePaidAccessCookie(request(), first.res, "original", new Date(Date.now() + 30 * 86400_000));
  const second = response();
  setQtonePaidAccessCookie(request(first.cookies[0].split(";")[0]), second.res,
    "older-order", new Date(Date.now() + 86400_000));
  assert.equal(second.cookies.length, 0);
});

test("radio uses the same three-minute preview deadline, without restarting it", () => {
  const created = response();
  const first = startQtonePreview(request(), created.res);
  const req = request(created.cookies[0].split(";")[0]);
  assert.equal(getQtonePlaybackDeadline(req)?.toISOString(), first.expiresAt);
  assert.equal(startQtonePreview(req, response().res).expiresAt, first.expiresAt);
  assert.equal(new Date(first.expiresAt).getTime() - Date.now() <= 180_000, true);
});

for (const host of ["qtone.info", "monetix.it"]) {
  test(`${host} grants exactly three minutes and does not renew on reload`, (t) => {
    const startedAt = 1_800_000_000_000;
    let now = startedAt;
    t.mock.method(Date, "now", () => now);
    const created = response();
    const first = startQtonePreview(request("", host), created.res);
    assert.equal(first.remainingSeconds, 180);
    assert.equal(Date.parse(first.expiresAt), startedAt + 180_000);
    const cookie = created.cookies[0].split(";")[0];
    assert.match(cookie, host === "monetix.it" ? /^monetix_preview_session=/ : /^qtone_preview_session=/);
    now += 179_000;
    assert.equal(startQtonePreview(request(cookie, host), response().res).remainingSeconds, 1);
    assert.equal(getQtonePlaybackDeadline(request(cookie, host))?.getTime(), startedAt + 180_000);
    now += 1_000;
    const expired = startQtonePreview(request(cookie, host), response().res);
    assert.equal(expired.state, "expired");
    assert.equal(expired.canPlay, false);
    assert.equal(getQtonePlaybackDeadline(request(cookie, host)), null);
  });
}

test("legacy thirty-second previews gain three minutes from their original start", (t) => {
  const startedAt = 1_800_000_000_000;
  t.mock.method(Date, "now", () => startedAt + 60_000);
  const payload = Buffer.from(JSON.stringify({
    version: 1, startedAt, expiresAt: startedAt + 30_000, nonce: "synthetic-preview-nonce-only",
  })).toString("base64url");
  const signature = createHmac("sha256", process.env.SESSION_SECRET!)
    .update(`qtone-preview:v1:${payload}`).digest("hex");
  const state = startQtonePreview(request(`qtone_preview_session=${payload}.${signature}`, "qtone.info"), response().res);
  assert.equal(state.remainingSeconds, 120);
  assert.equal(state.state, "active");
});

test("a server-rejected paid cookie cannot be recovered by preview startup", () => {
  const created = response();
  setQtonePaidAccessCookie(request(), created.res, "revoked-order", new Date(Date.now() + 86400_000));
  const cookie = created.cookies[0].split(";")[0];
  assert.equal(startQtonePreview(request(cookie), response().res, true).state, "active");
});

test("radio playback uses an active membership and rejects tampered or absent access", () => {
  const created = response();
  const expiresAt = new Date(Date.now() + 30 * 86400_000);
  setQtonePaidAccessCookie(request(), created.res, "radio-member", expiresAt);
  const cookie = created.cookies[0].split(";")[0];
  assert.equal(getQtonePlaybackDeadline(request(cookie))?.toISOString(), expiresAt.toISOString());
  assert.equal(getQtonePlaybackDeadline(request()), null);
  assert.equal(getQtonePlaybackDeadline(request(cookie + "tampered")), null);
});
