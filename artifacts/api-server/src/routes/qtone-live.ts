import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { Router, type IRouter, type Response } from "express";
import {
  GetQtoneMyLiveStreamResponse,
  ListQtoneLiveStreamsResponse,
  StartQtoneMyLiveStreamBody,
  StartQtoneMyLiveStreamResponse,
} from "@workspace/api-zod";
import {
  db,
  qtoneCreatorsTable,
  qtoneLiveStreamsTable,
} from "@workspace/db";
import { requireQtoneCreator } from "../lib/qtone-auth";
import {
  publicYoutubeChannelVideoIds,
  publicYoutubeLiveStatuses,
  publicYoutubeLiveVideoDetails,
} from "../lib/qtone-youtube-public-api";
import { resolvePlatformMarket } from "../lib/platform-market";

const router: IRouter = Router();
const ACTIVE_STATUSES = ["monitoring", "live"] as const;
const YOUTUBE_REFRESH_MS = 60_000;
const YOUTUBE_CHANNEL_DISCOVERY_MS = 5 * 60_000;
const YOUTUBE_CHANNEL_BATCH_SIZE = 200;
const YOUTUBE_VIDEO_LOOKBACK_PER_CHANNEL = 5;
let lastYoutubeRefreshAt = 0;
let youtubeRefreshInFlight: Promise<void> | null = null;
let lastYoutubeChannelDiscoveryAt = 0;
let youtubeChannelDiscoveryInFlight: Promise<void> | null = null;
let youtubeChannelDiscoveryCursor = 0;

type CreatorRow = typeof qtoneCreatorsTable.$inferSelect;
type LiveRow = typeof qtoneLiveStreamsTable.$inferSelect;

function getCreator(res: Response): CreatorRow {
  return res.locals.qtoneCreator as CreatorRow;
}

