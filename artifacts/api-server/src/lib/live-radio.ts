import { db, publishedRadioStationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

export const LIVE_STATION_SLUG = "bb-kigali-fm";
export const ICECAST_ORIGIN = "http://185.198.244.241:8000";
export const LIVE_STREAM_URL = `${ICECAST_ORIGIN}/live.mp3`;
export const EFM_STATION_SLUG = "efm-tanzania";
export const EFM_STREAM_URL = "https://cast1.my-control-panel.com/proxy/efm/efm";
export const EFM_PUBLIC_STATION = {
  slug: EFM_STATION_SLUG,
  stationName: "EFM",
  frequency: "Tanzania",
  description: "Listen live to EFM Radio from Tanzania.",
  enabled: true,
  logoUrl: "/efm-logo.jpg",
} as const;

let initialization: Promise<unknown> | undefined;
export async function getPublishedStation() {
  initialization ??= db.insert(publishedRadioStationsTable).values({
    slug: LIVE_STATION_SLUG,
    stationName: "B&B KIGALI FM",
    frequency: "89.7 FM",
    description: "Listen live to B&B KIGALI FM, broadcasting from Kigali, Rwanda.",
    enabled: true,
  }).onConflictDoNothing().catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });
  await initialization;
  const [station] = await db.select().from(publishedRadioStationsTable)
    .where(eq(publishedRadioStationsTable.slug, LIVE_STATION_SLUG));
  if (!station) throw new Error("Published radio station was not initialized.");
  return station;
}

export function publicStationConfig(station: Awaited<ReturnType<typeof getPublishedStation>>) {
  return {
    slug: station.slug,
    stationName: station.stationName,
    frequency: station.frequency,
    description: station.description,
    enabled: station.enabled,
    logoUrl: "/bb-kigali-logo.jpeg",
  };
}

type LiveStatus = {
  status: "live" | "offline" | "unreachable";
  listeners: number;
  bitrate: number | null;
  nowPlaying: string | null;
};
type StatusSnapshot = { reachable: boolean; sources: Map<string, LiveStatus> };
let statusCache: { expires: number; data: StatusSnapshot } | undefined;
let pendingStatus: Promise<StatusSnapshot> | undefined;

async function fetchStatuses(): Promise<StatusSnapshot> {
  try {
    const response = await fetch(`${ICECAST_ORIGIN}/status-json.xsl`, {
      signal: AbortSignal.timeout(6000),
      redirect: "error",
    });
    if (!response.ok) throw new Error("Icecast status request failed");
    const json = await response.json() as {
      icestats?: { source?: Record<string, unknown> | Record<string, unknown>[] };
    };
    const raw = json.icestats?.source;
    const sources = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const byMount = new Map<string, LiveStatus>();
    for (const source of sources) {
      try {
        const mount = new URL(String(source.listenurl)).pathname;
        const listeners = Number(source.listeners);
        const bitrate = Number(source.bitrate);
        byMount.set(mount, {
          status: "live",
          listeners: Number.isFinite(listeners) ? Math.max(0, Math.trunc(listeners)) : 0,
          bitrate: Number.isFinite(bitrate) && bitrate > 0 ? Math.trunc(bitrate) : null,
          nowPlaying: typeof source.title === "string" ? source.title.slice(0, 300) : null,
        });
      } catch {
        // Ignore malformed mount metadata from the public Icecast status response.
      }
    }
    return { reachable: true, sources: byMount };
  } catch {
    // A failed status request is not proof that the studio has gone offline.
    return { reachable: false, sources: new Map() };
  }
}

export async function getLiveStatus(mount = "/live.mp3"): Promise<LiveStatus> {
  if (statusCache && statusCache.expires > Date.now()) {
    const live = statusCache.data.sources.get(mount);
    if (live) return live;
    return {
      status: statusCache.data.reachable ? "offline" : "unreachable",
      listeners: 0,
      bitrate: null,
      nowPlaying: null,
    };
  }
  pendingStatus ??= fetchStatuses().then((data) => {
    statusCache = { data, expires: Date.now() + 10_000 };
    return data;
  }).finally(() => { pendingStatus = undefined; });
  const snapshot = await pendingStatus;
  return snapshot.sources.get(mount) ?? {
    status: snapshot.reachable ? "offline" : "unreachable",
    listeners: 0,
    bitrate: null,
    nowPlaying: null,
  };
}

export async function getEfmLiveStatus(): Promise<LiveStatus> {
  try {
    const response = await fetch(EFM_STREAM_URL, {
      headers: { Accept: "audio/mpeg" },
      signal: AbortSignal.timeout(8_000),
      redirect: "follow",
    });
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    const isAudio = contentType.includes("audio/") || contentType.includes("application/ogg");
    await response.body?.cancel().catch(() => {});
    return {
      status: response.ok && isAudio ? "live" : "offline",
      listeners: 0,
      bitrate: null,
      nowPlaying: null,
    };
  } catch {
    return {
      status: "unreachable",
      listeners: 0,
      bitrate: null,
      nowPlaying: null,
    };
  }
}
