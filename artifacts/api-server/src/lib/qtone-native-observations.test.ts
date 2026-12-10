import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, sql } from "drizzle-orm";
import { db, pool, qtoneContentObservationsTable as observations, qtoneCreatorsTable as creators,
  qtoneContentTable as content, qtoneViewEventsTable as rewards } from "@workspace/db";
import { ensureNativeObservationSchema, saveNativeObservation } from "./qtone-native-observations";

test("observations are unique, ownership-bound, bounded, monotonic and outside reward records",
  { skip: process.env.QTONE_OBSERVATION_DB_TEST !== "1" }, async () => {
    const rollback = new Error("rollback-observation-fixture");
    try {
      await ensureNativeObservationSchema();
      await ensureNativeObservationSchema();
      await db.transaction(async tx => {
        const [owner] = await tx.insert(creators).values({
          userId: `observation-owner-${randomUUID()}`, handle: `obs_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
          displayName: "Rollback fixture", countryCode: "RW", primaryCategory: "Test", status: "active",
        }).returning();
        const [post, other] = await tx.insert(content).values(["First", "Second"].map(title => ({
          creatorId: owner.id, title, category: "Test", contentType: "video" as const, status: "published" as const,
        }))).returning();
        const input = { sessionId: randomUUID(), contentId: post.id, creatorId: owner.id,
          viewerUserId: `observer-${randomUUID()}`, platform: "qtone", sourceUrl: null,
          playedSeconds: 0, event: "start" as const };
        assert.equal(await saveNativeObservation(input, tx), true);
        assert.equal(await saveNativeObservation(input, tx), true);
        await tx.update(observations).set({ startedAt: new Date(Date.now() - 10_000) }).where(eq(observations.sessionId, input.sessionId));
        assert.equal(await saveNativeObservation({ ...input, playedSeconds: 999, event: "progress" }, tx), true);
        let [session] = await tx.select().from(observations).where(eq(observations.sessionId, input.sessionId));
        assert.ok(session.observedSeconds <= 13);
        const maximum = session.observedSeconds;
        await saveNativeObservation({ ...input, playedSeconds: 1, event: "pause" }, tx);
        [session] = await tx.select().from(observations).where(eq(observations.sessionId, input.sessionId));
        assert.equal(session.observedSeconds, maximum);
        assert.equal(await saveNativeObservation({ ...input, viewerUserId: "not-this-viewer" }, tx), false);
        assert.equal(await saveNativeObservation({ ...input, contentId: other.id }, tx), false);
        await saveNativeObservation({ ...input, playedSeconds: 10, event: "complete" }, tx);
        const rows = await tx.select().from(observations).where(eq(observations.sessionId, input.sessionId));
        assert.equal(rows.length, 1);
        assert.equal(rows[0].completed, true);
        const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(rewards).where(eq(rewards.creatorId, owner.id));
        assert.equal(count.n, 0);
        throw rollback;
      });
    } catch (error) { if (error !== rollback) throw error; }
    finally { await pool.end(); }
  });
