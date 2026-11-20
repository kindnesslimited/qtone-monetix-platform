import assert from "node:assert/strict";
import test from "node:test";
import {
  publicYoutubeChannelVideoIds,
  publicYoutubeLiveVideoDetails,
  publicYoutubePages,
  youtubeChannelFilter,
} from "./qtone-youtube-public-api";

const channelId = "UCabcdefghijklmnopqrstuv";
const a = "abcdefghijk", b = "lmnopqrstuv", c = "wxyz0123456";
const channelResponse = () => Response.json({ items: [{
  id: channelId, snippet: { title: "Public creator" },
  contentDetails: { relatedPlaylists: { uploads: "UUabcdefghijklmnopqrstuv" } },
}] });
const video = (id: string, publicVideo = true, embeddable = true) => ({
  id, snippet: { title: `Video ${id}`, description: "Public caption", publishedAt: "2026-10-01T00:00:00Z" },
  status: { privacyStatus: publicVideo ? "public" : "private", embeddable },
});

test("public channel filters accept handles, channel IDs and legacy usernames without social login", () => {
  assert.deepEqual(youtubeChannelFilter("https://www.youtube.com/@bbkigalifm/videos"), { forHandle: "@bbkigalifm" });
  assert.deepEqual(youtubeChannelFilter("https://www.youtube.com/@bbkigalifm/live"), { forHandle: "@bbkigalifm" });
  assert.deepEqual(youtubeChannelFilter(`https://www.youtube.com/channel/${channelId}`), { id: channelId });
  assert.deepEqual(youtubeChannelFilter("https://m.youtube.com/user/example/"), { forUsername: "example" });
  for (const url of ["http://www.youtube.com/@test", "https://evil.example/@test", "https://user:password@youtube.com/@test", "https://youtube.com/watch?v=abcdefghijk", "https://youtube.com/c/example"]) {
    assert.throws(() => youtubeChannelFilter(url));
  }
});

test("automatic channel discovery resolves a public handle and reads bounded video IDs from its RSS feed", async t => {
  const channelId = "UCzyxwvutsrqponmlkjihgfe";
  t.mock.method(globalThis, "fetch", async (input: URL | string | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === "www.googleapis.com") {
      assert.equal(url.pathname, "/youtube/v3/channels");
      assert.equal(url.searchParams.get("forHandle"), "@auto-live-fixture");
      assert.equal(new Headers(init?.headers).get("X-Goog-Api-Key"), "unit-key");
      return Response.json({ items: [{ id: channelId }] });
    }
    assert.equal(url.origin, "https://www.youtube.com");
    assert.equal(url.pathname, "/feeds/videos.xml");
    assert.equal(url.searchParams.get("channel_id"), channelId);
    return new Response(
      `<feed><entry><yt:videoId>${a}</yt:videoId></entry><entry><yt:videoId>${b}</yt:videoId></entry><entry><yt:videoId>${c}</yt:videoId></entry></feed>`,
      { headers: { "Content-Type": "application/atom+xml" } },
    );
  });
  const ids = await publicYoutubeChannelVideoIds("https://youtube.com/@auto-live-fixture", "unit-key", 2);
  assert.deepEqual(ids, [a, b]);
});

test("automatic YouTube status check returns only public embeddable live and upcoming videos", async t => {
  t.mock.method(globalThis, "fetch", async (input: URL | string | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, "/youtube/v3/videos");
    assert.deepEqual(url.searchParams.get("id")?.split(",").sort(), [a, b, c].sort());
    assert.equal(new Headers(init?.headers).get("X-Goog-Api-Key"), "unit-key");
    return Response.json({ items: [
      { id: a, snippet: { title: "Now live", liveBroadcastContent: "live" }, status: { privacyStatus: "public", embeddable: true } },
      { id: b, snippet: { title: "Coming soon", liveBroadcastContent: "upcoming" }, status: { privacyStatus: "public", embeddable: true } },
      { id: c, snippet: { title: "Private broadcast", liveBroadcastContent: "live" }, status: { privacyStatus: "private", embeddable: true } },
    ] });
  });
  const details = await publicYoutubeLiveVideoDetails([a, b, c], "unit-key");
  assert.equal(details.get(a)?.status, "live");
  assert.equal(details.get(a)?.title, "Now live");
  assert.equal(details.get(b)?.status, "monitoring");
  assert.equal(details.has(c), false);
});

