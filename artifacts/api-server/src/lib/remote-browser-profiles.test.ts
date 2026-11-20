import assert from "node:assert/strict";
import test from "node:test";
import { acquireBrowserProfile, browserProfileKey, openBrowserProfile, sealBrowserProfile } from "./remote-browser-profiles";
import { randomUUID } from "node:crypto";
import { launchVideoBrowser } from "./remote-browser-capture";
import { QtoneObjectStorage } from "./qtone-object-storage";
import { isPublicIpAddress } from "./remote-browser-address";
import { renderVideoViewer } from "./remote-browser-viewer";

const secret = "public-fixture-key-not-a-real-secret";
const state = { cookies: [{ name: "fixture", value: "test-only-cookie" }], origins: [] };
test("saved browser credentials are encrypted, owner-bound and tamper-evident", () => {
  const a = browserProfileKey("fixture-a", secret), b = browserProfileKey("fixture-b", secret);
  assert.notEqual(a, b);
  const bytes = sealBrowserProfile(state, a, secret);
  assert.equal(bytes.includes(Buffer.from("test-only-cookie")), false);
  assert.deepEqual(openBrowserProfile(bytes, a, secret), state);
  assert.throws(() => openBrowserProfile(bytes, b, secret));
  assert.throws(() => openBrowserProfile(bytes, a, secret + "changed"));
  bytes[bytes.length - 1] ^= 1;
  assert.throws(() => openBrowserProfile(bytes, a, secret));
});
test("private IPv4 cannot escape through hex-mapped IPv6 or transition tunnels", () => {
  for (const ip of ["::ffff:7f00:1", "::ffff:c0a8:101", "0:0:0:0:0:ffff:0a00:0001", "2002:7f00:1::1", "1.1.1.999"]) {
    assert.equal(isPublicIpAddress(ip), false, ip);
  }
  assert.equal(isPublicIpAddress("::ffff:808:808"), true);
});
test("video viewer keeps each brand's colors and uses continuous media with mobile controls", () => {
  for (const market of ["qtone", "monetix"] as const) {
    const html = renderVideoViewer({ sessionId: "fixture", ticket: "fixture-ticket", market });
    assert.ok(html.includes("<video"));
    assert.ok(html.includes("ManagedMediaSource"));
    assert.ok(html.includes("pointercancel"));
    assert.ok(html.includes("New tab"));
    assert.ok(html.includes("Sound off"));
    assert.ok(html.includes(market === "qtone" ? "#3b2318" : "#0b3526"));
    assert.equal(html.includes("<img"), false);
    assert.equal(html.includes("Session time remaining"), false);
  }
});

test("private cookies and login storage survive a fresh Chromium process without crossing users", {
  skip: process.env.RUN_BROWSER_INTEGRATION !== "1", timeout: 120_000,
}, async () => {
  const owners = [`fixture-browser-a:${randomUUID()}`, `fixture-browser-b:${randomUUID()}`];
  let a: Awaited<ReturnType<typeof launchVideoBrowser>> | undefined;
  let b: Awaited<ReturnType<typeof launchVideoBrowser>> | undefined;
  let profileA: Awaited<ReturnType<typeof acquireBrowserProfile>> | undefined;
  let profileB: Awaited<ReturnType<typeof acquireBrowserProfile>> | undefined;
  const launch = () => launchVideoBrowser("/repl/tools/bin/chromium", { width: 390, height: 700 }, isPublicIpAddress);
  try {
    profileA = await acquireBrowserProfile(owners[0]);
    await assert.rejects(acquireBrowserProfile(owners[0]), /already open/);
    a = await launch(); await profileA.restore(a.context);
    profileB = await acquireBrowserProfile(owners[1]);
    b = await launch(); await profileB.restore(b.context);
    const pageA = a.context.pages().find(page => page !== a!.capturePage)!;
    const pageB = b.context.pages().find(page => page !== b!.capturePage)!;
    await Promise.all([pageA.goto("https://example.com"), pageB.goto("https://example.com")]);
    await a.context.addCookies([{ name: "fixture-login", value: "fixture-a", domain: "example.com", path: "/", secure: true, httpOnly: true }]);
    await pageA.evaluate(async () => {
      const scope = globalThis as any;
      scope.localStorage.setItem("fixture-login", "fixture-a");
      await new Promise<void>((resolve, reject) => {
        const open = scope.indexedDB.open("qtone-browser-fixture", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("tokens");
        open.onerror = reject;
        open.onsuccess = () => {
          const db = open.result, tx = db.transaction("tokens", "readwrite");
          tx.objectStore("tokens").put("fixture-a", "login");
          tx.oncomplete = () => { db.close(); resolve(); };
        };
      });
    });
    assert.equal((await b.context.cookies()).some(c => c.name === "fixture-login"), false);
    assert.equal(await pageB.evaluate(() => (globalThis as any).localStorage.getItem("fixture-login")), null);
    await profileA.checkpoint(a.context);
    await a.cleanup(); a = undefined;
    await profileA.release(); profileA = undefined;

    profileA = await acquireBrowserProfile(owners[0]);
    a = await launch(); await profileA.restore(a.context);
    assert.equal((await a.context.cookies()).find(c => c.name === "fixture-login")?.value, "fixture-a");
    const restored = a.context.pages().find(page => page !== a!.capturePage)!;
    await restored.goto("https://example.com");
    assert.equal(await restored.evaluate(() => (globalThis as any).localStorage.getItem("fixture-login")), "fixture-a");
    assert.equal(await restored.evaluate(async () => new Promise(resolve => {
      const open = (globalThis as any).indexedDB.open("qtone-browser-fixture", 1);
      open.onsuccess = () => {
        const db = open.result, get = db.transaction("tokens").objectStore("tokens").get("login");
        get.onsuccess = () => { db.close(); resolve(get.result); };
      };
    })), "fixture-a");
    await a.context.setStorageState({ cookies: [], origins: [] });
    await profileA.checkpoint(a.context);
    await a.cleanup(); a = undefined;
    await profileA.release(); profileA = undefined;
    profileA = await acquireBrowserProfile(owners[0]);
    a = await launch(); await profileA.restore(a.context);
    assert.equal((await a.context.cookies()).some(c => c.name === "fixture-login"), false, "a website logout must remain logged out after restarting");
    assert.equal((await b.context.cookies()).some(c => c.name === "fixture-login"), false);
  } finally {
    await a?.cleanup(); await b?.cleanup();
    await profileA?.release(); await profileB?.release();
    const storage = new QtoneObjectStorage();
    for (const owner of owners) for (const kind of ["state", "lease"] as const)
      await storage.browserProfileFile(browserProfileKey(owner), kind).delete({ ignoreNotFound: true });
  }
});
