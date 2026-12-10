import test from "node:test";
import assert from "node:assert/strict";
import { ayrshareDeletePost, ayrshareRequest, AyrshareError, safeLinkingUrl, linkedAyrshareAccounts } from "./ayrshare";
import { socialMetricsFor } from "./ayrshare-metrics";
import { validAyrshareScheduleAt } from "./ayrshare-schedule";

test("only the official HTTPS linking host is accepted", () => {
  assert.equal(safeLinkingUrl("https://profile.ayrshare.com?session=opaque"), "https://profile.ayrshare.com?session=opaque");
  for (const url of ["http://profile.ayrshare.com", "https://profile.ayrshare.com.evil.test", "https://user:pass@profile.ayrshare.com", "javascript:alert(1)"]) {
    assert.throws(() => safeLinkingUrl(url));
  }
});

test("account status includes only active platforms without exposing keys", () => {
  assert.deepEqual(linkedAyrshareAccounts({
    activeSocialAccounts: ["instagram"],
    profileKey: "private",
    displayNames: [{ platform: "instagram", displayName: "Creator", token: "private" }, { platform: "youtube", displayName: "Inactive" }],
  }), [{ platform: "instagram", displayName: "Creator" }]);
});

test("social metrics keep real view counts separate from impressions", () => {
  assert.deepEqual(socialMetricsFor({
    analytics: {
      videoViews: 14,
      publicMetrics: { impressionCount: 90, likeCount: 3 },
      reachCount: 22,
    },
  }), {
    viewCount: 14, impressionCount: 90, reachCount: 22,
    likeCount: 3, commentCount: null, shareCount: null,
  });
  assert.deepEqual(socialMetricsFor({ impressionCount: 125 }), {
    viewCount: null, impressionCount: 125, reachCount: null,
    likeCount: null, commentCount: null, shareCount: null,
  });
  assert.equal(socialMetricsFor(null), null);
});

test("scheduled posts must be at least two minutes ahead and no more than one year out", () => {
  const now = Date.UTC(2026, 0, 1);
  assert.equal(validAyrshareScheduleAt(null, now), true);
  assert.equal(validAyrshareScheduleAt(new Date(now + 119_999), now), false);
  assert.equal(validAyrshareScheduleAt(new Date(now + 120_000), now), true);
  assert.equal(validAyrshareScheduleAt(new Date(now + 365 * 24 * 60 * 60_000), now), true);
  assert.equal(validAyrshareScheduleAt(new Date(now + 365 * 24 * 60 * 60_000 + 1), now), false);
  assert.equal(validAyrshareScheduleAt(new Date("invalid"), now), false);
});

test("API uses isolated profile headers and normalizes sensitive provider failures", async () => {
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.AYRSHARE_API_KEY;
  process.env.AYRSHARE_API_KEY = "test-only";
  try {
    globalThis.fetch = (async (input, options) => {
      assert.equal(input, "https://api.ayrshare.com/api/user");
      const headers = options?.headers as Record<string, string>;
      assert.equal(headers.Authorization, "Bearer test-only");
      assert.equal(headers["Profile-Key"], "creator-only");
      assert.equal(options?.redirect, "error");
      return new Response(JSON.stringify({ activeSocialAccounts: [] }), { status: 200 });
    }) as typeof fetch;
    assert.deepEqual(await ayrshareRequest("/user", "creator-only"), { activeSocialAccounts: [] });
    globalThis.fetch = (async (input, options) => {
      assert.equal(input, "https://api.ayrshare.com/api/post");
      assert.equal(options?.method, "DELETE");
      assert.deepEqual(JSON.parse(String(options?.body)), { id: "scheduled-post" });
      const headers = options?.headers as Record<string, string>;
      assert.equal(headers["Profile-Key"], "creator-only");
      return new Response(JSON.stringify({ status: "success", id: "scheduled-post" }), { status: 200 });
    }) as typeof fetch;
    assert.equal((await ayrshareDeletePost("creator-only", "scheduled-post")).status, "success");
    globalThis.fetch = (async () => new Response(JSON.stringify({
      status: "success", instagram: { status: "error" },
    }), { status: 200 })) as typeof fetch;
    await assert.rejects(ayrshareDeletePost("creator-only", "scheduled-post"), AyrshareError);
    globalThis.fetch = (async () => new Response(JSON.stringify({
      status: "error", code: 144, message: "sensitive detail must not be returned",
    }), { status: 403 })) as typeof fetch;
    await assert.rejects(ayrshareRequest("/user", "creator-only"), error =>
      error instanceof AyrshareError && error.httpStatus === 403 && !error.message.includes("sensitive"));
    delete process.env.AYRSHARE_API_KEY;
    await assert.rejects(ayrshareRequest("/user", "creator-only"), AyrshareError);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.AYRSHARE_API_KEY;
    else process.env.AYRSHARE_API_KEY = previousKey;
  }
});