function parseLiveSource(platform: string, sourceUrl: string) {
  let url: URL;
  try {
    url = new URL(sourceUrl);
  } catch {
    throw new Error("Enter a valid public link to the live stream.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    throw new Error("Live links must use HTTPS and must not include a username, password, or custom port.");
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const allowedHosts: Record<string, string[]> = {
    youtube: ["youtube.com", "m.youtube.com", "youtu.be"],
    instagram: ["instagram.com", "m.instagram.com"],
    tiktok: ["tiktok.com", "m.tiktok.com"],
    facebook: ["facebook.com", "m.facebook.com", "fb.watch"],
  };
  if (!allowedHosts[platform]?.includes(host)) {
    throw new Error(`Use a public HTTPS link from ${platform}.`);
  }

  if (platform === "youtube") {
    const videoId = host === "youtu.be"
      ? url.pathname.split("/").filter(Boolean)[0]
      : url.searchParams.get("v") ??
        url.pathname.match(/^\/(?:live|embed)\/([\w-]{11})(?:\/|$)/)?.[1];
    if (!videoId || !/^[\w-]{11}$/.test(videoId)) {
      throw new Error("For YouTube, paste the public scheduled or active live-video link, not only the channel link.");
    }
    return {
      videoId,
      embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`,
      sourceUrl: url.toString(),
    };
  }

  return { videoId: null, embedUrl: null, sourceUrl: url.toString() };
}

function serializeLiveStream(row: LiveRow, creator: CreatorRow) {
  return {
    id: row.id,
    creatorHandle: creator.handle,
    creatorName: creator.displayName,
    avatarUrl: creator.avatarUrl,
    title: row.title,
    platform: row.platform,
    sourceUrl: row.sourceUrl,
    embedUrl: row.embedUrl,
    status: row.status,
    startedAt: row.startedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function refreshYoutubeStatuses(log: { warn: (obj: object, message: string) => void }) {
  if (Date.now() - lastYoutubeRefreshAt < YOUTUBE_REFRESH_MS) return;
  if (youtubeRefreshInFlight) return youtubeRefreshInFlight;
  const apiKey = process.env.YOUTUBE_DATA_API_KEY;
  if (!apiKey) return;

  lastYoutubeRefreshAt = Date.now();
  youtubeRefreshInFlight = (async () => {
    const streams = await db.select().from(qtoneLiveStreamsTable)
      .where(and(
        eq(qtoneLiveStreamsTable.platform, "youtube"),
        inArray(qtoneLiveStreamsTable.status, [...ACTIVE_STATUSES]),
      ))
      .orderBy(asc(qtoneLiveStreamsTable.lastCheckedAt), asc(qtoneLiveStreamsTable.createdAt))
      .limit(50);
    if (!streams.length) return;

    const statusByVideo = await publicYoutubeLiveStatuses(
      streams.map((stream) => stream.videoId ?? ""),
      apiKey,
    );
    const checkedAt = new Date();
    for (const stream of streams) {
      if (!stream.videoId) continue;
      const nextStatus = statusByVideo.get(stream.videoId);
      if (!nextStatus) continue;
      const changes: Partial<typeof qtoneLiveStreamsTable.$inferInsert> = {
        status: nextStatus,
        lastCheckedAt: checkedAt,
        updatedAt: checkedAt,
      };
      if (nextStatus === "live" && stream.status !== "live") changes.startedAt = checkedAt;
      if (nextStatus === "monitoring") changes.startedAt = null;
      if (nextStatus === "ended") changes.endedAt = checkedAt;
      await db.update(qtoneLiveStreamsTable).set(changes)
        .where(and(
          eq(qtoneLiveStreamsTable.id, stream.id),
          inArray(qtoneLiveStreamsTable.status, [...ACTIVE_STATUSES]),
        ));
    }
  })().catch((error: unknown) => {
    log.warn({ err: error }, "QTONE could not refresh YouTube live statuses; keeping the last verified status");
  }).finally(() => {
    youtubeRefreshInFlight = null;
  });
  return youtubeRefreshInFlight;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index];
      if (item !== undefined) results[index] = await mapper(item);
    }
  }));
  return results;
}

/**
 * Discover public live/upcoming broadcasts on creator-listed YouTube channels.
 * The channel RSS feed is polled without API quota; video details are checked
 * in batches of 50 with the platform's server-side Data API key.
 */
async function refreshYoutubeChannelListings(log: { warn: (obj: object, message: string) => void; info: (obj: object, message: string) => void }) {
  if (Date.now() - lastYoutubeChannelDiscoveryAt < YOUTUBE_CHANNEL_DISCOVERY_MS) return;
  if (youtubeChannelDiscoveryInFlight) return youtubeChannelDiscoveryInFlight;
  const apiKey = process.env.YOUTUBE_DATA_API_KEY;
  if (!apiKey) return;

  lastYoutubeChannelDiscoveryAt = Date.now();
  youtubeChannelDiscoveryInFlight = (async () => {
    const creators = await db.select().from(qtoneCreatorsTable)
      .where(eq(qtoneCreatorsTable.status, "active"))
      .orderBy(asc(qtoneCreatorsTable.createdAt));
    const youtubeChannels = creators.flatMap(creator => {
      const link = creator.socialLinks.find(item => item.platform === "youtube");
      return link ? [{ creator, channelUrl: link.url }] : [];
    });
    if (!youtubeChannels.length) {
      youtubeChannelDiscoveryCursor = 0;
      return;
    }

    const batchSize = Math.min(YOUTUBE_CHANNEL_BATCH_SIZE, youtubeChannels.length);
    const startIndex = youtubeChannelDiscoveryCursor % youtubeChannels.length;
    const selected = Array.from({ length: batchSize }, (_, index) =>
      youtubeChannels[(startIndex + index) % youtubeChannels.length]!,
    );
    youtubeChannelDiscoveryCursor = (startIndex + batchSize) % youtubeChannels.length;

    const channelCandidates = await mapWithConcurrency(selected, 10, async ({ creator, channelUrl }) => {
      try {
        const videoIds = await publicYoutubeChannelVideoIds(
          channelUrl,
          apiKey,
          YOUTUBE_VIDEO_LOOKBACK_PER_CHANNEL,
        );
        return { creator, videoIds };
      } catch (error) {
        log.warn({ creatorId: creator.id, err: error }, "QTONE could not scan a creator's public YouTube feed");
        return { creator, videoIds: [] as string[] };
      }
    });
    const videoIds = [...new Set(channelCandidates.flatMap(item => item.videoIds))];
    const batches: string[][] = [];
    for (let index = 0; index < videoIds.length; index += 50) {
      batches.push(videoIds.slice(index, index + 50));
    }
    const details = await mapWithConcurrency(batches, 5, ids => publicYoutubeLiveVideoDetails(ids, apiKey));
    const videoById = new Map(details.flatMap(batch => [...batch.entries()]));
    const now = new Date();

    for (const { creator, videoIds: creatorVideoIds } of channelCandidates) {
      const orderedVideos = creatorVideoIds
        .map(id => videoById.get(id))
        .filter((video): video is NonNullable<typeof video> => Boolean(video));
      const candidate = orderedVideos.find(video => video.status === "live") ??
        orderedVideos.find(video => video.status === "monitoring");
      if (!candidate) continue;

      const inserted = await db.transaction(async tx => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-live:${creator.id}`}))`);
        const [current] = await tx.select({ id: qtoneLiveStreamsTable.id })
          .from(qtoneLiveStreamsTable)
          .where(and(
            eq(qtoneLiveStreamsTable.creatorId, creator.id),
            inArray(qtoneLiveStreamsTable.status, [...ACTIVE_STATUSES]),
          ))
          .limit(1);
        if (current) return false;

        const [endedBefore] = await tx.select({ id: qtoneLiveStreamsTable.id })
          .from(qtoneLiveStreamsTable)
          .where(and(
            eq(qtoneLiveStreamsTable.creatorId, creator.id),
            eq(qtoneLiveStreamsTable.videoId, candidate.videoId),
            eq(qtoneLiveStreamsTable.status, "ended"),
          ))
          .limit(1);
        if (endedBefore) return false;

        const sourceUrl = `https://www.youtube.com/watch?v=${candidate.videoId}`;
        await tx.insert(qtoneLiveStreamsTable).values({
          creatorId: creator.id,
          platform: "youtube",
          title: candidate.title,
          sourceUrl,
          embedUrl: `https://www.youtube-nocookie.com/embed/${candidate.videoId}?rel=0`,
          videoId: candidate.videoId,
          status: candidate.status,
          startedAt: candidate.status === "live" ? now : null,
          lastCheckedAt: now,
          endedAt: null,
          updatedAt: now,
        });
        return true;
      });
      if (inserted) {
        log.info({ creatorId: creator.id, videoId: candidate.videoId, status: candidate.status },
          "QTONE automatically discovered a public YouTube broadcast");
      }
    }
  })().catch((error: unknown) => {
    log.warn({ err: error }, "QTONE could not refresh automatic YouTube channel discovery");
  }).finally(() => {
    youtubeChannelDiscoveryInFlight = null;
  });
  return youtubeChannelDiscoveryInFlight;
}

