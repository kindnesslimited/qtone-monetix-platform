import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  CENTRAL_SOCIAL_HOME, centralOperatorOwnerId, centralOperatorProfileScope,
  centralSocialProviders, isCentralSocialNavigation, isCentralSocialDocumentNavigation,
} from "./central-social-policy";
import { browserProfileKey, openBrowserProfile, sealBrowserProfile } from "./remote-browser-profiles";
import { launchVideoBrowser } from "./remote-browser-capture";
import { isPublicIpAddress } from "./remote-browser-address";

test("operator documents are limited to HTTPS social-provider and account domains", () => {
  for (const url of [...Object.values(CENTRAL_SOCIAL_HOME),
    "https://m.facebook.com/login/", "https://accountscenter.instagram.com/",
    "https://accountscenter.meta.com/", "https://x.com/i/flow/login",
    "https://www.tiktok.com/@example/video/123",
  ]) assert.equal(isCentralSocialNavigation(url), true, url);
  for (const url of [
    "https://instagram.com.evil.example/", "https://eviltiktok.com/",
    "https://x.com@evil.example/", "https://user:pass@instagram.com/",
    "http://www.instagram.com/", "https://www.instagram.com:444/",
    "https://127.0.0.1/", "http://169.254.169.254/", "file:///etc/passwd",
    "data:text/html,anything", "javascript:alert(1)", "https://accounts.google.com/",
  ]) assert.equal(isCentralSocialNavigation(url), false, url);
});

test("embedded verification documents do not inherit the address-bar allowlist", () => {
  const challenge = "https://verification.example.test/challenge";
  assert.equal(isCentralSocialDocumentNavigation(challenge, false), true);
  assert.equal(isCentralSocialDocumentNavigation(challenge, true), false);
  assert.equal(isCentralSocialDocumentNavigation("https://www.facebook.com/two_step_verification/authentication/", true), true);
  for (const url of ["http://verification.example.test/", "https://user:password@verification.example.test/",
    "https://verification.example.test:444/", "file:///etc/passwd", "javascript:alert(1)"]) {
    assert.equal(isCentralSocialDocumentNavigation(url, false), false, url);
  }
});

test("Chromium renders a cross-origin verification frame while blocking an external top-level page", {
  skip: process.env.RUN_BROWSER_INTEGRATION !== "1", timeout: 45_000,
}, async () => {
  const worker = await launchVideoBrowser("/repl/tools/bin/chromium", { width: 390, height: 700 }, isPublicIpAddress);
  try {
    const blocked: string[] = [];
    await worker.context.route("**/*", async route => {
      const request = route.request();
      if (request.isNavigationRequest() &&
        !isCentralSocialDocumentNavigation(request.url(), request.frame().parentFrame() === null)) {
        blocked.push(request.url());
        await route.abort("blockedbyclient");
      } else if (request.url() === "https://www.facebook.com/fixture") {
        await route.fulfill({ contentType: "text/html",
          body: '<iframe src="https://verification.example.test/challenge"></iframe>' });
      } else if (request.url() === "https://verification.example.test/challenge") {
        await route.fulfill({ contentType: "text/html", body: "<p>Verification fixture ready</p>" });
      } else await route.abort();
    });
    const page = await worker.context.newPage();
    await page.goto("https://www.facebook.com/fixture");
    assert.equal(await page.frameLocator("iframe").locator("p").innerText(), "Verification fixture ready");
    await assert.rejects(page.goto("https://outside.example.test/"), /ERR_BLOCKED_BY_CLIENT/);
    assert.deepEqual(blocked, ["https://outside.example.test/"]);
    // Document compatibility does not remove the independent egress boundary.
    for (const ip of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "::1"]) {
      assert.equal(isPublicIpAddress(ip), false, ip);
    }
  } finally { await worker.cleanup(); }
});

test("one revision shares only the operator namespace, never a member's private namespace", () => {
  const revision = randomUUID(), scope = centralOperatorProfileScope(revision);
  const fixtureSecret = "central-profile-test-key-not-used-by-the-app";
  const shared = browserProfileKey(scope, fixtureSecret);
  assert.equal(shared, browserProfileKey(centralOperatorProfileScope(revision), fixtureSecret));
  for (const owner of ["qtone:member-a:device-a", "monetix:member-a:device-a", "qtone:central-admin:test-session"]) {
    assert.notEqual(shared, browserProfileKey(owner, fixtureSecret));
  }
  const replacement = browserProfileKey(centralOperatorProfileScope(randomUUID()), fixtureSecret);
  const state = { cookies: [{ name: "fixture", value: "not-a-real-login" }], origins: [] };
  const encrypted = sealBrowserProfile(state, shared, fixtureSecret);
  assert.equal(encrypted.includes(Buffer.from("not-a-real-login")), false);
  assert.throws(() => openBrowserProfile(encrypted, replacement, fixtureSecret));
  assert.deepEqual(openBrowserProfile(encrypted, shared, fixtureSecret), state);
  assert.throws(() => centralOperatorProfileScope("../../private-member"));
});

test("a member cannot enable central access by selecting another provider", () => {
  assert.equal(centralSocialProviders.length, 4);
  for (const provider of centralSocialProviders) {
    assert.equal(provider.memberAccess, "disabled");
    assert.ok(provider.reason.length > 10);
  }
  assert.equal(centralOperatorOwnerId({
    revision: randomUUID(), administratorId: "fixture-admin", administratorSessionId: "fixture-session",
  }), "central-admin:fixture-session");
});
