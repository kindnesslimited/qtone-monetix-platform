import assert from "node:assert/strict";
import test from "node:test";
import { resolveCreatorSocialContent as resolve } from "./social-link-resolver";

test("all saved social profiles resolve to their in-app imported catalogue", () => {
  for (const [provider, url] of [
    ["instagram", "https://www.instagram.com/bbkigalifm"],
    ["facebook", "https://www.facebook.com/bbkigalifm"],
    ["tiktok", "https://www.tiktok.com/@bbkigalifm"],
    ["youtube", "https://www.youtube.com/@bbkigalifm"],
    ["x", "https://x.com/bbkigalifm"],
    ["snapchat", "https://www.snapchat.com/add/example"],
  ]) assert.equal(resolve(provider, url).kind, "profile", url);
});

test("independent public posts do not require account import", () => {
  for (const [provider, url] of [
    ["instagram", "https://www.instagram.com/reel/Abc123/"],
    ["facebook", "https://www.facebook.com/bbkigalifm/posts/123456"],
    ["tiktok", "https://www.tiktok.com/@example/video/123456"],
    ["youtube", "https://www.youtube.com/watch?v=vJVemshImoE"],
    ["x", "https://x.com/example/status/123456"],
  ]) {
    const result = resolve(provider, url);
    assert.equal(result.kind, "post", url);
    assert.ok(result.kind === "post" && result.embedUrl.startsWith("https://"));
  }
});

test("unsupported sites stay in-app and login, short links and private pages are not fake players", () => {
  assert.equal(resolve("website", "https://bbkigali.com/").kind, "unavailable");
  assert.equal(resolve("instagram", "https://www.instagram.com/accounts/login/").kind, "unavailable");
  assert.equal(resolve("facebook", "https://fb.watch/shortcode").kind, "unavailable");
});

test("reject credentials, local/private addresses, lookalikes, wrong platforms and unsafe schemes", () => {
  for (const url of ["javascript:alert(1)", "https://a:b@example.com/", "https://127.0.0.1/", "https://[::1]/", "https://host.internal/", "https://example.com:444/"]) {
    assert.equal(resolve("website", url).kind, "invalid", url);
  }
  assert.equal(resolve("instagram", "https://instagram.com.evil.example/alynsano/").kind, "invalid");
  assert.equal(resolve("instagram", "https://youtube.com/watch?v=abcdefghijk").kind, "invalid");
});
