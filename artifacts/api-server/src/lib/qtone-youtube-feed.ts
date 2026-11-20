import { and, eq, inArray, sql } from "drizzle-orm";
import { db, qtoneContentTable, qtoneCreatorsTable } from "@workspace/db";
import { publicYoutubePages } from "./qtone-youtube-public-api";

// One sync per creator in this process. Per-page DB locks also protect against other replicas.
const running = new Set<string>();

export async function importPublicYoutubeFeed(
  creator: typeof qtoneCreatorsTable.$inferSelect,
  database: Pick<typeof db, "transaction"> = db,
) {
  if (creator.status !== "active") throw new Error("An active profile is required.");
  const link = creator.socialLinks.find(link => link.platform === "youtube");
  if (!link) throw new Error("Add your public YouTube channel link using Edit profile first. No Google sign-in is needed.");
  if (running.has(creator.id)) throw new Error("Your YouTube import is already running. Refresh your library shortly.");
  running.add(creator.id);
  let imported = 0;
  let total = 0;
  let channelTitle = creator.displayName;
  try {
    for await (const page of publicYoutubePages(link.url, process.env.YOUTUBE_DATA_API_KEY ?? "")) {
      channelTitle = page.channelTitle;
      total += page.entries.length;
      imported += await database.transaction(async tx => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-youtube:${creator.id}`}))`);
        const [current] = await tx.select().from(qtoneCreatorsTable).where(and(
          eq(qtoneCreatorsTable.id, creator.id), eq(qtoneCreatorsTable.status, "active"),
        )).limit(1);
        if (!current || current.socialLinks.find(item => item.platform === "youtube")?.url !== link.url) {
          throw new Error("Your profile or YouTube channel changed during import. Refresh Creator Studio and start again.");
        }
        if (!page.entries.length) return 0;
        const existing = await tx.select({ sourcePostId: qtoneContentTable.sourcePostId }).from(qtoneContentTable).where(and(
          eq(qtoneContentTable.creatorId, creator.id), eq(qtoneContentTable.sourcePlatform, "youtube"),
          inArray(qtoneContentTable.sourcePostId, page.entries.map(entry => entry.videoId)),
        ));
        const seen = new Set(existing.map(item => item.sourcePostId));
        const fresh = page.entries.filter(entry => !seen.has(entry.videoId));
        if (!fresh.length) return 0; // Never republish moderated or previously removed sources.
        await tx.insert(qtoneContentTable).values(fresh.map(entry => ({
          creatorId: creator.id, title: entry.title, description: entry.description,
          category: current.primaryCategory || "Videos", contentType: "video" as const,
          sourcePlatform: "youtube" as const, sourcePostId: entry.videoId,
          sourceUrl: `https://www.youtube.com/watch?v=${entry.videoId}`,
          embedUrl: `https://www.youtube-nocookie.com/embed/${entry.videoId}?rel=0`,
          sourceThumbnailUrl: `https://i.ytimg.com/vi/${entry.videoId}/hqdefault.jpg`,
          sourcePublishedAt: entry.publishedAt, status: "published" as const,
        })));
        return fresh.length;
      });
    }
    return { imported, total, channelTitle };
  } finally {
    running.delete(creator.id);
  }
}
