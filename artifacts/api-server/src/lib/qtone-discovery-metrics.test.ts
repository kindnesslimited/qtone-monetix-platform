import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { inArray } from "drizzle-orm";
import { db, pool, qtoneCreatorsTable as creators, qtoneContentTable as content,
  qtoneUsersTable as users, qtoneViewEventsTable as visits, qtoneFollowsTable as follows,
  qtoneReactionsTable as reactions, qtoneCommentsTable as comments } from "@workspace/db";
import { creatorDiscoveryFields } from "./qtone-discovery-metrics";
import { DEFAULT_DISCOVERY_RULES, discoveryScore } from "./qtone-discovery-ranking";

test("PostgreSQL ranking metrics stay creator-specific, bounded and independently aggregated",
  { skip: process.env.QTONE_DISCOVERY_DB_TEST !== "1" }, async () => {
    const rollback = new Error("rollback-ranking-fixtures");
    try {
      await assert.rejects(db.transaction(async tx => {
        const owner = `owner-${randomUUID()}`, viewer = `viewer-${randomUUID()}`;
        await tx.insert(users).values([{ clerkUserId: owner }, { clerkUserId: viewer }]);
        const [first, second] = await tx.insert(creators).values([1, 2].map(n => ({
          userId: n === 1 ? owner : `owner-${randomUUID()}`, handle: `rank_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
          displayName: `Fixture ${n}`, countryCode: "RW", primaryCategory: "Test", status: "active" as const,
        }))).returning();
        const [post] = await tx.insert(content).values({
          creatorId: first.id, title: "Published fixture", category: "Test", contentType: "video", status: "published",
        }).returning();
        await tx.insert(content).values({
          creatorId: first.id, title: "Do not expose draft", category: "Test", contentType: "video", status: "draft",
        });
        await tx.insert(follows).values([{ creatorId: first.id, followerUserId: viewer }, { creatorId: first.id, followerUserId: owner }]);
        await tx.insert(reactions).values([
          { contentId: post.id, userId: viewer, kind: "like" }, { contentId: post.id, userId: owner, kind: "like" },
          { contentId: post.id, userId: viewer, kind: "save" },
        ]);
        await tx.insert(comments).values([
          { contentId: post.id, userId: viewer, body: "First" }, { contentId: post.id, userId: viewer, body: "Repeated" },
          { contentId: post.id, userId: owner, body: "Self" },
        ]);
        const base = { creatorId: first.id, targetType: "content" as const, targetId: post.id, contentId: post.id };
        await tx.insert(visits).values([
          { ...base, viewId: randomUUID(), viewerUserId: viewer, rewardQualified: true },
          { ...base, viewId: randomUUID(), viewerUserId: viewer, rewardQualified: false },
          { ...base, viewId: randomUUID(), viewerUserId: owner, rewardQualified: true },
          { ...base, viewId: randomUUID(), viewerUserId: viewer, rewardQualified: true, createdAt: new Date(Date.now() - 91 * 86_400_000) },
        ]);
        const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
        const rows = await tx.select(creatorDiscoveryFields(DEFAULT_DISCOVERY_RULES, since)).from(creators).where(inArray(creators.id, [first.id, second.id]));
        const measured = rows.find(row => row.id === first.id)!;
        assert.deepEqual([measured.qualifiedVisits, measured.likes, measured.comments, measured.followers], [1, 1, 1, 1]);
        assert.equal(measured.score, discoveryScore(measured, DEFAULT_DISCOVERY_RULES));
        assert.equal(measured.score, 7);
        assert.equal(measured.latestContentId, post.id);
        assert.equal(measured.latestContentTitle, post.title);
        const empty = rows.find(row => row.id === second.id)!;
        assert.equal(empty.score, 0);
        assert.equal(empty.latestContentId, null);
        const rules = { ...DEFAULT_DISCOVERY_RULES, viewWeight: 5, likeWeight: 1, commentWeight: 0, followerWeight: 2 };
        const custom = await tx.select(creatorDiscoveryFields(rules, since)).from(creators).where(inArray(creators.id, [first.id]));
        assert.equal(custom[0].score, 8);
        throw rollback;
      }), error => error === rollback);
    } finally { await pool.end(); }
  });
