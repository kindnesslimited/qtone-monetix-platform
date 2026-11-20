import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { db, monetixFreeTrialsTable, pool } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getOrStartMonetixFreeTrial, MONETIX_FREE_TRIAL_MS } from "./monetix-free-trial";
import { getMonetixTrialAccessExpiry, getQtonePaidAccessExpiry, setQtonePaidAccessCookie } from "./qtone-membership";
import { getQtonePlaybackDeadline, startQtonePreview } from "./qtone-preview";

const request = (host = "monetix.it", cookie = "") => ({
  headers: { host, cookie }, hostname: host, secure: true,
  get: () => undefined,
}) as unknown as Request;

test("legacy trial records retain their original non-renewing dates", async () => {
  const userId = `trial-regression:${randomUUID()}`;
  try {
    const [first, second] = await Promise.all([
      getOrStartMonetixFreeTrial(userId), getOrStartMonetixFreeTrial(userId),
    ]);
    assert.equal(first.expiresAt.getTime() - first.startedAt.getTime(), MONETIX_FREE_TRIAL_MS);
    assert.equal(first.expiresAt.getTime(), second.expiresAt.getTime());
    const expired = new Date(Date.now() - 1000);
    await db.update(monetixFreeTrialsTable).set({ expiresAt: expired }).where(eq(monetixFreeTrialsTable.userId, userId));
    assert.equal((await getOrStartMonetixFreeTrial(userId)).expiresAt.getTime(), expired.getTime());
  } finally {
    await db.delete(monetixFreeTrialsTable).where(eq(monetixFreeTrialsTable.userId, userId));
    await pool.end();
  }
});

test("legacy trial cookies no longer unlock Monetix or QTONE playback", () => {
  process.env.SESSION_SECRET = "synthetic-trial-regression-secret-not-for-deployment";
  const cookies: string[] = [];
  const response = { append: (_key: string, value: string) => cookies.push(value) } as unknown as Response;
  const expiry = new Date(Date.now() + MONETIX_FREE_TRIAL_MS);
  setQtonePaidAccessCookie(request(), response, "trial:synthetic", expiry, "trial");
  const cookie = cookies[0].split(";")[0];
  assert.equal(getQtonePaidAccessExpiry(request("monetix.it", cookie)), null);
  assert.equal(getMonetixTrialAccessExpiry(request("monetix.it", cookie)), null);
  assert.equal(getMonetixTrialAccessExpiry(request("monetix.it", cookie), expiry.getTime()), null);
  assert.equal(getMonetixTrialAccessExpiry(request("monetix.it", cookie + "tampered")), null);
  assert.equal(getMonetixTrialAccessExpiry(request("qtone.info", cookie)), null);
  assert.equal(getQtonePlaybackDeadline(request("monetix.it", cookie)), null);
  const preview = startQtonePreview(request("monetix.it", cookie), response);
  assert.equal(preview.state, "active");
  assert.equal(preview.remainingSeconds, 180);
});

test("a free trial cannot replace longer paid access", () => {
  process.env.SESSION_SECRET = "synthetic-trial-regression-secret-not-for-deployment";
  const cookies: string[] = [];
  const response = { append: (_key: string, value: string) => cookies.push(value) } as unknown as Response;
  const paidExpiry = new Date(Date.now() + 30 * 86400_000);
  setQtonePaidAccessCookie(request(), response, "paid-synthetic", paidExpiry);
  setQtonePaidAccessCookie(request("monetix.it", cookies[0].split(";")[0]), response, "trial:synthetic", new Date(Date.now() + MONETIX_FREE_TRIAL_MS), "trial");
  assert.equal(cookies.length, 1);
  assert.equal(getQtonePaidAccessExpiry(request("monetix.it", cookies[0].split(";")[0]))?.getTime(), paidExpiry.getTime());
});