router.get("/qtone/live", async (req, res): Promise<void> => {
  try {
    void refreshYoutubeChannelListings(req.log);
    await refreshYoutubeStatuses(req.log);
    const rows = await db.select({
      stream: qtoneLiveStreamsTable,
      creator: qtoneCreatorsTable,
    })
      .from(qtoneLiveStreamsTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneLiveStreamsTable.creatorId, qtoneCreatorsTable.id))
      .where(and(
        eq(qtoneLiveStreamsTable.status, "live"),
        eq(qtoneCreatorsTable.status, "active"),
        resolvePlatformMarket(req) === "qtone"
          ? eq(qtoneCreatorsTable.countryCode, "RW")
          : ne(qtoneCreatorsTable.countryCode, "RW"),
      ))
      .orderBy(desc(qtoneLiveStreamsTable.startedAt), desc(qtoneLiveStreamsTable.createdAt))
      .limit(100);
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
    res.json(ListQtoneLiveStreamsResponse.parse(rows.map(({ stream, creator }) => serializeLiveStream(stream, creator))));
  } catch (error) {
    req.log.error({ err: error }, "QTONE live broadcasts could not be loaded");
    res.status(503).json({ error: "Live broadcasts are temporarily unavailable. Please retry." });
  }
});

router.get("/qtone/me/live", requireQtoneCreator, async (req, res): Promise<void> => {
  try {
    const creator = getCreator(res);
    void refreshYoutubeChannelListings(req.log);
    await refreshYoutubeStatuses(req.log);
    const [stream] = await db.select().from(qtoneLiveStreamsTable)
      .where(and(
        eq(qtoneLiveStreamsTable.creatorId, creator.id),
        inArray(qtoneLiveStreamsTable.status, [...ACTIVE_STATUSES]),
      ))
      .limit(1);
    res.json(GetQtoneMyLiveStreamResponse.parse(stream ? serializeLiveStream(stream, creator) : null));
  } catch (error) {
    req.log.error({ err: error }, "Creator live status could not be loaded");
    res.status(503).json({ error: "Your live status is temporarily unavailable. Please retry." });
  }
});

