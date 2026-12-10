import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, eq, sql } from "drizzle-orm";
import { db, pool, qtoneUsersTable as users, qtoneCreatorsTable as creators, qtoneContentTable as content,
  qtoneViewEventsTable as views, qtoneAdminAuditTable as audit, qtoneOriginalReleasesTable as releases } from "@workspace/db";
import { CreateQtoneContentBody, type QtoneOriginalRelease } from "@workspace/api-zod";
import { canPublishOriginalRelease, ensureOriginalReleaseSchema, writeOriginalRelease } from "./qtone-original-releases";
import { directoryEligibility, recordDirectoryReferral } from "./qtone-directory-referrals";
import { safeDirectoryUrl } from "./creator-directory";
import { recordContentClick } from "./qtone-click-rewards";

const release: QtoneOriginalRelease = {
  kind: "music", artist: "Fixture artist", releaseTitle: "Original recording",
  albumTitle: "Album fixture", trackNumber: 1, releaseDate: "2026-11-22", genre: "Original",
  language: "rw", isrc: "RWABC2600001", credits: "Written and recorded by the fixture artist",
  explicit: false, rightsBasis: "owner", rightsDeclaration: "I own this recording and its artwork.", ownershipConfirmed: true,
};

test("original music metadata validates ownership, date and ISRC without changing existing content types", () => {
  const payload = { title: "Original recording", description: "Fixture", category: "Music", contentType: "audio", release };
  assert.equal(CreateQtoneContentBody.safeParse(payload).success, true);
  assert.equal(CreateQtoneContentBody.safeParse({ ...payload, release: { ...release, kind: "podcast" } }).success, true);
  assert.equal(CreateQtoneContentBody.safeParse({ ...payload, release: { ...release, releaseDate: "tomorrow" } }).success, false);
  assert.equal(CreateQtoneContentBody.safeParse({ ...payload, release: { ...release, isrc: "bad" } }).success, false);
  assert.equal(canPublishOriginalRelease(release), true);
  assert.equal(canPublishOriginalRelease({ ...release, ownershipConfirmed: false }), false);
  assert.equal(canPublishOriginalRelease({ ...release, rightsDeclaration: "   " }), false);
  assert.equal(canPublishOriginalRelease(null), false);
  assert.equal(CreateQtoneContentBody.safeParse({ ...payload, release: null }).success, true); // legacy/drafts remain readable
});

test("every directory provider has an HTTPS fallback and no cross-provider approval", () => {
  const examples = {
    youtube: "https://www.youtube.com/@fixture", instagram: "https://www.instagram.com/fixture/",
    facebook: "https://www.facebook.com/fixture", tiktok: "https://www.tiktok.com/@fixture",
    x: "https://x.com/fixture", snapchat: "https://www.snapchat.com/add/fixture",
    vimeo: "https://vimeo.com/fixture", dailymotion: "https://www.dailymotion.com/fixture",
    spotify: "https://open.spotify.com/artist/fixture", apple_music: "https://music.apple.com/rw/artist/fixture",
    youtube_music: "https://music.youtube.com/channel/fixture", amazon_music: "https://music.amazon.com/artists/fixture",
    deezer: "https://www.deezer.com/artist/fixture", soundcloud: "https://soundcloud.com/fixture",
    tidal: "https://tidal.com/browse/artist/fixture", pandora: "https://www.pandora.com/artist/fixture",
    audiomack: "https://audiomack.com/fixture", website: "https://example.com/", other: "https://example.org/",
  };
  for (const [provider, url] of Object.entries(examples)) assert.equal(safeDirectoryUrl(provider, url), true, provider);
  assert.equal(safeDirectoryUrl("spotify", examples.instagram), false);
  assert.equal(safeDirectoryUrl("website", "https://user:pass@example.com/"), false);
  assert.equal(safeDirectoryUrl("website", "https://127.0.0.1/"), false);
});

