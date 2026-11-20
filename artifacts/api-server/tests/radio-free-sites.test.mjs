import assert from "node:assert/strict";
import test from "node:test";
import { allowedFreeListenerDomain, isApprovedFreeListenerDomain } from "../src/lib/radio-free-sites.ts";

test("keeps B&B behind Monetix paid access while retaining the approved EFM site", () => {
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", "https://bbkigali.com", undefined), null);
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", "https://www.bbkigali.com", undefined), null);
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", "https://web.bbkigali.com", undefined), null);
  assert.equal(allowedFreeListenerDomain("efm-tanzania", "https://efmtz.info", undefined), "efmtz.info");
  assert.equal(allowedFreeListenerDomain("efm-tanzania", "https://www.efmtz.info", undefined), "www.efmtz.info");
});

test("denies other stations, unrelated origins, lookalikes, and unapproved subdomains", () => {
  assert.equal(allowedFreeListenerDomain("efm-tanzania", "https://bbkigali.com", undefined), null);
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", "https://bbkigali.com.attacker.test", undefined), null);
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", "https://listen.bbkigali.com", undefined), null);
  assert.equal(allowedFreeListenerDomain("unknown", "https://bbkigali.com", undefined), null);
});

test("uses the referrer only when Origin is absent or null", () => {
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", undefined, "https://bbkigali.com/listen"), null);
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", "null", "https://bbkigali.com/listen"), null);
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", "https://attacker.test", "https://bbkigali.com"), null);
});

test("rejects non-web URLs and confirms Icecast proof domains use the same allowlist", () => {
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", "javascript:alert(1)", undefined), null);
  assert.equal(allowedFreeListenerDomain("bb-kigali-fm", "https://user@bbkigali.com", undefined), null);
  assert.equal(isApprovedFreeListenerDomain("bb-kigali-fm", "bbkigali.com"), false);
  assert.equal(isApprovedFreeListenerDomain("efm-tanzania", "bbkigali.com"), false);
  assert.equal(isApprovedFreeListenerDomain("efm-tanzania", "efmtz.info"), true);
});
