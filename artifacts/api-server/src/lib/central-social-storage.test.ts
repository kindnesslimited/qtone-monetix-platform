import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import type { BrowserContext } from "playwright-core";
import {
  acquireBrowserProfile, browserProfileKey, browserProfileStatus, eraseSavedBrowserProfile,
} from "./remote-browser-profiles";
import { centralOperatorProfileScope } from "./central-social-policy";
import { QtoneObjectStorage } from "./qtone-object-storage";

test("operator fixture survives lease reacquisition, excludes simultaneous writers and clears saved state", {
  skip: process.env.RUN_CENTRAL_STORAGE_INTEGRATION !== "1", timeout: 90_000,
}, async () => {
  const scope = centralOperatorProfileScope(randomUUID());
  const fixture = { cookies: [{ name: "fixture-only", value: "not-a-provider-login" }], origins: [] };
  const storage = new QtoneObjectStorage(), digest = browserProfileKey(scope);
  let profile: Awaited<ReturnType<typeof acquireBrowserProfile>> | undefined;
  try {
    profile = await acquireBrowserProfile(scope);
    await profile.restore({ setStorageState: async () => undefined } as unknown as BrowserContext);
    await assert.rejects(acquireBrowserProfile(scope), { name: "BrowserProfileBusyError" });
    await profile.checkpoint({ storageState: async () => structuredClone(fixture) } as unknown as BrowserContext);
    assert.ok((await browserProfileStatus(scope)).savedAt);
    const [bytes] = await storage.browserProfileFile(digest, "state").download();
    assert.equal(bytes.includes(Buffer.from("not-a-provider-login")), false);
    await profile.release();
    profile = await acquireBrowserProfile(scope);
    let restored: unknown;
    await profile.restore({ setStorageState: async (state: unknown) => { restored = state; } } as unknown as BrowserContext);
    assert.deepEqual(restored, fixture);
    await profile.erase();
    assert.equal((await browserProfileStatus(scope)).savedAt, null);
    await eraseSavedBrowserProfile(scope);
  } finally {
    await profile?.release().catch(() => undefined);
    await Promise.all(["state", "lease"].map(kind =>
      storage.browserProfileFile(digest, kind as "state" | "lease").delete({ ignoreNotFound: true })));
  }
});
