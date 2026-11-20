import assert from "node:assert/strict";
import test from "node:test";
import {
  facebookAuthorizationUrl, exchangeFacebookCode, fetchFacebookPages,
  fetchFacebookPosts, FacebookAccessError,
} from "./qtone-facebook";

test("Facebook consent is read-only and carries state and exact callback, never app secrets", {
  skip: process.env.QTONE_PROVIDER_TEST_FIXTURES !== "1",
}, () => {
  const url = new URL(facebookAuthorizationUrl("https://qtone.info/api/qtone/connections/facebook/callback", "fixture-state"));
  assert.equal(url.hostname, "www.facebook.com");
  assert.equal(url.searchParams.get("state"), "fixture-state");
  assert.equal(url.searchParams.get("redirect_uri"), "https://qtone.info/api/qtone/connections/facebook/callback");
  assert.deepEqual(url.searchParams.get("scope")?.split(","), ["pages_show_list", "pages_read_engagement"]);
  assert.equal(url.searchParams.has("client_secret"), false);
  assert.equal(url.searchParams.get("scope")?.includes("manage_posts"), false);
});

test("Facebook exchanges short/long tokens and verifies actual granted permissions", {
  skip: process.env.QTONE_PROVIDER_TEST_FIXTURES !== "1",
}, async t => {
  let step = 0;
  t.mock.method(globalThis, "fetch", async (value: string | URL | Request) => {
    const url = new URL(String(value));
    step++;
    if (step === 1) {
      assert.equal(url.searchParams.get("code"), "fixture-code");
      return Response.json({ access_token: "fixture-short" });
    }
    if (step === 2) {
      assert.equal(url.searchParams.get("fb_exchange_token"), "fixture-short");
      return Response.json({ access_token: "fixture-long", expires_in: 5000 });
    }
    assert.equal(url.pathname, "/v26.0/me/permissions");
    return Response.json({ data: [
      { permission: "pages_show_list", status: "granted" },
      { permission: "pages_read_engagement", status: "granted" },
    ] });
  });
  const result = await exchangeFacebookCode("fixture-code", "https://qtone.info/api/qtone/connections/facebook/callback");
  assert.equal(step, 3);
  assert.equal(result.accessToken, "fixture-long");
  assert.equal(result.refreshToken, null);
  assert.equal(result.expiresIn, 5000);
});

test("declined Page permissions fail closed after Facebook authorization", {
  skip: process.env.QTONE_PROVIDER_TEST_FIXTURES !== "1",
}, async t => {
  t.mock.method(globalThis, "fetch", async (value: string | URL | Request) =>
    String(value).includes("/me/permissions")
      ? Response.json({ data: [{ permission: "pages_read_engagement", status: "declined" }] })
      : Response.json({ access_token: "fixture-token", expires_in: 5000 }));
  await assert.rejects(exchangeFacebookCode("fixture-code", "https://qtone.info/callback"), FacebookAccessError);
});

test("Page list follows bounded cursors on Graph only, excludes unpublished Pages", async t => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (value: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(value));
    assert.equal(url.origin, "https://graph.facebook.com");
    assert.equal(url.pathname, "/v26.0/me/accounts");
    assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer fixture-user");
    count++;
    return Response.json(count === 1 ? {
      data: [
        { id: "101", name: "B&B fixture", access_token: "fixture-page-one", is_published: true },
        { id: "999", name: "Unpublished", access_token: "fixture-hidden", is_published: false },
      ],
      paging: { next: "https://untrusted.example/never-follow?access_token=secret", cursors: { after: "next-cursor" } },
    } : { data: [{ id: "102", name: "Second Page", access_token: "fixture-page-two", is_published: true }] });
  });
  const pages = await fetchFacebookPages("fixture-user");
  assert.equal(count, 2);
  assert.deepEqual(pages.map(p => p.id), ["101", "102"]);
  assert.equal(pages[0].profileUrl, "https://www.facebook.com/101");
});

test("Page posts map text/photos/video and exclude hidden, private, foreign or unsafe posts", async t => {
  const base = { is_published: true, is_hidden: false, privacy: { value: "EVERYONE" }, created_time: "2026-10-28T00:00:00Z" };
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: [
    { ...base, id: "101_1", message: "News", permalink_url: "https://www.facebook.com/101/posts/1" },
    { ...base, id: "101_2", message: "Photo", permalink_url: "https://www.facebook.com/101/posts/2", attachments: { data: [{ media_type: "photo", media: { image: { src: "https://scontent.xx.fbcdn.net/photo.jpg" } } }] } },
    { ...base, id: "101_3", message: "Video", permalink_url: "https://www.facebook.com/101/videos/3", attachments: { data: [{ media_type: "video" }] } },
    { ...base, id: "101_4", permalink_url: "https://www.facebook.com/101/posts/4", is_hidden: true },
    { ...base, id: "101_5", permalink_url: "https://www.facebook.com/101/posts/5", is_published: false },
    { ...base, id: "101_6", permalink_url: "https://www.facebook.com/101/posts/6", privacy: { value: "CUSTOM" } },
    { ...base, id: "999_7", permalink_url: "https://www.facebook.com/999/posts/7" },
    { ...base, id: "101_8", permalink_url: "https://evil.example/post" },
    { ...base, id: "101_9", permalink_url: "https://www.facebook.com/101/posts/9?access_token=private" },
  ] }));
  const posts = await fetchFacebookPosts("fixture-page", "101");
  assert.deepEqual(posts.map(p => p.contentType), ["text", "image", "video"]);
  assert.match(posts[1].thumbnailUrl ?? "", /fbcdn\.net/);
  assert.match(posts[2].embedUrl ?? "", /^https:\/\/www\.facebook\.com\/plugins\/video.php/);
  assert.equal(JSON.stringify(posts).includes("fixture-page"), false);
});

test("unselected Facebook identities cannot be used as Page IDs", async () => {
  await assert.rejects(fetchFacebookPosts("fixture", "pending:101"), /Select a Facebook Page/);
});

test("revoked Facebook tokens give a safe reconnect error without leaking provider data", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    error: { code: 190, message: "provider internal fixture-token-should-not-leak" },
  }, { status: 400 }));
  await assert.rejects(fetchFacebookPages("fixture-token-should-not-leak"), error => {
    assert.ok(error instanceof FacebookAccessError);
    assert.equal(error.message.includes("fixture-token-should-not-leak"), false);
    return true;
  });
});
