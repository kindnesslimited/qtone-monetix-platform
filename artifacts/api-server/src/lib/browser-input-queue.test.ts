import { test } from "node:test";
import assert from "node:assert/strict";
import { BrowserInputQueue, browserMotionKey } from "./browser-input-queue";

test("a burst of swipes keeps the latest position and preserves touch end and text", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const calls: string[] = [];
  const queue = new BrowserInputQueue(() => assert.fail("unexpected error"));
  queue.add(async () => { await gate; calls.push("start"); });
  for (let i = 0; i < 500; i++)
    assert.equal(queue.add(async () => { calls.push(`move-${i}`); }, "touch-move:1"), true);
  queue.add(async () => { calls.push("end"); });
  queue.add(async () => { calls.push("text"); });
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["start", "move-499", "end", "text"]);
});
test("gesture boundaries, distinct fingers and ordinary typing are not merged", () => {
  assert.equal(browserMotionKey({type:"touch",action:"end",points:[]}), undefined);
  assert.equal(browserMotionKey({type:"text",value:"hello"}), undefined);
  assert.notEqual(browserMotionKey({type:"touch",action:"move",points:[{id:1}]}),
    browserMotionKey({type:"touch",action:"move",points:[{id:1},{id:2}]}));
});
