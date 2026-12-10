import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import CreatorVideoFeed, { type CreatorVideoContentRow } from "./CreatorVideoFeed";

// Render-only fixtures. No database records, payments, network calls or views.
const row = (id: string, contentType = "video"): CreatorVideoContentRow => ({
  id, contentType, creatorName: "Example creator", creatorHandle: "example",
  title: `Title ${id}`, description: "", category: "Music",
  thumbnailUrl: null, sourcePlatform: "youtube", sourceUrl: null,
});

test("the video feed mounts only the active player and excludes non-video posts by default", () => {
  const mounted: string[] = [];
  const html = renderToStaticMarkup(<CreatorVideoFeed
    content={[row("first"), row("second", "short_video"), row("text", "text")]}
    renderActive={item => { mounted.push(item.id); return <div data-player={item.id}/>; }}
  />);
  assert.deepEqual(mounted, ["first"]);
  assert.equal((html.match(/data-reel-id=/g) ?? []).length, 2);
  assert.ok(!html.includes('data-reel-id="text"'));
  assert.match(html, /Example creator/);
  assert.match(html, /Title first/);
  assert.match(html, /YouTube/);
  assert.ok(!html.includes('button-previous-reel'));
  assert.ok(!html.includes('button-next-reel'));
});

test("the mixed discovery feed includes photos beside videos", () => {
  const html = renderToStaticMarkup(<CreatorVideoFeed
    content={[row("video"), row("photo", "image"), row("text", "text")]}
    includeImages
    renderActive={item => <div data-player={item.id}/>}
  />);
  assert.equal((html.match(/data-reel-id=/g) ?? []).length, 2);
  assert.ok(html.includes('data-reel-id="photo"'));
  assert.ok(!html.includes('data-reel-id="text"'));
});

test("the fullscreen channel reader includes non-video imported posts", () => {
  const mounted: string[] = [];
  const html = renderToStaticMarkup(<CreatorVideoFeed
    content={[row("text", "text"), row("video")]} includeAll fill
    renderActive={item => { mounted.push(item.id); return <div data-player={item.id}/>; }}
  />);
  assert.deepEqual(mounted, ["text"]);
  assert.equal((html.match(/data-reel-id=/g) ?? []).length, 2);
  assert.ok(html.includes("qtone-reel--fill"));
});

test("the default discovery stream can mix video, photo, audio, and story posts", () => {
  const html = renderToStaticMarkup(<CreatorVideoFeed
    content={[row("video"), row("photo", "image"), row("audio", "audio"), row("story", "text")]}
    includeAll
    renderActive={item => <div data-player={item.id}/>}
  />);
  assert.equal((html.match(/data-reel-id=/g) ?? []).length, 4);
  assert.ok(html.includes('aria-label="Creator posts"'));
});

test("an empty video page keeps load more reachable when older pages exist", () => {
  const html = renderToStaticMarkup(<CreatorVideoFeed
    content={[row("text", "text")]} hasMore onEndReached={() => {}}
    renderActive={() => { throw new Error("No video should mount"); }}
  />);
  assert.match(html, /Load more/);
  assert.ok(!html.includes("data-reel-id="));
});

test("the continuous feed exposes multiple separate posts in its vertical scroll host", () => {
  const html = renderToStaticMarkup(<CreatorVideoFeed
    content={[row("first"), row("second"), row("third")]}
    renderActive={item => <div data-player={item.id}/>}
    includeImages
  />);
  assert.match(html, /class="qtone-reel__scroller"/);
  assert.match(html, /aria-roledescription="scrolling feed"/);
  assert.equal((html.match(/data-reel-id=/g) ?? []).length, 3);
});
