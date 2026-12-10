import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, eq, sql } from "drizzle-orm";
import {
  db, qtoneContentTable, qtoneCreatorsTable, qtoneUsersTable, qtoneViewEventsTable,
  qtoneCreatorPeriodRewardsTable, qtoneRewardPeriodsTable, qtoneAdminAuditTable,
} from "@workspace/db";
import { CLICK_REWARD_POLICY, recordContentClick } from "./qtone-click-rewards";
import { liveCreatorRewards, releaseLiveCreatorRewards } from "./qtone-live-rewards";
import { allocateCreatorPool } from "./qtone-reward-allocation";

test("click policy has no watch-time threshold and a single 30-day item reward", () => {
  assert.deepEqual(CLICK_REWARD_POLICY, { minimumWatchSeconds: 0, repeatViewLimit: 1, repeatWindowDays: 30 });
});

// Explicit opt-in: fixtures and reward snapshots are ALWAYS rolled back.
// No provider requests, notifications, wallet transfers or existing-account edits.
test("transactional clicks, playback deduplication and audited fund release", {
  skip: process.env.RUN_DB_REWARD_TESTS !== "1",
}, async () => {
  const rollback = new Error("ROLLBACK_REWARD_TEST_FIXTURES");
  const suffix = randomUUID();
  const viewer = `test-click-viewer-${suffix}`;
  let fixtureCreatorId = "";
  let fixturePeriodId = "";
  await assert.rejects(db.transaction(async tx => {
    // An already-qualified paid member must count regardless of nationality.
    await tx.insert(qtoneUsersTable).values({ clerkUserId: viewer, countryCode: "TZ" });
    const [creator] = await tx.insert(qtoneCreatorsTable).values({
      userId: `test-click-creator-${suffix}`, handle: `test-${suffix}`,
      displayName: "Rollback-only reward test", countryCode: "RW",
      primaryCategory: "music", status: "active",
    }).returning();
    fixtureCreatorId = creator.id;
    const [content] = await tx.insert(qtoneContentTable).values({
      creatorId: creator.id, title: "Rollback-only post", category: "music",
      contentType: "video", status: "published", sourcePlatform: "youtube",
    }).returning();
    const clickId = randomUUID();
    const input = { userId: viewer, contentId: content.id, creatorId: creator.id };
    const click = await recordContentClick(tx, { ...input, viewId: clickId });
    assert.equal(click.counted, true);
    assert.equal(click.qualifiedViews, 1);
    // Same page retry and a player start cannot mint additional rewards.
    assert.equal((await recordContentClick(tx, { ...input, viewId: clickId })).counted, false);
    assert.equal((await recordContentClick(tx, { ...input, viewId: randomUUID() })).counted, false);
    const [totals] = await tx.select().from(qtoneContentTable).where(eq(qtoneContentTable.id, content.id));
    assert.equal(totals.views, 2);
    assert.equal(totals.qualifiedViews, 1);
    const events = await tx.select().from(qtoneViewEventsTable).where(eq(qtoneViewEventsTable.contentId, content.id));
    assert.equal(events.length, 2);
    assert.equal(events.filter(event => event.rewardQualified).length, 1);
    assert.equal(events.filter(event => !event.rewardQualified).length, 1);
    // Another item earns independently; videos/photos/text all use this ledger.
    const [photo] = await tx.insert(qtoneContentTable).values({
      creatorId: creator.id, title: "Rollback-only photo", category: "music", contentType: "image",
      status: "published",
    }).returning();
    assert.equal((await recordContentClick(tx, { ...input, contentId: photo.id, viewId: randomUUID() })).counted, true);
    const [song] = await tx.insert(qtoneContentTable).values({
      creatorId: creator.id, title: "Rollback-only song", category: "music", contentType: "audio",
      status: "published",
    }).returning();
    // First playback must insert a UUID-backed reward event without a 30-second wait.
    assert.equal((await recordContentClick(tx, {
      ...input, contentId: song.id, viewId: randomUUID(),
    })).counted, true);
    // After the existing repeat window, a new visit can qualify again.
    await tx.update(qtoneViewEventsTable).set({ createdAt: new Date(Date.now() - 31 * 86_400_000) })
      .where(eq(qtoneViewEventsTable.contentId, content.id));
    assert.equal((await recordContentClick(tx, { ...input, viewId: randomUUID() })).counted, true);
    const live = await liveCreatorRewards(tx);
    assert.equal(live.allocations.find(row => row.creatorId === creator.id)?.views, 3);
    assert.equal(live.sources.reduce((sum, source) => sum + source.receivedMinor, 0), live.receivedMinor);
    assert.equal(live.pool, Math.max(0, live.receivedMinor - live.committedMinor));
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-fund-cashouts'))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-fund-rewards'))`);
    const end = new Date();
    const snapshot = {
      pool: 1, start: new Date(end.getTime() - 30 * 86_400_000), end,
      allocations: allocateCreatorPool(1, [{ creatorId: creator.id, views: 3 }]),
    };
    const rewards = await releaseLiveCreatorRewards(tx, snapshot, viewer);
    assert.equal(rewards.length, 1);
    assert.equal(rewards[0].status, "available");
    assert.equal(rewards[0].amountMinor, 1);
    assert.equal(rewards[0].qualifiedViews, 3);
    fixturePeriodId = rewards[0].periodId;
    const [period] = await tx.select().from(qtoneRewardPeriodsTable).where(eq(qtoneRewardPeriodsTable.id, fixturePeriodId));
    assert.equal(period.status, "closed");
    assert.equal(period.creatorPoolMinor, 1);
    const audit = await tx.select().from(qtoneAdminAuditTable).where(and(
      eq(qtoneAdminAuditTable.entityId, fixturePeriodId),
      eq(qtoneAdminAuditTable.action, "creator_click_rewards_released"),
    ));
    assert.equal(audit.length, 1);
    const [previewPost] = await tx.insert(qtoneContentTable).values({
      creatorId: creator.id, title: "Preview-only visit test", category: "music",
      contentType: "video", status: "published",
    }).returning();
    assert.equal((await recordContentClick(tx, {
      ...input, contentId: previewPost.id, viewId: randomUUID(), rewardEligible: false,
    })).counted, false);
    assert.equal((await recordContentClick(tx, {
      ...input, contentId: previewPost.id, viewId: randomUUID(), rewardEligible: true,
    })).counted, true);
    throw rollback;
  }), error => error === rollback);
  assert.equal((await db.select().from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, fixtureCreatorId))).length, 0);
  assert.equal((await db.select().from(qtoneCreatorPeriodRewardsTable)
    .where(eq(qtoneCreatorPeriodRewardsTable.periodId, fixturePeriodId))).length, 0);
});
