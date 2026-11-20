import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { sealBrowserLaunch, openBrowserLaunch, browserLaunchSocketTicket, validBrowserLaunchSocketTicket, type BrowserLaunchTicket } from "./browser-launch-ticket";

const secret = "a-test-only-key-not-used-by-the-application";
const create = (): BrowserLaunchTicket => ({
  sessionId: randomUUID(), ownerId: "isolated-test-owner", origin: "https://qtone.example",
  market: "qtone", url: "https://www.snapchat.com/add/example", viewport: { width: 390, height: 700, mobile: true },
  expires: Date.now() + 600_000,
});
test("a fresh process can verify a launch without a local session map", () => {
  const launch = create(), cookie = sealBrowserLaunch(launch, secret);
  assert.deepEqual(openBrowserLaunch(cookie, launch.sessionId, launch.origin, secret), launch);
  assert.ok(!cookie.includes(launch.ownerId));
  assert.ok(!cookie.includes("snapchat"));
});
test("launch authorization cannot change owner, market, origin, session or key", () => {
  const launch = create(), cookie = sealBrowserLaunch(launch, secret);
  assert.equal(openBrowserLaunch(cookie, randomUUID(), launch.origin, secret), null);
  assert.equal(openBrowserLaunch(cookie, launch.sessionId, "https://monetix.example", secret), null);
  assert.equal(openBrowserLaunch(cookie, launch.sessionId, launch.origin, "wrong-key"), null);
  const index = 30, tampered = cookie.slice(0, index) + (cookie[index] === "A" ? "B" : "A") + cookie.slice(index + 1);
  assert.equal(openBrowserLaunch(tampered, launch.sessionId, launch.origin, secret), null);
  assert.equal(openBrowserLaunch(sealBrowserLaunch({ ...launch, expires: Date.now() - 1 }, secret), launch.sessionId, launch.origin, secret), null);
});
test("WebSocket authorization is short-lived and bound to its cookie and origin", () => {
  const launch = create(), cookie = sealBrowserLaunch(launch, secret);
  const ticket = browserLaunchSocketTicket(cookie, launch.origin, secret);
  assert.equal(validBrowserLaunchSocketTicket(ticket, cookie, launch.origin, secret), true);
  assert.equal(validBrowserLaunchSocketTicket(ticket, "another-cookie", launch.origin, secret), false);
  assert.equal(validBrowserLaunchSocketTicket(ticket, cookie, "https://another.example", secret), false);
  assert.equal(validBrowserLaunchSocketTicket(browserLaunchSocketTicket(cookie, launch.origin, secret, Date.now() - 1), cookie, launch.origin, secret), false);
});
test("malformed launch payloads and non-web destinations fail closed", () => {
  const launch = create();
  for (const url of ["javascript:alert(1)", "file:///etc/passwd", "https://user:password@example.org/"]) {
    assert.equal(openBrowserLaunch(sealBrowserLaunch({ ...launch, url }, secret), launch.sessionId, launch.origin, secret), null);
  }
  assert.equal(openBrowserLaunch("launch1.invalid", launch.sessionId, launch.origin, secret), null);
});
