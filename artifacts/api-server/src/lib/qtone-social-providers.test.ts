import assert from "node:assert/strict";
import test from "node:test";
import { callbackRedirect, fetchProviderAccount, fetchProviderPosts, instagramConfig, makeAuthorizationUrl } from "./qtone-social-providers";

test("Monetix creators return to their own Studio after the shared provider callback", () => {
  const redirect = new URL(callbackRedirect("facebook", "page_selection", "saved-connection", "monetix"));
  assert.equal(redirect.origin, "https://monetix.it");
  assert.equal(redirect.pathname, "/studio");
  assert.equal(redirect.searchParams.get("connectionId"), "saved-connection");
  assert.equal(redirect.searchParams.get("provider"), "facebook");
});

test("Instagram Login requires dedicated credentials and never substitutes the parent Meta app", () => {
  assert.equal(instagramConfig({ META_APP_ID: "parent-id", META_APP_SECRET: "parent-secret" }), null);
  assert.equal(instagramConfig({ INSTAGRAM_APP_ID: "instagram-id", META_APP_SECRET: "parent-secret" }), null);
  assert.equal(instagramConfig({ INSTAGRAM_APP_ID: " ", INSTAGRAM_APP_SECRET: "instagram-secret" }), null);
  assert.deepEqual(instagramConfig({
    INSTAGRAM_APP_ID: "  instagram-id  ",
    INSTAGRAM_APP_SECRET: "  instagram-secret  ",
    META_APP_ID: "parent-id",
    META_APP_SECRET: "parent-secret",
  }), { clientId: "instagram-id", clientSecret: "instagram-secret" });
});

test("successful social authorization returns the saved connection reference for automatic import", () => {
  const redirect = new URL(callbackRedirect("instagram", "connected", "connection-test-id"));
  assert.equal(redirect.pathname, "/studio");
  assert.equal(redirect.searchParams.get("connection"), "connected");
  assert.equal(redirect.searchParams.get("provider"), "instagram");
  assert.equal(redirect.searchParams.get("connectionId"), "connection-test-id");
});

test("Instagram returns its owner to that creator profile after authorization", () => {
  const redirect = new URL(callbackRedirect(
    "instagram",
    "connected",
    "connection-test-id",
    "qtone",
    "/creator/junior_rumaga",
  ));
  assert.equal(redirect.pathname, "/creator/junior_rumaga");
  assert.equal(redirect.searchParams.get("connection"), "connected");
});

test("Instagram account media maps public posts and reels to in-app embeds", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request) => {
    const target = new URL(String(url));
    assert.equal(target.origin, "https://graph.instagram.com");
    assert.equal(target.pathname, "/unit-account/media");
    assert.equal(target.searchParams.get("limit"), "50");
    return Response.json({ data: [
      { id: "photo-1", caption: "Public photo", media_type: "IMAGE", permalink: "https://www.instagram.com/p/Photo123/", timestamp: "2026-10-26T08:00:00Z" },
      { id: "reel-1", caption: "Public reel", media_type: "VIDEO", permalink: "https://www.instagram.com/reel/Reel123/", timestamp: "2026-10-26T09:00:00Z" },
      { id: "no-permalink", media_type: "IMAGE" },
    ] });
  });
  const posts = await fetchProviderPosts("instagram", "unit-test-token", "unit-account");
  assert.equal(posts.length, 2);
  assert.equal(posts[0].contentType, "image");
  assert.equal(posts[0].embedUrl, "https://www.instagram.com/p/Photo123/embed/");
  assert.equal(posts[1].contentType, "video");
  assert.equal(posts[1].embedUrl, "https://www.instagram.com/reel/Reel123/embed/");
});

// Run URL checks only with isolated fixture credentials, never real workspace values.
test("social authorization asks providers to show account selection again", {
  skip: process.env.QTONE_PROVIDER_TEST_FIXTURES !== "1",
}, () => {
  const google = new URL(makeAuthorizationUrl("youtube", "unit-state"));
  assert.equal(google.searchParams.get("prompt"), "select_account consent");
  const instagram = new URL(makeAuthorizationUrl("instagram", "unit-state"));
  assert.equal(instagram.searchParams.get("force_reauth"), "true");
  assert.equal(instagram.searchParams.get("client_id"), "fixture-instagram-id");
  assert.equal(instagram.searchParams.get("scope"), "instagram_business_basic");
  const tiktok = new URL(makeAuthorizationUrl("tiktok", "unit-state"));
  assert.equal(tiktok.searchParams.get("disable_auto_auth"), "1");
  assert.equal(tiktok.searchParams.get("client_key"), "fixture-tiktok-key");
  assert.equal(tiktok.searchParams.has("client_id"), false);
  assert.equal(tiktok.searchParams.get("scope"), "user.info.basic,video.list");
  for (const url of [google, instagram, tiktok]) {
    assert.equal(url.searchParams.get("state"), "unit-state");
    assert.ok(url.searchParams.get("redirect_uri")?.endsWith("/callback"));
    assert.equal(url.searchParams.has("client_secret"), false);
  }
});

test("TikTok basic account lookup uses GET and accepts its success envelope", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const target = new URL(String(url));
    assert.equal(target.pathname, "/v2/user/info/");
    assert.equal(target.searchParams.get("fields"), "open_id,display_name,avatar_url");
    assert.equal(init?.method, "GET");
    assert.equal(init?.body, undefined);
    return Response.json({
      data: { user: { open_id: "unit-account", display_name: "B&B Kigali" } },
      error: { code: "ok", message: "", log_id: "unit-log" },
    });
  });
  const account = await fetchProviderAccount("tiktok", "unit-test-token");
  assert.equal(account.providerAccountId, "unit-account");
  assert.equal(account.displayName, "B&B Kigali");
  assert.equal(account.profileUrl, "https://www.tiktok.com/");
  assert.deepEqual(account.scopes, ["user.info.basic", "video.list"]);
});

test("TikTok video list accepts error.code ok and maps official embeds", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(new URL(String(url)).pathname, "/v2/video/list/");
    assert.equal(init?.method, "POST");
    return Response.json({
      data: { videos: [{
        id: "1234567890123456789", title: "Studio clip",
        share_url: "https://www.tiktok.com/@bbfmkigali/video/1234567890123456789",
        embed_link: "https://www.tiktok.com/embed/v2/1234567890123456789",
        create_time: 1700000000,
      }] },
      error: { code: "ok", message: "" },
    });
  });
  const posts = await fetchProviderPosts("tiktok", "unit-test-token", "unit-account");
  assert.equal(posts.length, 1);
  assert.equal(posts[0].contentType, "short_video");
  assert.equal(posts[0].externalPostId, "1234567890123456789");
});

test("TikTok API error envelopes and failed HTTP responses are rejected", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: "access_token_invalid", message: "Do not expose provider payloads" } }));
  await assert.rejects(fetchProviderAccount("tiktok", "unit-test-token"), /social provider did not accept/);
  fetchMock.mock.mockImplementation(async () => Response.json({ error: { code: "ok" } }, { status: 503 }));
  await assert.rejects(fetchProviderAccount("tiktok", "unit-test-token"), /social provider did not accept/);
});

test("an account without its provider identifier cannot be connected", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ data: { user: { display_name: "Not an identity" } }, error: { code: "ok" } }));
  await assert.rejects(fetchProviderAccount("tiktok", "unit-test-token"), /did not return a creator account/);
});
