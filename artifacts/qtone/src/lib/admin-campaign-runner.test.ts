import assert from "node:assert/strict";
import test from "node:test";
import { runCampaignBatches } from "./admin-campaign-runner";

const options = { shouldStop: () => false, onProgress: () => {}, wait: async () => {} };

test("one confirmation can drain more than one batch without a total recipient cap", async () => {
  let calls = 0;
  const result = await runCampaignBatches(async () => {
    calls++;
    return { accepted: calls === 4 ? 7 : 20, failed: 0, remaining: Math.max(0, 67 - calls * 20) };
  }, options);
  assert.equal(calls, 4);
  assert.equal(result.accepted, 67);
  assert.equal(result.remaining, 0);
});
test("pause finishes the current batch and leaves remaining recipients queued", async () => {
  let stop = false;
  let calls = 0;
  const result = await runCampaignBatches(async () => {
    calls++;
    stop = true;
    return { accepted: 20, failed: 0, remaining: 30 };
  }, { ...options, shouldStop: () => stop });
  assert.equal(calls, 1);
  assert.equal(result.paused, true);
  assert.equal(result.remaining, 30);
});
test("provider authorization or rate-limit blocks prevent further requests", async () => {
  let calls = 0;
  const result = await runCampaignBatches(async () => {
    calls++;
    return { accepted: 0, failed: 1, remaining: 49, blockedReason: "Provider blocked" };
  }, options);
  assert.equal(calls, 1);
  assert.equal(result.blockedReason, "Provider blocked");
});
test("a failed delivery pauses the run without retrying it", async () => {
  let calls = 0;
  const result = await runCampaignBatches(async () => {
    calls++;
    return { accepted: 19, failed: 1, remaining: 10 };
  }, options);
  assert.equal(calls, 1);
  assert.equal(result.paused, true);
});
test("ambiguous network failures are never automatically retried", async () => {
  let calls = 0;
  await assert.rejects(runCampaignBatches(async () => {
    calls++;
    throw new Error("Connection lost after submission");
  }, options), /Connection lost/);
  assert.equal(calls, 1);
});
test("no-progress concurrent dispatch cannot cause an infinite request loop", async () => {
  let calls = 0;
  const result = await runCampaignBatches(async () => {
    calls++;
    return { accepted: 0, failed: 0, remaining: 20 };
  }, options);
  assert.equal(calls, 1);
  assert.equal(result.paused, true);
});
