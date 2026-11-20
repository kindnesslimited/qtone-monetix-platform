import assert from "node:assert/strict";
import test from "node:test";
import {
  filterAndSortFootballFixtures,
  normalizeFootballCountries,
  normalizeFootballFixture,
} from "./api-football";

const fixture = (
  id: number,
  leagueId: number,
  leagueName: string,
  country: string,
  status: string,
  timestamp: number,
) => ({
  fixture: {
    id,
    date: new Date(timestamp * 1000).toISOString(),
    timestamp,
    status: { short: status, long: status, elapsed: status === "1H" ? 24 : null },
    venue: { name: "Stadium" },
  },
  league: { id: leagueId, name: leagueName, country, logo: null, season: 2026, round: "Regular Season" },
  teams: {
    home: { id: id + 100, name: `Home ${id}`, logo: null, winner: null },
    away: { id: id + 200, name: `Away ${id}`, logo: null, winner: null },
  },
  goals: { home: status === "NS" ? null : 1, away: status === "NS" ? null : 0 },
});

const normalize = (values: unknown[]) =>
  values.flatMap((value) => {
    const match = normalizeFootballFixture(value);
    return match ? [match] : [];
  });

test("country directory keeps only the requested region and safe flags", () => {
  const countries = normalizeFootballCountries({
    response: [
      { name: "England", code: "GB", flag: "https://media.api-sports.io/flags/gb.svg" },
      { name: "Rwanda", code: "RW", flag: "https://media.api-sports.io/flags/rw.svg" },
      { name: "Unknown", code: null, flag: "https://untrusted.example/flag.svg" },
    ],
  }, "europe");
  assert.deepEqual(countries.map((country) => country.name), ["England"]);
  assert.equal(countries[0].flag, "https://media.api-sports.io/flags/gb.svg");
});

test("Europe defaults to Premier League, Champions League, and the top four leagues", () => {
  const matches = normalize([
    fixture(1, 140, "La Liga", "Spain", "FT", 1_800_000_100),
    fixture(2, 39, "Premier League", "England", "FT", 1_800_000_200),
    fixture(3, 40, "Championship", "England", "FT", 1_800_000_300),
    fixture(4, 78, "Bundesliga", "Germany", "NS", 1_800_000_400),
    fixture(5, 2, "UEFA Champions League", "World", "NS", 1_800_000_500),
  ]);
  const countries = [
    { name: "England", code: "GB", flag: null },
    { name: "Spain", code: "ES", flag: null },
    { name: "Germany", code: "DE", flag: null },
  ];
  const result = filterAndSortFootballFixtures(matches, "europe", "all", "all", countries);
  assert.deepEqual(result.map((match) => match.id), [2, 1, 4, 5]);
});

test("a selected country includes its other competitions", () => {
  const matches = normalize([
    fixture(1, 39, "Premier League", "England", "FT", 1_800_000_100),
    fixture(2, 40, "Championship", "England", "FT", 1_800_000_200),
    fixture(3, 140, "La Liga", "Spain", "FT", 1_800_000_300),
  ]);
  const result = filterAndSortFootballFixtures(matches, "europe", "England", "all", [
    { name: "England", code: "GB", flag: null },
    { name: "Spain", code: "ES", flag: null },
  ]);
  assert.deepEqual(result.map((match) => match.id), [1, 2]);
});

test("world countries include provider-listed countries outside Europe and Africa", () => {
  const result = normalizeFootballCountries({ response: [
    { name: "Brazil", code: "BR", flag: null }, { name: "Japan", code: "JP", flag: null },
  ] }, "world");
  assert.deepEqual(result.map(country => country.code), ["BR", "JP"]);
});

test("world country selection returns its matches without substituting a top European league", () => {
  const matches = normalize([
    fixture(1, 71, "Serie A", "Brazil", "FT", 1_800_000_100),
    fixture(2, 39, "Premier League", "England", "FT", 1_800_000_200),
  ]);
  const result = filterAndSortFootballFixtures(matches, "world", "Brazil", "results", [
    { name: "Brazil", code: "BR", flag: null }, { name: "England", code: "GB-ENG", flag: null },
  ]);
  assert.deepEqual(result.map(match => match.id), [1]);
});

test("Africa includes African country fixtures and continental championships", () => {
  const matches = normalize([
    fixture(1, 39, "Premier League", "England", "FT", 1_800_000_100),
    fixture(2, 999, "CAF Champions League", "World", "FT", 1_800_000_200),
    fixture(3, 1000, "Rwanda Premier League", "Rwanda", "FT", 1_800_000_300),
  ]);
  const result = filterAndSortFootballFixtures(matches, "africa", "all", "all", [
    { name: "Rwanda", code: "RW", flag: null },
  ]);
  assert.deepEqual(result.map((match) => match.id), [2, 3]);
});

test("live, results, and fixture views use provider status codes", () => {
  const matches = normalize([
    fixture(1, 39, "Premier League", "England", "1H", 1_800_000_100),
    fixture(2, 39, "Premier League", "England", "FT", 1_800_000_200),
    fixture(3, 39, "Premier League", "England", "NS", 1_800_000_300),
  ]);
  const countries = [{ name: "England", code: "GB", flag: null }];
  assert.deepEqual(filterAndSortFootballFixtures(matches, "europe", "all", "live", countries).map((match) => match.id), [1]);
  assert.deepEqual(filterAndSortFootballFixtures(matches, "europe", "all", "results", countries).map((match) => match.id), [2]);
  assert.deepEqual(filterAndSortFootballFixtures(matches, "europe", "all", "fixtures", countries).map((match) => match.id), [3]);
});
