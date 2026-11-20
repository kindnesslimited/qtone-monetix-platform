import assert from "node:assert/strict";
import test from "node:test";
import { footballFeedPath, isFootballDate, isReplayCandidate, normalizeFootballFeed, officialFootballEmbed, selectFootballDate } from "./football-feed";
import { isFootballSlug, normalizeFootballCatalog } from "./scorebat-catalog";

const match = {
  title: "Home - Away", competition: "Example Cup", date: "2026-10-30T20:00:00+00:00",
  homeTeam: { name: "Home" }, awayTeam: { name: "Away" },
  thumbnail: "https://www.scorebat.com/images/match.jpg?tracking=1",
  videos: [{ id: "video-1", title: "Highlights",
    embed: '<div><iframe src="https://www.scorebat.com/embed/v/example=/?token=public-playback&amp;utm_source=api"></iframe><script>alert(1)</script></div>' }],
};

test("calendar date validation rejects invalid dates and accepts leap days", () => {
  assert.equal(isFootballDate("2024-02-29"), true);
  for (const value of ["2026-02-29", "2026-04-31", "2026-13-01", "bad", "2026-1-1", "2026-10-31T00:00:00Z"]) {
    assert.equal(isFootballDate(value), false);
  }
});

test("only the official HTTPS Scorebat embed is returned, not provider HTML", () => {
  const src = officialFootballEmbed(match.videos[0].embed, "server-secret");
  assert.equal(src, "https://www.scorebat.com/embed/v/example=/?token=public-playback");
  assert.equal(src?.includes("<script"), false);
  assert.equal(src?.includes("utm_source"), false);
  for (const url of ["javascript:alert(1)", "http://www.scorebat.com/embed/v/test/",
    "https://evil.example/embed/v/test/", "https://www.scorebat.com.evil.example/embed/v/test/",
    "https://evil@www.scorebat.com/embed/v/test/", "https://www.scorebat.com:444/embed/v/test/",
    "https://www.scorebat.com/other/test/"]) {
    assert.equal(officialFootballEmbed(`<iframe src="${url}"></iframe>`, "server-secret"), null);
  }
});

test("the private API token is rejected even when URL encoded in a player URL", () => {
  const secret = "not-a-real+test-secret";
  const embed = `<iframe src="https://www.scorebat.com/embed/v/test/?token=${encodeURIComponent(secret)}"></iframe>`;
  assert.equal(officialFootballEmbed(embed, secret), null);
});

test("normalization preserves attribution, deduplicates and sorts available matches", () => {
  const newer = { ...match, title: "New Home - New Away", date: "2026-10-31T21:00:00Z" };
  const matches = normalizeFootballFeed({ response: [match, newer, match] }, "server-secret");
  assert.equal(matches.length, 2);
  assert.equal(matches[0].title, newer.title);
  assert.equal(matches[1].homeTeam, "Home");
  assert.equal(matches[1].awayTeam, "Away");
  assert.equal(matches[1].thumbnail, "https://www.scorebat.com/images/match.jpg");
  assert.equal(matches[1].videos[0].id, "video-1");
  assert.equal(JSON.stringify(matches).includes("server-secret"), false);
  assert.equal("score" in matches[0], false);
});

test("dates are selected in UTC, including an empty historical day", () => {
  const matches = normalizeFootballFeed({ response: [
    match, { ...match, date: "2026-11-01T00:30:00+02:00" },
  ] }, "server-secret");
  assert.equal(selectFootballDate(matches).selectedDate, "2026-10-31");
  assert.deepEqual(selectFootballDate(matches).availableDates, ["2026-10-31", "2026-10-30"]);
  assert.equal(selectFootballDate(matches, "2026-10-30").matches.length, 1);
  assert.equal(selectFootballDate(matches, "2025-01-01").matches.length, 0);
});

test("invalid videos and dates are not offered as playable highlights", () => {
  assert.deepEqual(normalizeFootballFeed({ response: [
    { ...match, date: "not a date" },
    { ...match, videos: [{ title: "Unsafe", embed: '<iframe src="https://evil.example"></iframe>' }] },
  ] }, "server-secret"), []);
  assert.throws(() => normalizeFootballFeed({ response: "not an array" }, "server-secret"));
});

