import assert from "node:assert/strict";
import test, { after } from "node:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, pool, qtoneContentTable, qtoneCreatorsTable } from "@workspace/db";
import { importPublicYoutubeFeed } from "./qtone-youtube-feed";

// This test uses only rollback-isolated fixtures, never a real creator or committed test account.
after(async () => { await pool.end(); });
test("public imports publish once, preserve unpublished sources and stop after suspension", {
  skip: process.env.QTONE_PUBLIC_IMPORT_DB_TESTS !== "1",
}, async t => {
  const videoIds = ["abcdefghijk", "lmnopqrstuv", "wxyz0123456"];
  t.mock.method(globalThis, "fetch", async (input: URL | string | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/channels")) return Response.json({ items: [{
      snippet: { title: "Rollback-only fixture" },
      contentDetails: { relatedPlaylists: { uploads: "UUabcdefghijklmnopqrstuv" } },
    }] });
    if (url.pathname.endsWith("/playlistItems")) return Response.json({
      items: (url.searchParams.has("pageToken") ? [videoIds[2]] : videoIds.slice(0, 2))
        .map(id => ({ snippet: { resourceId: { videoId: id } } })),
      ...(url.searchParams.has("pageToken") ? {} : { nextPageToken: "second-page" }),
    });
    return Response.json({ items: url.searchParams.get("id")!.split(",").map(id => ({
      id, snippet: { title: `Fixture ${id}` }, status: { privacyStatus: "public", embeddable: true },
    })) });
  });
  const fixtureId = randomUUID();
  const rollback = new Error("Intentional fixture rollback");
  await assert.rejects(db.transaction(async tx => {
    const [creator] = await tx.insert(qtoneCreatorsTable).values({
      id: fixtureId, userId: `__rollback_fixture__:${fixtureId}`,
      handle: `rollback-${fixtureId}`, displayName: "Rollback-only fixture", countryCode: "RW",
      primaryCategory: "Music", status: "active",
      socialLinks: [{ platform: "youtube", url: "https://www.youtube.com/@fixture" }],
    }).returning();
    assert.deepEqual(await importPublicYoutubeFeed(creator, tx), {
      imported: 3, total: 3, channelTitle: "Rollback-only fixture",
    });
    const rows = await tx.select().from(qtoneContentTable).where(eq(qtoneContentTable.creatorId, fixtureId));
    assert.equal(rows.length, 3);
    assert.ok(rows.every(row => row.status === "published" && row.embedUrl?.startsWith("https://www.youtube-nocookie.com/embed/")));
    await tx.update(qtoneContentTable).set({ status: "draft" }).where(eq(qtoneContentTable.id, rows[0].id));
    assert.equal((await importPublicYoutubeFeed(creator, tx)).imported, 0);
    const [unchanged] = await tx.select().from(qtoneContentTable).where(eq(qtoneContentTable.id, rows[0].id));
    assert.equal(unchanged.status, "draft");
    await tx.update(qtoneCreatorsTable).set({ status: "suspended" }).where(eq(qtoneCreatorsTable.id, fixtureId));
    await assert.rejects(importPublicYoutubeFeed(creator, tx), /profile or YouTube channel changed/);
    throw rollback;
  }), error => error === rollback);
  const fixtures = await db.select({ id: qtoneCreatorsTable.id }).from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, fixtureId));
  assert.equal(fixtures.length, 0);
});
