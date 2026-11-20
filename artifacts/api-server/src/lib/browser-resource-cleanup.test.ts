import assert from "node:assert/strict";
import test from "node:test";
import { removeClosedBrowserDirectory } from "./browser-resource-cleanup";
import type { rm } from "node:fs/promises";

test("browser cleanup retries Chromium's late profile writes", async () => {
  let called = false;
  await removeClosedBrowserDirectory("/tmp/test-only-profile", (async (directory, options) => {
    called = true;
    assert.equal(directory, "/tmp/test-only-profile");
    assert.deepEqual(options, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }) as typeof rm);
  assert.ok(called);
});

test("an exhausted ENOTEMPTY cleanup never rejects into the shared radio server", async () => {
  await assert.doesNotReject(removeClosedBrowserDirectory("/tmp/test-only-profile", (async () => {
    throw Object.assign(new Error("fixture"), { code: "ENOTEMPTY" });
  }) as typeof rm));
});
