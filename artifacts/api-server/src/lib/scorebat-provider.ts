// All callers construct paths from validated feed names/slugs, never upstream URLs.
type CachedFeed = { data: unknown; fetchedAt: string; expiresAt: number };
const cache = new Map<string, CachedFeed>();
const pending = new Map<string, Promise<CachedFeed>>();
const failures = new Map<string, number>();
const MAX_FEEDS = 80;
const recentMisses: number[] = [];

export function invalidateScorebatFeed(path: string, changedAt: string) {
  const item = cache.get(path);
  if (item && Date.parse(changedAt) > Date.parse(item.fetchedAt)) cache.delete(path);
}

export async function loadScorebatJson(path: string, ttlMs: number): Promise<CachedFeed> {
  const now = Date.now();
  const existing = cache.get(path);
  if (existing && existing.expiresAt > now) return existing;
  const underway = pending.get(path);
  if (underway) return underway;
  if ((failures.get(path) ?? 0) > now) throw new Error("Scorebat temporarily unavailable");
  const token = process.env.SCOREBAT_API_TOKEN?.trim();
  if (!token) throw new Error("Scorebat not configured");
  // A public selector must not allow visitors to drain the paid quota rapidly.
  // Cached reads do not consume this shared upstream-miss budget.
  while (recentMisses[0] && recentMisses[0] < now - 3_600_000) recentMisses.shift();
  if (recentMisses.length >= 60) throw new Error("Scorebat refresh budget reached");
  recentMisses.push(now);
  const request = (async () => {
    const url = new URL(`https://www.scorebat.com/video-api/v3/${path}`);
    url.searchParams.set("token", token);
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "error" });
    if (!response.ok) throw new Error("Scorebat request rejected");
    const raw = await response.text();
    if (raw.length > 3_000_000) throw new Error("Scorebat response too large");
    const result = { data: JSON.parse(raw) as unknown, fetchedAt: new Date().toISOString(), expiresAt: Date.now() + ttlMs };
    if (cache.size >= MAX_FEEDS) cache.delete(cache.keys().next().value!);
    cache.set(path, result);
    failures.delete(path);
    return result;
  })();
  pending.set(path, request);
  try {
    return await request;
  } catch {
    if (failures.size >= MAX_FEEDS) failures.delete(failures.keys().next().value!);
    failures.set(path, Date.now() + 15_000);
    // Network errors can contain the credentialed request URL. Never forward them.
    throw new Error("Scorebat temporarily unavailable");
  } finally {
    pending.delete(path);
  }
}
