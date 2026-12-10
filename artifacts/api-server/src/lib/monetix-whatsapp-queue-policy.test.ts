import assert from "node:assert/strict";
import test from "node:test";
import { monetixWhatsAppQueueItemReady } from "./monetix-whatsapp-queue-policy";

test("WhatsApp messages are processed immediately on first attempt and retry only after backoff", () => {
  const now = Date.now();
  const receivedAt = new Date(now);
  const fresh = { status: "pending" as const, attempts: 0, receivedAt, updatedAt: receivedAt };
  assert.equal(monetixWhatsAppQueueItemReady(fresh, now), true);
  assert.equal(monetixWhatsAppQueueItemReady({ ...fresh, attempts: 1 }, now), false);
  assert.equal(monetixWhatsAppQueueItemReady(
    { ...fresh, attempts: 1, receivedAt: new Date(now - 15_001) }, now), true);
  assert.equal(monetixWhatsAppQueueItemReady(
    { ...fresh, status: "processing", updatedAt: new Date(now - 60_001) }, now), true);
  assert.equal(monetixWhatsAppQueueItemReady(
    { ...fresh, status: "processed", attempts: 1 }, now), false);
});