test("external-music clicks never inherit a reward policy and excluded members stay excluded", () => {
  const eligible = { member: true, admin: false, self: false, bot: false, paid: true, platform: "instagram" };
  assert.equal(directoryEligibility(eligible), "eligible_qtone_channel_visit");
  assert.equal(directoryEligibility({ ...eligible, platform: "spotify" }), "no_existing_reward_policy");
  assert.equal(directoryEligibility({ ...eligible, member: false }), "anonymous");
  assert.equal(directoryEligibility({ ...eligible, admin: true }), "administrator");
  assert.equal(directoryEligibility({ ...eligible, self: true }), "self_visit");
  assert.equal(directoryEligibility({ ...eligible, bot: true }), "automated_client");
  assert.equal(directoryEligibility({ ...eligible, paid: false }), "preview_not_paid_activity");
});

test("simultaneous referrals count one verified visit and one existing channel credit",
  { skip: process.env.RUN_CREATOR_PLATFORM_DB_TESTS !== "1" }, async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
    const memberId = `concurrent-fixture-${suffix}`;
    // Pending fixture is excluded from public ranking and live creator allocations.
    const [creator] = await db.insert(creators).values({
      userId: `owner-${memberId}`, handle: `fixture_${suffix}`, displayName: "Concurrency fixture",
      countryCode: "RW", primaryCategory: "Test", status: "pending_approval",
    }).returning();
    try {
      await db.insert(users).values({ clerkUserId: memberId, role: "viewer", countryCode: "RW" });
      const duplicateId = randomUUID();
      const callbacks = [duplicateId, duplicateId, duplicateId, duplicateId, ...Array.from({ length: 8 }, () => randomUUID())];
      const results = await Promise.allSettled(callbacks.map(eventId => db.transaction(tx => recordDirectoryReferral(tx, {
        eventId, memberId, creatorId: creator.id, platform: "tiktok",
        url: "https://www.tiktok.com/@fixture", market: "qtone", reason: "eligible_qtone_channel_visit",
      }))));
      assert.ok(results.every(result => result.status === "fulfilled"));
      const events = await db.select().from(audit).where(eq(audit.entityId, creator.id));
      assert.equal(events.length, 9);
      assert.equal(events.filter(event => event.afterState?.verifiedQtoneLinkVisit).length, 1);
      assert.equal(events.filter(event => event.afterState?.rewardEligible).length, 1);
       const viewEvents = await db.select().from(views).where(eq(views.creatorId, creator.id));
       assert.equal(viewEvents.length, 9);
       assert.equal(viewEvents.filter(event => event.rewardQualified).length, 1);
    } finally {
      await db.delete(audit).where(eq(audit.entityId, creator.id));
      await db.delete(creators).where(eq(creators.id, creator.id));
      await db.delete(users).where(eq(users.clerkUserId, memberId));
    }
  });

