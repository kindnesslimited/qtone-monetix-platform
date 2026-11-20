import type {
  FootballCountry,
  FootballDashboardFixture,
  FootballStandings,
  FootballStandingRow,
} from "@workspace/api-zod";
import { z } from "zod";

export type FootballRegion = "europe" | "africa" | "world";
export type FootballDashboardView = "live" | "results" | "fixtures" | "all";

const RAPIDAPI_HOST = "api-football-v1.p.rapidapi.com";
const MAX_RESPONSE_BYTES = 5_000_000;
const MAX_REQUESTS_PER_HOUR = 180;
const cache = new Map<string, { data: unknown; fetchedAt: string; expiresAt: number }>();
const pending = new Map<string, Promise<{ data: unknown; fetchedAt: string; expiresAt: number }>>();
const failures = new Map<string, { until: number; category: string }>();
const requestTimes: number[] = [];

export class ApiFootballUnavailableError extends Error {
  constructor(readonly category: string) {
    super("API-Football temporarily unavailable");
  }
}

const EUROPE_CODES = new Set([
  "AL", "AD", "AM", "AT", "AZ", "BY", "BE", "BA", "BG", "HR", "CY", "CZ", "DK",
  "EE", "FI", "FR", "GE", "DE", "GR", "HU", "IS", "IE", "IL", "IT", "KZ", "XK",
  "LV", "LI", "LT", "LU", "MT", "MD", "MC", "ME", "NL", "MK", "NO", "PL", "PT",
  "RO", "RU", "SM", "RS", "SK", "SI", "ES", "SE", "CH", "TR", "UA", "GB",
  "GB-ENG", "GB-SCT", "GB-WLS", "GB-NIR", "FO", "GI",
]);
const AFRICA_CODES = new Set([
  "DZ", "AO", "BJ", "BW", "BF", "BI", "CV", "CM", "CF", "TD", "KM", "CG", "CD", "CI",
  "DJ", "EG", "GQ", "ER", "SZ", "ET", "GA", "GM", "GH", "GN", "GW", "KE", "LS", "LR",
  "LY", "MG", "MW", "ML", "MR", "MU", "MA", "MZ", "NA", "NE", "NG", "RW", "ST", "SN",
  "SC", "SL", "SO", "ZA", "SS", "SD", "TZ", "TG", "TN", "UG", "ZM", "ZW",
]);
const EUROPE_TOP_LEAGUES = [
  { id: 39, country: "England", rank: 0 },
  { id: 140, country: "Spain", rank: 1 },
  { id: 78, country: "Germany", rank: 2 },
  { id: 135, country: "Italy", rank: 3 },
  { id: 61, country: "France", rank: 4 },
  { id: 2, country: "Europe", rank: 5 },
];
const AFRICA_CONTINENTAL = /caf champions league|caf confederation cup|africa cup of nations|african nations championship|caf super cup/i;
const LIVE_STATUSES = new Set(["1H", "HT", "2H", "ET", "BT", "P", "LIVE"]);
const FINISHED_STATUSES = new Set(["FT", "AET", "PEN", "AWD", "WO"]);

const envelopeSchema = z.object({
  response: z.array(z.unknown()).max(5_000),
  paging: z.object({
    current: z.number().int().positive().optional(),
    total: z.number().int().positive().optional(),
  }).optional(),
  errors: z.unknown().optional(),
});
const countrySchema = z.object({
  name: z.string().min(1).max(100),
  code: z.string().max(8).nullable().optional(),
  flag: z.string().max(1_000).nullable().optional(),
});
const providerTeamSchema = z.object({
  id: z.number().int().nullable().optional(),
  name: z.string().min(1).max(200),
  logo: z.string().max(1_000).nullable().optional(),
  winner: z.boolean().nullable().optional(),
});
const fixtureSchema = z.object({
  fixture: z.object({
    id: z.number().int().positive(),
    date: z.string().max(80),
    timestamp: z.number().int().optional(),
    status: z.object({
      short: z.string().min(1).max(20),
      long: z.string().max(100),
      elapsed: z.number().int().nullable().optional(),
    }),
    venue: z.object({ name: z.string().max(200).nullable().optional() }).optional(),
  }),
  league: z.object({
    id: z.number().int().nullable().optional(),
    name: z.string().min(1).max(200),
    country: z.string().max(100).nullable().optional(),
    logo: z.string().max(1_000).nullable().optional(),
    season: z.number().int().nullable().optional(),
    round: z.string().max(200).nullable().optional(),
  }),
  teams: z.object({ home: providerTeamSchema, away: providerTeamSchema }),
  goals: z.object({
    home: z.number().int().nullable(),
    away: z.number().int().nullable(),
  }),
}).passthrough();

