import assert from "node:assert/strict";
import test from "node:test";
import { getQtoneSocialEmbedUrl } from "./social-embed";

test("public X posts stay in official embeds while profiles and lookalike hosts are rejected", () => {
  assert.equal(getQtoneSocialEmbedUrl({ provider: "x", sourceUrl: "https://x.com/example/status/123456", contentType: "image" }),
    "https://platform.twitter.com/embed/Tweet.html?id=123456&dnt=true");
  assert.equal(getQtoneSocialEmbedUrl({ provider: "x", sourceUrl: "https://x.com/example", contentType: "image" }), null);
  assert.equal(getQtoneSocialEmbedUrl({ provider: "x", sourceUrl: "https://x.com.evil.example/example/status/123456", contentType: "image" }), null);
  assert.equal(getQtoneSocialEmbedUrl({ embedUrl: "https://platform.twitter.com/unsafe", contentType: "image" }), null);
  assert.equal(getQtoneSocialEmbedUrl({ embedUrl: "https://username:password@platform.twitter.com/embed/Tweet.html?id=123", contentType: "image" }), null);
});

test("Instagram profile and login pages are not treated as embeddable posts", () => {
  assert.equal(getQtoneSocialEmbedUrl({
    provider: "instagram",
    embedUrl: "https://www.instagram.com/alynsano/",
    sourceUrl: "https://www.instagram.com/alynsano/",
    contentType: "video",
  }), null);

  assert.equal(getQtoneSocialEmbedUrl({
    provider: "instagram",
    embedUrl: "https://www.instagram.com/accounts/login/",
    sourceUrl: "https://www.instagram.com/accounts/login/",
    contentType: "video",
  }), null);
});

test("saved provider pages cannot masquerade as official players", () => {
  for (const embedUrl of ["https://www.youtube.com/watch?v=abcdefghijk", "https://www.tiktok.com/@example", "https://www.facebook.com/example", "https://www.facebook.com/plugins/video.php?href=https://evil.example/post"]) {
    assert.equal(getQtoneSocialEmbedUrl({ embedUrl, contentType: "video" }), null);
  }
  assert.equal(getQtoneSocialEmbedUrl({ provider: "facebook", sourceUrl: "https://www.facebook.com/example", contentType: "video" }), null);
});

test("public Instagram posts and reels use their official post embed URLs", () => {
  assert.equal(getQtoneSocialEmbedUrl({
    provider: "instagram",
    embedUrl: "https://www.instagram.com/p/Abc123_XyZ/embed/",
    sourceUrl: "https://www.instagram.com/p/Abc123_XyZ/",
    contentType: "image",
  }), "https://www.instagram.com/p/Abc123_XyZ/embed/");

  assert.equal(getQtoneSocialEmbedUrl({
    provider: "instagram",
    sourceUrl: "https://www.instagram.com/reel/Abc123_XyZ/",
    contentType: "video",
  }), "https://www.instagram.com/reel/Abc123_XyZ/embed/");
});

test("supported video posts stay on provider-owned in-app player hosts", () => {
  assert.equal(getQtoneSocialEmbedUrl({
    provider: "youtube",
    sourceUrl: "https://www.youtube.com/watch?v=abc123XYZ_0",
    contentType: "video",
  }), "https://www.youtube-nocookie.com/embed/abc123XYZ_0?rel=0&playsinline=1");
  assert.equal(getQtoneSocialEmbedUrl({
    provider: "tiktok",
    sourceUrl: "https://www.tiktok.com/@creator/video/1234567890123456789",
    contentType: "short_video",
  }), "https://www.tiktok.com/embed/v2/1234567890123456789");
  assert.equal(getQtoneSocialEmbedUrl({
    provider: "facebook",
    sourceUrl: "https://www.facebook.com/example/videos/123456789/",
    contentType: "video",
  }), "https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Fexample%2Fvideos%2F123456789%2F&show_text=false");
  assert.equal(getQtoneSocialEmbedUrl({
    provider: "youtube",
    sourceUrl: "https://youtube.com.evil.example/watch?v=abc123XYZ_0",
    contentType: "video",
  }), null);
  assert.equal(getQtoneSocialEmbedUrl({
    provider: "tiktok",
    sourceUrl: "https://www.tiktok.com/@creator",
    contentType: "video",
  }), null);
  assert.equal(getQtoneSocialEmbedUrl({
    provider: "snapchat",
    sourceUrl: "https://www.snapchat.com/spotlight/Abc_123-xyz",
    contentType: "short_video",
  }), "https://www.snapchat.com/spotlight/Abc_123-xyz/embed");
  assert.equal(getQtoneSocialEmbedUrl({
    provider: "snapchat",
    sourceUrl: "https://snapchat.com.evil.example/spotlight/Abc_123-xyz",
    contentType: "short_video",
  }), null);
});