test("release storage, referral retries and old channel/native qualification reconcile transactionally",
  { skip: process.env.RUN_CREATOR_PLATFORM_DB_TESTS !== "1" }, async () => {
    await ensureOriginalReleaseSchema();
    const rollback = new Error("rollback-creator-platform-fixture");
    try {
      await db.transaction(async tx => {
        const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
        const [creator] = await tx.insert(creators).values({
          userId: `fixture-owner-${suffix}`, handle: `fixture_${suffix}`, displayName: "Rollback fixture",
          countryCode: "RW", primaryCategory: "Music", status: "active",
        }).returning();
        const [post] = await tx.insert(content).values({
          creatorId: creator.id, title: release.releaseTitle, description: "Original fixture", category: "Music", contentType: "audio", status: "draft",
        }).returning();
        await writeOriginalRelease(tx, post.id, release);
        await writeOriginalRelease(tx, post.id, { ...release, albumTitle: "Updated album" });
        const stored = await tx.select().from(releases).where(eq(releases.contentId, post.id));
        assert.equal(stored.length, 1);
        assert.equal(stored[0].metadata.albumTitle, "Updated album");
        const memberId = `fixture-member-${suffix}`;
        await tx.insert(users).values({ clerkUserId: memberId, role: "viewer", countryCode: "RW" });
        const input = { eventId: randomUUID(), memberId, creatorId: creator.id, platform: "instagram",
          url: "https://www.instagram.com/fixture/", market: "qtone", reason: "eligible_qtone_channel_visit" };
        await recordDirectoryReferral(tx, input);
        await recordDirectoryReferral(tx, input);
        await assert.rejects(recordDirectoryReferral(tx, { ...input, memberId: "different-fixture-member" }), /already used/);
        await recordDirectoryReferral(tx, { ...input, eventId: randomUUID(), url: "https://www.instagram.com/p/other/" });
        await recordDirectoryReferral(tx, { ...input, eventId: randomUUID(), platform: "spotify",
          url: "https://open.spotify.com/artist/fixture", reason: "no_existing_reward_policy" });
        await recordDirectoryReferral(tx, { ...input, eventId: randomUUID(), platform: "spotify",
          url: "https://open.spotify.com/track/another-fixture", reason: "no_existing_reward_policy" });
        for (const reason of ["administrator", "self_visit", "automated_client", "preview_not_paid_activity", "anonymous"]) {
          await recordDirectoryReferral(tx, { ...input, eventId: randomUUID(), reason, memberId: reason === "anonymous" ? null : memberId });
        }
        const rows = await tx.select().from(audit).where(and(eq(audit.entityId, creator.id), eq(audit.entityType, "creator_directory_referral")));
        assert.equal(rows.length, 9); // duplicate event ID did not add a raw referral
        assert.equal(rows.filter(row => row.afterState?.rewardEligible).length, 1);
        assert.equal(rows.filter(row => row.afterState?.verifiedQtoneLinkVisit).length, 2); // one Instagram + one Spotify
        assert.equal(rows.filter(row => row.afterState?.verificationReason === "repeat_within_30_days").length, 2);
        assert.ok(rows.every(row => row.afterState?.verifiedExternalPlay === false));
        assert.equal(rows.filter(row => row.afterState?.eligibilityReason === "repeat_within_30_days").length, 1);
        let recordedViews = await tx.select().from(views).where(eq(views.creatorId, creator.id));
        assert.equal(recordedViews.length, 2);
        assert.equal(recordedViews.filter(event => event.rewardQualified).length, 1);
        // Expiring the existing window permits one new event, without changing the policy.
        await tx.update(views).set({ createdAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(views.creatorId, creator.id));
        await tx.update(audit).set({ createdAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(audit.entityId, creator.id));
        await recordDirectoryReferral(tx, { ...input, eventId: randomUUID() });
        recordedViews = await tx.select().from(views).where(eq(views.creatorId, creator.id));
        assert.equal(recordedViews.length, 3);
        assert.equal(recordedViews.filter(event => event.rewardQualified).length, 2);
        assert.equal((await recordContentClick(tx, { userId: memberId, creatorId: creator.id, contentId: post.id, viewId: randomUUID() })).counted, true);
        assert.equal((await recordContentClick(tx, { userId: memberId, creatorId: creator.id, contentId: post.id, viewId: randomUUID() })).counted, false);
        const [native] = await tx.select({ n: sql<number>`count(*)::int` }).from(views).where(and(eq(views.creatorId, creator.id), eq(views.targetType, "content")));
         assert.equal(native.n, 2); // both visits are recorded; only the first earns within the 30-day window
         const [eligible] = await tx.select({ n: sql<number>`count(*)::int` }).from(views).where(and(
           eq(views.creatorId, creator.id), eq(views.targetType, "content"), eq(views.rewardQualified, true),
         ));
         assert.equal(eligible.n, 1);
        await writeOriginalRelease(tx, post.id, null);
        assert.equal((await tx.select().from(releases).where(eq(releases.contentId, post.id))).length, 0);
        throw rollback;
      });
    } catch (error) { if (error !== rollback) throw error; }
    finally { await pool.end(); }
  });