const countryKey = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

function safeProviderImage(value: string | null | undefined, allowedPath: string): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "media.api-sports.io" &&
      !url.port && !url.username && !url.password && url.pathname.startsWith(allowedPath)
      ? url.toString()
      : "";
  } catch {
    return "";
  }
}

function hasProviderErrors(errors: unknown): boolean {
  if (Array.isArray(errors)) return errors.length > 0;
  if (errors && typeof errors === "object") return Object.keys(errors).length > 0;
  return typeof errors === "string" && errors.trim().length > 0;
}

async function loadApiFootballJson(
  endpoint: "countries" | "fixtures" | "standings",
  params: Record<string, string>,
  ttlMs: number,
) {
  const search = new URLSearchParams(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)));
  const key = `${endpoint}?${search.toString()}`;
  const now = Date.now();
  const stored = cache.get(key);
  if (stored && stored.expiresAt > now) return stored;
  const underway = pending.get(key);
  if (underway) return underway;
  const failed = failures.get(key);
  if (failed && failed.until > now) throw new ApiFootballUnavailableError(failed.category);
  const token = process.env.API_FOOTBALL_API_KEY?.trim();
  if (!token) throw new Error("API-Football not configured");

  while (requestTimes[0] && requestTimes[0] < now - 3_600_000) requestTimes.shift();
  if (requestTimes.length >= MAX_REQUESTS_PER_HOUR) throw new Error("API-Football refresh budget reached");
  requestTimes.push(now);

  const request = (async () => {
    try {
      const rapidApi = process.env.API_FOOTBALL_PROVIDER === "rapidapi";
      const baseUrl = rapidApi
        ? `https://${RAPIDAPI_HOST}/v3`
        : "https://v3.football.api-sports.io";
      const headers: Record<string, string> = rapidApi
        ? { "x-rapidapi-key": token, "x-rapidapi-host": RAPIDAPI_HOST, accept: "application/json" }
        : { "x-apisports-key": token, accept: "application/json" };
      const url = new URL(`${baseUrl}/${endpoint}`);
      for (const [name, value] of search) url.searchParams.set(name, value);
      const response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(15_000),
        redirect: "error",
      });
      if (!response.ok) {
        const rejected = z.object({ errors: z.object({ token: z.string().optional() }).optional() })
          .safeParse(await response.json().catch(() => null));
        const tokenError = rejected.success ? rejected.data.errors?.token ?? "" : "";
        const reason = /invalid|missing|expired|not valid/i.test(tokenError) ? "_key_rejected" : "";
        throw new ApiFootballUnavailableError(`http_${response.status}${reason}`);
      }
      const body = await response.text();
      if (body.length > MAX_RESPONSE_BYTES) throw new Error("API-Football response too large");
      const parsed = envelopeSchema.parse(JSON.parse(body));
      if (hasProviderErrors(parsed.errors)) {
        const keys = parsed.errors && typeof parsed.errors === "object"
          ? Object.keys(parsed.errors).filter(key => /^[a-z_]{1,30}$/i.test(key)).join("_")
          : "unknown";
        throw new ApiFootballUnavailableError(`provider_${keys || "rejected"}`);
      }
      const result = { data: parsed, fetchedAt: new Date().toISOString(), expiresAt: Date.now() + ttlMs };
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      cache.set(key, result);
      failures.delete(key);
      return result;
    } catch (error) {
      const unavailable = error instanceof ApiFootballUnavailableError ? error :
        new ApiFootballUnavailableError(error instanceof z.ZodError ? "response_schema" :
          error instanceof SyntaxError ? "invalid_json" : "network_or_timeout");
      failures.set(key, { until: Date.now() + 15_000, category: unavailable.category });
      throw unavailable;
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, request);
  return request;
}

function readEnvelope(value: unknown) {
  return envelopeSchema.parse(value);
}

