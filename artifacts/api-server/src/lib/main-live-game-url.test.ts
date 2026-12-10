import assert from "node:assert/strict";
import test from "node:test";
import { isSafeMainLiveGamePlayerUrl } from "./main-live-game-url";

test("main live-game players require public HTTPS hostnames", () => {
  assert.equal(isSafeMainLiveGamePlayerUrl("https://player.example.tv/embed/123"), true);
  assert.equal(isSafeMainLiveGamePlayerUrl("http://player.example.tv/embed/123"), false);
  assert.equal(isSafeMainLiveGamePlayerUrl("javascript:alert(1)"), false);
  assert.equal(isSafeMainLiveGamePlayerUrl("https://user:pass@player.example.tv/"), false);
  assert.equal(isSafeMainLiveGamePlayerUrl("https://localhost/"), false);
  assert.equal(isSafeMainLiveGamePlayerUrl("https://127.0.0.1/"), false);
  assert.equal(isSafeMainLiveGamePlayerUrl("https://player.example.tv:8443/embed/123"), false);
});