test("public imports traverse all upload pages with the platform key and no user authorization", async t => {
  const pageTokens: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: URL | string | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://www.googleapis.com");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-Goog-Api-Key"), "unit-key");
    assert.equal(headers.has("Authorization"), false);
    assert.equal(headers.has("Cookie"), false);
    assert.equal(url.searchParams.has("key"), false);
    if (url.pathname.endsWith("/channels")) {
      assert.equal(url.searchParams.get("forHandle"), "@bbkigalifm");
      return channelResponse();
    }
    if (url.pathname.endsWith("/playlistItems")) {
      const token = url.searchParams.get("pageToken") ?? "";
      pageTokens.push(token);
      assert.equal(url.searchParams.get("maxResults"), "50");
      return Response.json({ items: (token ? [a, c] : [a, b]).map(id => ({ snippet: { resourceId: { videoId: id } } })), ...(token ? {} : { nextPageToken: "page-two" }) });
    }
    const ids = url.searchParams.get("id")!.split(",");
    return Response.json({ items: ids.map(id => video(id)) });
  });
  const pages = [];
  for await (const page of publicYoutubePages("https://www.youtube.com/@bbkigalifm", "unit-key")) pages.push(page);
  assert.deepEqual(pageTokens, ["", "page-two"]);
  assert.deepEqual(pages.flatMap(page => page.entries.map(entry => entry.videoId)), [a, b, c]);
  assert.equal(pages[0].channelTitle, "Public creator");
  assert.equal(pages[0].entries[0].publishedAt?.toISOString(), "2026-10-01T00:00:00.000Z");
});

test("private and non-embeddable videos are not published", async t => {
  t.mock.method(globalThis, "fetch", async (input: URL | string | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/channels")) return channelResponse();
    if (url.pathname.endsWith("/playlistItems")) return Response.json({ items: [a, b, c].map(id => ({ snippet: { resourceId: { videoId: id } } })) });
    return Response.json({ items: [video(a), video(b, false), video(c, true, false)] });
  });
  for await (const page of publicYoutubePages("https://youtube.com/@creator", "unit-key")) {
    assert.deepEqual(page.entries.map(entry => entry.videoId), [a]);
  }
});

test("missing keys, quota failures and network errors do not ask for creator login or expose credentials", async t => {
  const collect = async (key: string) => {
    for await (const _ of publicYoutubePages("https://youtube.com/@creator", key)) { /* consume */ }
  };
  await assert.rejects(collect(""), /administrator must configure/);
  const mocked = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 }));
  await assert.rejects(collect("unit-key"), /quota has been reached/);
  mocked.mock.mockImplementation(async () => { throw new Error("sensitive upstream request detail"); });
  await assert.rejects(collect("unit-key"), error => {
    assert.match((error as Error).message, /temporarily unavailable/);
    assert.doesNotMatch((error as Error).message, /unit-key|sensitive upstream/);
    return true;
  });
});

test("a repeated pagination token stops the import instead of looping", async t => {
  t.mock.method(globalThis, "fetch", async (input: URL | string | Request) =>
    String(input).includes("/channels?") ? channelResponse() : Response.json({ items: [], nextPageToken: "same" }));
  await assert.rejects(async () => {
    for await (const _ of publicYoutubePages("https://youtube.com/@creator", "unit-key")) { /* consume */ }
  }, /repeated a video page/);
});