test("all documented feeds construct fixed Scorebat paths, never supplied URLs", () => {
  assert.equal(footballFeedPath("featured"), "featured-feed/");
  assert.equal(footballFeedPath("live"), "live-streams/");
  assert.equal(footballFeedPath("replay"), "live-streams/");
  assert.equal(footballFeedPath("competition", "england-premier-league"), "competition/england-premier-league/");
  assert.equal(footballFeedPath("team", "arsenal"), "team/arsenal/");
  for (const slug of ["../status", "https://evil.example", "arsenal?token=evil", "a/b", "arsenal#x", "ARSENAL", "a".repeat(161), ""]) {
    assert.equal(isFootballSlug(slug), false);
    assert.throws(() => footballFeedPath("team", slug));
  }
  assert.throws(() => footballFeedPath("competition"));
  assert.throws(() => footballFeedPath("live", "arsenal"));
  assert.throws(() => footballFeedPath("replay", "arsenal"));
});

test("stream entries include replays without inventing a currently-live status", () => {
  const [replay] = normalizeFootballFeed({ response: [match] }, "server-secret", "live");
  assert.equal(replay.streamAvailable, true);
  assert.equal(replay.replayAvailable, true);
  assert.equal("isLive" in replay, false);
  assert.equal("status" in replay, false);
  const [highlight] = normalizeFootballFeed({ response: [match] }, "server-secret", "competition");
  assert.equal(highlight.streamAvailable, undefined);
  const stream = { ...match, videos: [{ ...match.videos[0], title: "Live Stream" }] };
  assert.equal(normalizeFootballFeed({ response: [stream] }, "server-secret", "team")[0].streamAvailable, true);
  const update = { ...match, videos: [{ ...match.videos[0], title: "Live highlights commentary" }] };
  assert.equal(normalizeFootballFeed({ response: [update] }, "server-secret")[0].streamAvailable, undefined);
});

test("standalone replay eligibility waits three hours unless Scorebat titles it as a replay", () => {
  const now = Date.parse("2026-10-31T12:00:00Z");
  assert.equal(isReplayCandidate("2026-10-31T08:59:59Z", [], now), true);
  assert.equal(isReplayCandidate("2026-10-31T09:00:01Z", [], now), false);
  assert.equal(isReplayCandidate("2026-10-31T11:50:00Z", ["Official Replay"], now), true);
  const fresh = { ...match, date: "2026-10-31T11:50:00Z" };
  const [upcoming] = normalizeFootballFeed({ response: [fresh] }, "server-secret", "replay");
  assert.equal(upcoming.replayAvailable, undefined);
});

test("updated endpoints are validated, deduplicated by newest update and kept separate by entity", () => {
  const entry = { id: "arsenal", entityType: "team", name: "Arsenal", changedAt: "2026-10-31T10:00:00Z", endpoint: "https://evil.example/private?token=secret" };
  const entries = normalizeFootballCatalog({ response: [
    entry,
    { ...entry, changedAt: "2026-10-30T10:00:00Z", name: "Older name" },
    { ...entry, entityType: "competition", name: "Same slug, different entity" },
    { ...entry, id: "../private" },
    { ...entry, id: "bad-date", changedAt: "not a date" },
    { ...entry, entityType: "unknown" },
  ] });
  assert.equal(entries.filter(item => item.id === "arsenal" && item.entityType === "team").length, 1);
  assert.equal(entries.find(item => item.id === "arsenal" && item.entityType === "team")?.name, "Arsenal");
  assert.ok(entries.some(item => item.id === "arsenal" && item.entityType === "competition"));
  assert.ok(entries.some(item => item.id === "england-premier-league"));
  assert.equal(entries.some(item => item.id === "../private" || item.id === "bad-date"), false);
  assert.equal(JSON.stringify(entries).includes("evil.example"), false);
  assert.equal(JSON.stringify(entries).includes("secret"), false);
  assert.throws(() => normalizeFootballCatalog({ response: "not an array" }));
});
