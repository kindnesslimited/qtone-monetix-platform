import { createHash } from "node:crypto";
import { z } from "zod";
import { isFootballSlug, isKnownFootballFeed, loadFootballCatalog } from "./scorebat-catalog";
import { loadScorebatJson } from "./scorebat-provider";

export type FootballFeedKind = "featured" | "live" | "replay" | "competition" | "team";
export class InvalidFootballFeedError extends Error {}

export function footballFeedPath(kind: FootballFeedKind, slug?: string): string {
  if (kind === "featured" || kind === "live" || kind === "replay") {
    if (slug) throw new InvalidFootballFeedError("This feed does not use a team or competition.");
    return kind === "featured" ? "featured-feed/" : "live-streams/";
  }
  if (!slug || !isFootballSlug(slug)) throw new InvalidFootballFeedError("Choose a valid team or competition.");
  return `${kind}/${slug}/`;
}

const providerFeed = z.object({
  response: z.array(z.object({
    title: z.string().max(500),
    competition: z.string().max(300),
    date: z.string().max(80),
    homeTeam: z.object({ name: z.string().max(200) }).optional(),
    awayTeam: z.object({ name: z.string().max(200) }).optional(),
    thumbnail: z.string().max(2000).optional(),
    videos: z.array(z.object({
      id: z.union([z.string(), z.number()]).optional(),
      title: z.string().max(300),
      embed: z.string().max(20000),
    })).max(30),
  })).max(1000),
});

export type FootballMatch = {
  id: string;
  title: string;
  competition: string;
  date: string;
  homeTeam: string;
  awayTeam: string;
  thumbnail: string;
  videos: { id: string; title: string; embedUrl: string }[];
  streamAvailable?: boolean;
  replayAvailable?: boolean;
};

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 20);

export function isFootballDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(`${date}T00:00:00Z`)) &&
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
}

export function officialFootballEmbed(html: string, apiToken: string): string | null {
  // Never insert upstream HTML into the page. Only accept Scorebat's official
  // iframe URL, not an arbitrary iframe or script contained in the HTML.
  const source = html.match(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
  if (!source) return null;
  try {
    const url = new URL(source.replaceAll("&amp;", "&"));
    if (url.protocol !== "https:" || url.hostname !== "www.scorebat.com" ||
      url.port || url.username || url.password || !url.pathname.startsWith("/embed/v/")) return null;
    if (apiToken && (source.includes(apiToken) ||
      [...url.searchParams.values()].some(value => value.includes(apiToken)))) return null;
    // Scorebat supplies a separate browser-facing playback token. It is NOT the
    // server API token. Preserve this official player credential; removing it
    // makes the licensed player reject the request. Discard tracking parameters.
    const playbackToken = url.searchParams.get("token");
    url.search = "";
    if (playbackToken) url.searchParams.set("token", playbackToken);
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

const REPLAY_GRACE_PERIOD_MS = 3 * 60 * 60_000;

export function isReplayCandidate(date: string, videoTitles: string[], nowMs = Date.now()): boolean {
  if (videoTitles.some(title => /\breplay\b/i.test(title))) return true;
  const kickoffMs = Date.parse(date);
  return Number.isFinite(kickoffMs) && kickoffMs < nowMs - REPLAY_GRACE_PERIOD_MS;
}

export function normalizeFootballFeed(input: unknown, apiToken: string, kind: FootballFeedKind = "featured"): FootballMatch[] {
  const feed = providerFeed.parse(input);
  const matches = new Map<string, FootballMatch>();
  for (const item of feed.response) {
    if (!Number.isFinite(Date.parse(item.date))) continue;
    const date = new Date(item.date).toISOString();
    const id = hash(`${item.title}:${date}:${item.competition}`);
    const videos = item.videos.flatMap(video => {
      const embedUrl = officialFootballEmbed(video.embed, apiToken);
      return embedUrl ? [{ id: String(video.id ?? hash(embedUrl)), title: video.title, embedUrl }] : [];
    });
    if (!videos.length) continue;
    const replayAvailable = isReplayCandidate(date, videos.map(video => video.title));
    let thumbnail = "";
    try {
      const url = new URL(item.thumbnail ?? "");
      if (url.protocol === "https:" && url.hostname === "www.scorebat.com" &&
        !url.username && !url.password && !(apiToken && url.href.includes(apiToken))) {
        url.search = "";
        url.hash = "";
        thumbnail = url.toString();
      }
    } catch { /* Missing thumbnails do not prevent playing a valid highlight. */ }
    const names = item.title.split(" - ");
    matches.set(id, {
      id, title: item.title, competition: item.competition, date, thumbnail, videos,
      homeTeam: item.homeTeam?.name ?? names[0] ?? item.title,
      awayTeam: item.awayTeam?.name ?? names.slice(1).join(" - "),
      ...(kind === "live" || kind === "replay" || videos.some(video => /\blive[\s-]+(?:stream|broadcast)\b/i.test(video.title))
        ? { streamAvailable: true } : {}),
      ...(replayAvailable ? { replayAvailable: true } : {}),
    });
  }
  return [...matches.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function selectFootballDate(matches: FootballMatch[], requestedDate?: string) {
  const availableDates = [...new Set(matches.map(match => match.date.slice(0, 10)))].sort().reverse();
  const selectedDate = requestedDate ?? availableDates[0] ?? new Date().toISOString().slice(0, 10);
  return { selectedDate, availableDates, matches: matches.filter(match => match.date.startsWith(selectedDate)) };
}

export async function loadFootballFeed(kind: FootballFeedKind = "featured", slug?: string) {
  const path = footballFeedPath(kind, slug);
  if (kind === "team" || kind === "competition") {
    if (!await isKnownFootballFeed(kind, slug!)) throw new InvalidFootballFeedError("Choose a team or competition from the available list.");
    // Consult the cached update feed before serving a scoped cache entry.
    await loadFootballCatalog();
  }
  const feed = await loadScorebatJson(path, (kind === "live" || kind === "replay" ? 5 : 15) * 60_000);
  const normalized = normalizeFootballFeed(feed.data, process.env.SCOREBAT_API_TOKEN?.trim() ?? "", kind);
  return {
    matches: kind === "replay"
      ? normalized.filter(match => match.replayAvailable)
      : kind === "live"
        ? normalized.filter(match => !match.replayAvailable)
        : normalized,
    fetchedAt: feed.fetchedAt,
  };
}
