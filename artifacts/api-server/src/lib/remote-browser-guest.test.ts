import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import { guestBrowserOwnerId } from "./remote-browser-guest";

const fixtureSecret = "non-secret-unit-test-guest-signing-key";
function request(cookie?: string): Request {
  return {
    ip: "203.0.113.50", headers: { cookie }, protocol: "https",
    get: () => undefined,
  } as unknown as Request;
}
function response() {
  let cookie = "";
  const res = { cookie: (name: string, value: string, options: Record<string, unknown>) => {
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.path, "/api/qtone/social-browser");
    cookie = `${name}=${value}`;
  } } as unknown as Response;
  return { res, getCookie: () => cookie };
}

test("guests behind the same network receive separate signed browser identities", () => {
  const first = response(), second = response();
  const firstId = guestBrowserOwnerId(request(), first.res, fixtureSecret);
  const secondId = guestBrowserOwnerId(request(), second.res, fixtureSecret);
  assert.notEqual(firstId, secondId);
  assert.equal(guestBrowserOwnerId(request(first.getCookie()), response().res, fixtureSecret), firstId);
  assert.match(firstId, /^guest:[a-f0-9]{64}$/);
});

test("a modified guest cookie cannot select another browser session", () => {
  const first = response();
  const firstId = guestBrowserOwnerId(request(), first.res, fixtureSecret);
  assert.notEqual(guestBrowserOwnerId(request(`${first.getCookie()}changed`), response().res, fixtureSecret), firstId);
});
