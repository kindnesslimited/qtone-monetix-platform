import assert from "node:assert/strict";
import test from "node:test";
import {
  detectSocialBrowserProvider,
  isSocialBrowserProvider,
  resolveSocialBrowserAddress,
  socialBrowserSearchUrl,
  validateSocialBrowserUrl,
  resolveCreatorBrowserLink,
  resolveCreatorWebsiteEmbedUrl,
} from "./social-browser";

test("only supported provider destinations are accepted over HTTPS", () => {
  assert.equal(validateSocialBrowserUrl("instagram", "https://www.instagram.com/alynsano/"), "https://www.instagram.com/alynsano/");
  assert.equal(validateSocialBrowserUrl("youtube", "https://youtu.be/abc12345678"), "https://youtu.be/abc12345678");
  assert.equal(validateSocialBrowserUrl("instagram", "http://instagram.com/alynsano"), null);
  assert.equal(validateSocialBrowserUrl("instagram", "https://instagram.com.evil.example/alynsano"), null);
  assert.equal(validateSocialBrowserUrl("instagram", "https://user:pass@instagram.com/alynsano"), null);
  assert.equal(validateSocialBrowserUrl("x", "https://x.com:444/home"), null);
});

test("search submits query text to the selected provider without opening arbitrary hosts", () => {
  assert.equal(socialBrowserSearchUrl("youtube", "@alynsano"), "https://www.youtube.com/@alynsano");
  assert.equal(socialBrowserSearchUrl("instagram", "Alyn Sano"), "https://www.instagram.com/explore/search/keyword/?q=Alyn%20Sano");
  assert.equal(socialBrowserSearchUrl("instagram", "alynsano"), "https://www.instagram.com/explore/search/keyword/?q=alynsano");
  assert.equal(socialBrowserSearchUrl("tiktok", "music Kigali"), "https://www.tiktok.com/search?q=music%20Kigali");
  assert.equal(socialBrowserSearchUrl("snapchat", "Alyn Sano"), null);
  assert.equal(socialBrowserSearchUrl("facebook", "   "), null);
});

test("provider validation accepts only the known social services", () => {
  assert.equal(isSocialBrowserProvider("instagram"), true);
  assert.equal(isSocialBrowserProvider("mail.example"), false);
});

test("creator profile destinations remain on the registered social platform", () => {
  assert.equal(validateSocialBrowserUrl("instagram", "https://www.instagram.com/alynsano/"), "https://www.instagram.com/alynsano/");
  assert.equal(validateSocialBrowserUrl("instagram", "https://instagram.com.evil.example/"), null);
  assert.equal(detectSocialBrowserProvider("https://x.com/another_creator"), "x");
  assert.equal(detectSocialBrowserProvider("https://example.org/"), null);
});

test("browser bar accepts HTTPS websites beyond social platforms", () => {
  assert.equal(resolveSocialBrowserAddress("google.com"), "https://google.com/");
  assert.equal(resolveSocialBrowserAddress("https://example.org/path?q=1"), "https://example.org/path?q=1");
  assert.equal(resolveSocialBrowserAddress("http://example.org/path"), "https://example.org/path");
});

test("browser bar sends search phrases to Google and @handles to the current platform", () => {
  assert.equal(
    resolveSocialBrowserAddress("creator music Kigali"),
    "https://www.google.com/search?q=creator%20music%20Kigali",
  );
  assert.equal(
    resolveSocialBrowserAddress("@alynsano", "instagram"),
    "https://www.instagram.com/alynsano/",
  );
});

test("browser bar rejects unsafe schemes and embedded credentials", () => {
  assert.equal(resolveSocialBrowserAddress("javascript:alert(1)"), null);
  assert.equal(resolveSocialBrowserAddress("data:text/html,hi"), null);
  assert.equal(resolveSocialBrowserAddress("https://name:password@example.org/"), null);
});

test("Website and Other creator links use the same browser without an embed filter", () => {
  assert.deepEqual(resolveCreatorBrowserLink("website", "https://example.org/creator?q=1"), { platform: "web", url: "https://example.org/creator?q=1" });
  assert.deepEqual(resolveCreatorBrowserLink("other", "https://news.example.org/channel"), { platform: "web", url: "https://news.example.org/channel" });
  assert.equal(resolveCreatorBrowserLink("website", "javascript:alert(1)"), null);
});

test("website iframe destinations require public HTTPS hostnames", () => {
  assert.equal(resolveCreatorWebsiteEmbedUrl("https://bbkigali.com/"), "https://bbkigali.com/");
  assert.equal(resolveCreatorWebsiteEmbedUrl("http://example.org/about"), "https://example.org/about");
  assert.equal(resolveCreatorWebsiteEmbedUrl("http://localhost:5173/"), null);
  assert.equal(resolveCreatorWebsiteEmbedUrl("https://192.168.1.10/"), null);
  assert.equal(resolveCreatorWebsiteEmbedUrl("https://service.internal/"), null);
  assert.equal(resolveCreatorWebsiteEmbedUrl("javascript:alert(1)"), null);
});
test("registered social share links retain their original path and query", () => {
  assert.deepEqual(resolveCreatorBrowserLink("snapchat", "https://snapchat.com/t/share-code"), { platform: "snapchat", url: "https://snapchat.com/t/share-code" });
  assert.deepEqual(resolveCreatorBrowserLink("instagram", "https://www.instagram.com/example/?utm_source=qr"), {
    platform: "instagram", url: "https://www.instagram.com/example/?utm_source=qr",
  });
});
