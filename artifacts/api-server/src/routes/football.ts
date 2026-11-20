import { Router, type IRouter } from "express";
import {
  GetQtoneFootballCountriesQueryParams,
  GetQtoneFootballCountriesResponse,
  GetQtoneFootballDashboardQueryParams,
  GetQtoneFootballDashboardResponse,
  GetQtoneFootballQueryParams,
  GetQtoneFootballResponse,
  GetQtoneFootballCatalogResponse,
  GetQtoneFootballStandingsQueryParams,
  GetQtoneFootballStandingsResponse,
} from "@workspace/api-zod";
import { footballFeedPath, InvalidFootballFeedError, isFootballDate, loadFootballFeed, selectFootballDate } from "../lib/football-feed";
import { hasActiveQtonePreview } from "../lib/qtone-preview";
import { loadFootballCatalog } from "../lib/scorebat-catalog";
import {
  ApiFootballUnavailableError,
  InvalidFootballCountryError,
  loadFootballCountries,
  loadFootballDashboard,
  loadFootballStandings,
} from "../lib/api-football";

const router: IRouter = Router();

router.get("/qtone/football/countries", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = GetQtoneFootballCountriesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose Europe or Africa." });
    return;
  }
  if (!process.env.API_FOOTBALL_API_KEY?.trim()) {
    res.status(503).json({ error: "Football country data is not configured yet." });
    return;
  }
  try {
    res.json(GetQtoneFootballCountriesResponse.parse(await loadFootballCountries(parsed.data.region)));
  } catch (error) {
    req.log.warn({ category: error instanceof ApiFootballUnavailableError ? error.category : "response_validation" }, "Football country directory unavailable");
    res.status(502).json({ error: "Countries could not be loaded. Please try again shortly." });
  }
});

router.get("/qtone/football/dashboard", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = GetQtoneFootballDashboardQueryParams.safeParse(req.query);
  if (["region", "country", "date", "view"].some(key =>
    req.query[key] !== undefined && typeof req.query[key] !== "string") ||
    !parsed.success || (parsed.data.date && !isFootballDate(parsed.data.date))) {
    res.status(400).json({ error: "Choose a valid region, country, view, and UTC date." });
    return;
  }
  if (!process.env.API_FOOTBALL_API_KEY?.trim()) {
    res.status(503).json({ error: "Football scores are not configured yet." });
    return;
  }
  try {
    const data = await loadFootballDashboard({
      region: parsed.data.region ?? "europe",
      country: parsed.data.country ?? "all",
      date: parsed.data.date ?? new Date().toISOString().slice(0, 10),
      view: parsed.data.view ?? "live",
    });
    res.json(GetQtoneFootballDashboardResponse.parse(data));
  } catch (error) {
    if (error instanceof InvalidFootballCountryError) {
      res.status(400).json({ error: error.message });
      return;
    }
    req.log.warn({ category: error instanceof ApiFootballUnavailableError ? error.category : "response_validation" }, "Football dashboard provider unavailable");
    res.status(502).json({ error: "Football results could not be loaded. Please try again shortly." });
  }
});

router.get("/qtone/football/standings", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = GetQtoneFootballStandingsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a valid competition and season." });
    return;
  }
  if (!process.env.API_FOOTBALL_API_KEY?.trim()) {
    res.status(503).json({ error: "Football standings are not configured yet." });
    return;
  }
  try {
    const standings = await loadFootballStandings(parsed.data.leagueId, parsed.data.season);
    if (!standings) {
      res.status(404).json({ error: "No standings are available for this competition." });
      return;
    }
    res.json(GetQtoneFootballStandingsResponse.parse(standings));
  } catch (error) {
    req.log.warn({ category: error instanceof ApiFootballUnavailableError ? error.category : "response_validation" }, "Football standings provider unavailable");
    res.status(502).json({ error: "League standings could not be loaded. Please try again shortly." });
  }
});

router.get("/qtone/football/catalog", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!process.env.SCOREBAT_API_TOKEN?.trim()) {
    res.status(503).json({ error: "Football feeds are not configured yet." });
    return;
  }
  try {
    res.json(GetQtoneFootballCatalogResponse.parse(await loadFootballCatalog()));
  } catch {
    req.log.warn("Football catalog provider unavailable");
    res.status(502).json({ error: "Teams and competitions could not be loaded. Please try again shortly." });
  }
});

router.get("/qtone/football", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = GetQtoneFootballQueryParams.safeParse(req.query);
  if (["date", "feed", "slug"].some(key => req.query[key] !== undefined && typeof req.query[key] !== "string") ||
    !parsed.success || (parsed.data.date && !isFootballDate(parsed.data.date))) {
    res.status(400).json({ error: "Choose a valid date in YYYY-MM-DD format." });
    return;
  }
  if (!process.env.SCOREBAT_API_TOKEN?.trim()) {
    res.status(503).json({ error: "Football highlights are not configured yet." });
    return;
  }
  try {
    const kind = parsed.data.feed ?? "featured";
    footballFeedPath(kind, parsed.data.slug);
    const feed = await loadFootballFeed(kind, parsed.data.slug);
    const selected = selectFootballDate(feed.matches,
      parsed.data.date ?? (kind === "live" ? new Date().toISOString().slice(0, 10) : undefined));
    const playbackAllowed = hasActiveQtonePreview(req);
    const data = GetQtoneFootballResponse.parse({
      provider: "Scorebat",
      feed: kind,
      ...(parsed.data.slug ? { slug: parsed.data.slug } : {}),
      ...selected,
      matches: selected.matches.map(match => ({
        ...match,
        videos: match.videos.map(video => ({ ...video, embedUrl: playbackAllowed ? video.embedUrl : "" })),
      })),
      playbackAllowed,
      fetchedAt: feed.fetchedAt,
      resultsAvailable: false,
      notice: kind === "live"
        ? "Official upcoming and live-stream listings, ordered by date. Scorebat does not confirm live status; availability varies by match and region. Dates are UTC."
        : kind === "replay"
          ? "Official stream replays. Older streams are treated as replays after a three-hour kickoff grace period because Scorebat does not provide match status. Availability varies by match and region."
        : "Official Scorebat videos. Coverage varies by feed and is not a complete match archive. Dates are UTC.",
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(data);
  } catch (error) {
    if (error instanceof InvalidFootballFeedError) {
      res.status(400).json({ error: error.message });
      return;
    }
    req.log.warn("Football highlights provider unavailable");
    res.status(502).json({ error: "Football highlights could not be loaded. Please try again shortly." });
  }
});

export default router;
