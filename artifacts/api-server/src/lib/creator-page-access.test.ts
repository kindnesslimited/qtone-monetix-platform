import assert from "node:assert/strict";
import test from "node:test";
import { hasActiveCreatorPageAccess, QTONE_UTILITY_ACCESS_MS, qtoneUtilityAccessExpiresAt } from "./creator-page-access-policy";

const now = new Date("2026-11-05T12:00:00.000Z");

test("creator pages require an unexpired access period", () => {
  assert.equal(hasActiveCreatorPageAccess(null, now), false);
  assert.equal(hasActiveCreatorPageAccess(undefined, now), false);
  assert.equal(hasActiveCreatorPageAccess(new Date(now.getTime() - 1), now), false);
  assert.equal(hasActiveCreatorPageAccess(now, now), false);
  assert.equal(hasActiveCreatorPageAccess(new Date(now.getTime() + 1), now), true);
});

test("a delivered QTONE utility grants exactly 30 days of creator-page access", () => {
  const deliveredAt = new Date("2026-11-05T12:00:00.000Z");
  const expiresAt = qtoneUtilityAccessExpiresAt(deliveredAt);
  assert.equal(expiresAt.getTime() - deliveredAt.getTime(), QTONE_UTILITY_ACCESS_MS);
  assert.equal(hasActiveCreatorPageAccess(expiresAt, new Date(expiresAt.getTime() - 1)), true);
  assert.equal(hasActiveCreatorPageAccess(expiresAt, expiresAt), false);
});