export function normalizeFootballCountries(input: unknown, region: FootballRegion): FootballCountry[] {
  const response = readEnvelope(input).response;
  const allowed = region === "europe" ? EUROPE_CODES : AFRICA_CODES;
  const countries = new Map<string, FootballCountry>();
  for (const raw of response) {
    const parsed = countrySchema.safeParse(raw);
    if (!parsed.success) continue;
    const code = parsed.data.code?.toUpperCase() ?? null;
    if (!code || (region !== "world" && !allowed.has(code))) continue;
    countries.set(code, {
      name: parsed.data.name.trim(),
      code,
      flag: safeProviderImage(parsed.data.flag, "/flags/") || null,
    });
  }
  return [...countries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function normalizeFootballFixture(input: unknown): FootballDashboardFixture | null {
  const parsed = fixtureSchema.safeParse(input);
  if (!parsed.success) return null;
  const raw = parsed.data;
  const dateMs = Date.parse(raw.fixture.date);
  if (!Number.isFinite(dateMs)) return null;
  return {
    id: raw.fixture.id,
    date: new Date(dateMs),
    timestamp: raw.fixture.timestamp ?? Math.floor(dateMs / 1000),
    status: {
      short: raw.fixture.status.short.trim().toUpperCase(),
      long: raw.fixture.status.long.trim(),
      elapsed: raw.fixture.status.elapsed ?? null,
    },
    league: {
      id: raw.league.id ?? null,
      name: raw.league.name.trim(),
      country: raw.league.country?.trim() ?? "",
      code: null,
      logo: safeProviderImage(raw.league.logo, "/football/"),
      season: raw.league.season ?? null,
      round: raw.league.round?.trim() ?? null,
    },
    home: {
      id: raw.teams.home.id ?? null,
      name: raw.teams.home.name.trim(),
      logo: safeProviderImage(raw.teams.home.logo, "/football/"),
      winner: raw.teams.home.winner ?? null,
    },
    away: {
      id: raw.teams.away.id ?? null,
      name: raw.teams.away.name.trim(),
      logo: safeProviderImage(raw.teams.away.logo, "/football/"),
      winner: raw.teams.away.winner ?? null,
    },
    goalsHome: raw.goals.home,
    goalsAway: raw.goals.away,
    venue: raw.fixture.venue?.name?.trim() || null,
  };
}

function competitionRank(match: FootballDashboardFixture, region: FootballRegion): number {
  if (region !== "africa") {
    return EUROPE_TOP_LEAGUES.find((league) => league.id === match.league.id)?.rank ?? EUROPE_TOP_LEAGUES.length;
  }
  const name = match.league.name;
  if (/caf champions league/i.test(name)) return 0;
  if (/caf confederation cup/i.test(name)) return 1;
  if (/africa cup of nations/i.test(name)) return 2;
  if (/african nations championship/i.test(name)) return 3;
  return 4;
}

export function filterAndSortFootballFixtures(
  matches: FootballDashboardFixture[],
  region: FootballRegion,
  country: string,
  view: FootballDashboardView,
  countries: FootballCountry[],
): FootballDashboardFixture[] {
  const countryCodes = new Map(countries.map((entry) => [countryKey(entry.name), entry.code]));
  const selectedCountry = country.toLowerCase() === "all" ? null : countryKey(country);
  return matches.filter((match) => {
    const normalizedCountry = countryKey(match.league.country);
    const code = countryCodes.get(normalizedCountry);
    const isContinentalAfrica = region === "africa" && AFRICA_CONTINENTAL.test(match.league.name);
    const isPriorityEuropeanCompetition = EUROPE_TOP_LEAGUES.some((league) => league.id === match.league.id && league.id === 2);
    const isInRegion = region === "world" ? true : region === "europe"
      ? (code ? EUROPE_CODES.has(code) : isPriorityEuropeanCompetition)
      : (code ? AFRICA_CODES.has(code) : isContinentalAfrica);
    if (selectedCountry) {
      if (normalizedCountry !== selectedCountry) return false;
    } else if (!isInRegion) return false;

    if (region === "europe" && !selectedCountry) {
      if (!EUROPE_TOP_LEAGUES.some((league) => league.id === match.league.id)) return false;
    }
    if (region === "africa" && !selectedCountry && !isInRegion) return false;

    if (view === "live" && !LIVE_STATUSES.has(match.status.short)) return false;
    if (view === "results" && !FINISHED_STATUSES.has(match.status.short)) return false;
    if (view === "fixtures" && !["NS", "TBD"].includes(match.status.short)) return false;
    return true;
  }).sort((a, b) => {
    const rankDifference = competitionRank(a, region) - competitionRank(b, region);
    if (rankDifference) return rankDifference;
    if (view === "results") return b.timestamp - a.timestamp;
    return a.timestamp - b.timestamp;
  });
}

export class InvalidFootballCountryError extends Error {}

async function getCountries() {
  const result = await loadApiFootballJson("countries", {}, 24 * 60 * 60_000);
  return { envelope: readEnvelope(result.data), fetchedAt: result.fetchedAt };
}

export async function loadFootballCountries(region: FootballRegion) {
  const { envelope, fetchedAt } = await getCountries();
  return {
    provider: "API-Football" as const,
    region,
    countries: normalizeFootballCountries(envelope, region),
    fetchedAt: new Date(fetchedAt),
  };
}

export async function loadFootballDashboard(input: {
  region: FootballRegion;
  country: string;
  date: string;
  view: FootballDashboardView;
}) {
  const { region, country, date, view } = input;
  const regionalCountries = await loadFootballCountries(region);
  if (country.toLowerCase() !== "all" &&
    !regionalCountries.countries.some((entry) => countryKey(entry.name) === countryKey(country))) {
    throw new InvalidFootballCountryError("Choose a country available in the selected region.");
  }
  const live = view === "live";
  const params: Record<string, string> = live
    ? { live: "all", timezone: "UTC" }
    : { date, timezone: "UTC" };
  const ttl = live ? 30_000 : date === new Date().toISOString().slice(0, 10) ? 5 * 60_000 : 60 * 60_000;
  const first = await loadApiFootballJson("fixtures", params, ttl);
  const envelope = readEnvelope(first.data);
  const totalPages = envelope.paging?.total ?? 1;
  const all = [...envelope.response];

  const normalized = all.flatMap((item) => {
    const match = normalizeFootballFixture(item);
    return match ? [match] : [];
  });
  const matches = filterAndSortFootballFixtures(normalized, region, country, view, regionalCountries.countries);
  // The fixtures endpoint does not accept a page parameter.
  const partial = totalPages > 1;
  const notice = partial
    ? "The provider marked this fixture list as incomplete."
    : "Live status, fixtures, and final scores are supplied by API-Football. Coverage depends on the competition and data plan.";
  return {
    provider: "API-Football" as const,
    region,
    country: country.toLowerCase() === "all" ? "all" : regionalCountries.countries.find((entry) => countryKey(entry.name) === countryKey(country))!.name,
    date: live ? new Date().toISOString().slice(0, 10) : date,
    view,
    matches,
    partial,
    fetchedAt: new Date(first.fetchedAt),
    notice,
  };
}

const standingItemSchema = z.object({
  rank: z.number().int().optional(),
  team: z.object({ name: z.string().min(1).max(200), logo: z.string().max(1_000).nullable().optional() }),
  points: z.number().int().optional(),
  goalsDiff: z.number().int().optional(),
  group: z.string().max(200).nullable().optional(),
  form: z.string().max(100).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  all: z.object({
    played: z.number().int().optional(),
    win: z.number().int().optional(),
    draw: z.number().int().optional(),
    lose: z.number().int().optional(),
    goals: z.object({ for: z.number().int().optional(), against: z.number().int().optional() }),
  }).optional(),
});
const standingResponseSchema = z.object({
  response: z.array(z.object({
    league: z.object({
      id: z.number().int().positive(),
      name: z.string().min(1).max(200),
      country: z.string().max(100).nullable().optional(),
      season: z.number().int(),
      standings: z.array(z.array(z.unknown())).max(100).optional(),
    }),
  })).max(10),
});

function normalizeStandingRow(value: unknown, index: number): FootballStandingRow | null {
  const parsed = standingItemSchema.safeParse(value);
  if (!parsed.success) return null;
  const row = parsed.data;
  const stats = row.all;
  return {
    rank: row.rank ?? index + 1,
    team: row.team.name.trim(),
    logo: safeProviderImage(row.team.logo, "/football/"),
    played: stats?.played ?? 0,
    wins: stats?.win ?? 0,
    draws: stats?.draw ?? 0,
    losses: stats?.lose ?? 0,
    goalsFor: stats?.goals.for ?? 0,
    goalsAgainst: stats?.goals.against ?? 0,
    goalDifference: row.goalsDiff ?? 0,
    points: row.points ?? 0,
    form: row.form?.trim() || null,
    description: row.description?.trim() || null,
  };
}

export async function loadFootballStandings(leagueId: number, season: number): Promise<FootballStandings | null> {
  const result = await loadApiFootballJson(
    "standings",
    { league: String(leagueId), season: String(season) },
    30 * 60_000,
  );
  const envelope = standingResponseSchema.parse(result.data);
  const league = envelope.response[0]?.league;
  if (!league || league.id !== leagueId) return null;
  const groups = (league.standings ?? []).flatMap((group, groupIndex) => {
    const rows = group.flatMap((row, index) => {
      const normalized = normalizeStandingRow(row, index);
      return normalized ? [normalized] : [];
    });
    return rows.length ? [{
      name: (group[0] as { group?: string } | undefined)?.group?.trim() || `Group ${groupIndex + 1}`,
      rows,
    }] : [];
  });
  if (!groups.length) return null;
  return {
    provider: "API-Football",
    leagueId,
    league: league.name,
    country: league.country?.trim() ?? "",
    season: league.season,
    groups,
    fetchedAt: new Date(result.fetchedAt),
  };
}
