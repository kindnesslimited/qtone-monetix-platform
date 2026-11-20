import { z } from "zod";
import { invalidateScorebatFeed, loadScorebatJson } from "./scorebat-provider";

export type FootballCatalogEntry = {
  id: string;
  entityType: "competition" | "team";
  name: string;
  changedAt: string;
};

export const isFootballSlug = (slug: string) =>
  slug.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);

const popular: FootballCatalogEntry[] = [
  ["england-premier-league", "competition", "ENGLAND: Premier League"],
  ["spain-la-liga", "competition", "SPAIN: La Liga"],
  ["germany-bundesliga", "competition", "GERMANY: Bundesliga"],
  ["italy-serie-a", "competition", "ITALY: Serie A"],
  ["france-ligue-1", "competition", "FRANCE: Ligue 1"],
  ["real-madrid", "team", "Real Madrid"],
  ["barcelona", "team", "Barcelona"],
  ["arsenal", "team", "Arsenal"],
  ["chelsea", "team", "Chelsea"],
  ["liverpool", "team", "Liverpool"],
  ["manchester-city", "team", "Manchester City"],
  ["manchester-united", "team", "Manchester United"],
].map(([id, entityType, name]) => ({ id, entityType: entityType as "competition" | "team", name, changedAt: "" }));

const updateSchema = z.object({
  id: z.string().max(160),
  entityType: z.enum(["competition", "team"]),
  name: z.string().min(1).max(300),
  changedAt: z.string().max(80),
});

export function normalizeFootballCatalog(input: unknown): FootballCatalogEntry[] {
  const raw = z.object({ response: z.array(z.unknown()).max(5000) }).parse(input);
  const entries = new Map<string, FootballCatalogEntry>();
  for (const entry of popular) entries.set(`${entry.entityType}:${entry.id}`, entry);
  for (const item of raw.response) {
    const result = updateSchema.safeParse(item);
    if (!result.success || !isFootballSlug(result.data.id) ||
      !Number.isFinite(Date.parse(result.data.changedAt))) continue;
    const entry = { ...result.data, changedAt: new Date(result.data.changedAt).toISOString() };
    const key = `${entry.entityType}:${entry.id}`;
    const previous = entries.get(key);
    if (!previous?.changedAt || previous.changedAt < entry.changedAt) entries.set(key, entry);
  }
  return [...entries.values()].sort((a, b) => b.changedAt.localeCompare(a.changedAt) || a.name.localeCompare(b.name));
}

export async function loadFootballCatalog() {
  const feed = await loadScorebatJson("updated-endpoints/", 15 * 60_000);
  const entries = normalizeFootballCatalog(feed.data);
  // Updated Endpoints refreshes only feeds which actually changed. We do not
  // fetch every returned team/competition, which would waste the paid quota.
  for (const entry of entries) {
    if (entry.changedAt) invalidateScorebatFeed(`${entry.entityType}/${entry.id}/`, entry.changedAt);
  }
  return {
    entries,
    fetchedAt: feed.fetchedAt,
    notice: "Recently updated team and competition feeds from Scorebat, plus popular shortcuts. This is not a complete directory of every team or competition.",
  };
}

export async function isKnownFootballFeed(kind: "competition" | "team", slug: string) {
  if (popular.some(entry => entry.entityType === kind && entry.id === slug)) return true;
  const catalog = await loadFootballCatalog();
  return catalog.entries.some(entry => entry.entityType === kind && entry.id === slug);
}