router.post("/qtone/me/live", requireQtoneCreator, async (req, res): Promise<void> => {
  const parsed = StartQtoneMyLiveStreamBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Add a title, select the platform, and enter its public live link." });
    return;
  }
  const creator = getCreator(res);
  let source: ReturnType<typeof parseLiveSource>;
  try {
    source = parseLiveSource(parsed.data.platform, parsed.data.sourceUrl);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "This live link is not supported." });
    return;
  }

  let status: "monitoring" | "live" = "live";
  let startedAt: Date | null = new Date();
  let lastCheckedAt: Date | null = null;
  if (parsed.data.platform === "youtube") {
    const apiKey = process.env.YOUTUBE_DATA_API_KEY;
    if (!apiKey) {
      res.status(503).json({ error: "YouTube live checking is not configured. Ask a QTONE administrator to check the public YouTube API setup." });
      return;
    }
    try {
      const youtubeStatus = (await publicYoutubeLiveStatuses([source.videoId ?? ""], apiKey)).get(source.videoId ?? "");
      if (!youtubeStatus || youtubeStatus === "ended") {
        res.status(422).json({ error: "YouTube did not confirm a public, embeddable scheduled or live stream. Check the link and privacy/embed settings, then retry." });
        return;
      }
      status = youtubeStatus;
      startedAt = status === "live" ? new Date() : null;
      lastCheckedAt = new Date();
    } catch (error) {
      req.log.warn({ err: error }, "YouTube did not confirm a creator live stream");
      res.status(503).json({ error: "YouTube could not check this stream right now. Please retry shortly." });
      return;
    }
  }

  try {
    const row = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`qtone-live:${creator.id}`}))`);
      const [current] = await tx.select().from(qtoneLiveStreamsTable)
        .where(and(
          eq(qtoneLiveStreamsTable.creatorId, creator.id),
          inArray(qtoneLiveStreamsTable.status, [...ACTIVE_STATUSES]),
        ))
        .limit(1);
      const values = {
        platform: parsed.data.platform,
        title: parsed.data.title.trim(),
        sourceUrl: source.sourceUrl,
        embedUrl: source.embedUrl,
        videoId: source.videoId,
        status,
        startedAt,
        lastCheckedAt,
        endedAt: null,
        updatedAt: new Date(),
      };
      if (current) {
        const [updated] = await tx.update(qtoneLiveStreamsTable)
          .set(values)
          .where(eq(qtoneLiveStreamsTable.id, current.id))
          .returning();
        return updated;
      }
      const [created] = await tx.insert(qtoneLiveStreamsTable)
        .values({ ...values, creatorId: creator.id })
        .returning();
      return created;
    });
    res.status(201).json(StartQtoneMyLiveStreamResponse.parse(serializeLiveStream(row, creator)));
  } catch (error) {
    req.log.error({ err: error }, "Creator live broadcast could not be saved");
    res.status(503).json({ error: "Your live broadcast could not be saved. Please retry." });
  }
});

router.delete("/qtone/me/live", requireQtoneCreator, async (req, res): Promise<void> => {
  try {
    const creator = getCreator(res);
    const endedAt = new Date();
    await db.update(qtoneLiveStreamsTable)
      .set({ status: "ended", endedAt, updatedAt: endedAt })
      .where(and(
        eq(qtoneLiveStreamsTable.creatorId, creator.id),
        inArray(qtoneLiveStreamsTable.status, [...ACTIVE_STATUSES]),
      ));
    res.status(204).end();
  } catch (error) {
    req.log.error({ err: error }, "Creator live broadcast could not be ended");
    res.status(503).json({ error: "Your live broadcast could not be ended. Please retry." });
  }
});

export default router;
