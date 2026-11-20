import assert from "node:assert/strict";
import test from "node:test";
import { browserNavigationFeedback } from "./browser-navigation-feedback";

test("website failures are distinct from browser startup failures", () => {
  assert.match(browserNavigationFeedback(429), /website.*HTTP 429/);
  assert.match(browserNavigationFeedback(403), /website declined.*HTTP 403/);
  assert.match(browserNavigationFeedback(404), /HTTP 404/);
  assert.match(browserNavigationFeedback(undefined, "net::ERR_NAME_NOT_RESOLVED"), /address not found/);
  assert.match(browserNavigationFeedback(undefined, "Timeout 30000ms exceeded"), /taking too long/);
});
test("private exception text never appears in website feedback", () => {
  const privateText = "https://customer:password@example.org/private?token=private";
  assert.ok(!browserNavigationFeedback(undefined, privateText).includes(privateText));
  assert.ok(!browserNavigationFeedback(undefined, privateText).includes("password"));
});
