import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  getGetQtoneFootballCountriesQueryKey,
  getGetQtoneFootballDashboardQueryKey,
  getGetQtoneFootballCatalogQueryKey,
  getGetQtoneFootballQueryKey,
  getGetQtoneFootballStandingsQueryKey,
  useGetQtoneFootballCountries,
  useGetQtoneFootballDashboard,
  useGetQtoneFootballStandings,
  useGetQtoneFootball,
  useGetQtoneFootballCatalog,
} from "@workspace/api-client-react";
import type { FootballCatalogEntry, FootballDashboardFixture, FootballMatch } from "@workspace/api-client-react";
import { Activity, CalendarDays, ChevronLeft, ChevronRight, Clock, History, Info, MapPin, PlayCircle, Radio, RefreshCw, Search, Shield, Star, TableProperties, Trophy, Tv, X } from "lucide-react";
import { isMonetixBrand } from "@/lib/platform-brand";
import "./football.css";

type FeedKind = "live" | "replay" | "featured" | "competition" | "team";
const DEFAULT_SLUG: Record<FeedKind, string | undefined> = { live: undefined, replay: undefined, featured: undefined, competition: "england-premier-league", team: "arsenal" };
const FALLBACK_NAMES: Record<string, string> = {
  "england-premier-league": "England: Premier League",
  "spain-la-liga": "Spain: La Liga",
  "germany-bundesliga": "Germany: Bundesliga",
  "italy-serie-a": "Italy: Serie A",
  "france-ligue-1": "France: Ligue 1",
  arsenal: "Arsenal",
};
const PRIORITY_LEAGUES = [
  { slug: "england-premier-league", label: "Premier League", terms: ["england: premier league"] },
  { slug: "spain-la-liga", label: "La Liga", terms: ["spain: la liga", "spain: primera division"] },
  { slug: "germany-bundesliga", label: "Bundesliga", terms: ["germany: bundesliga"] },
  { slug: "italy-serie-a", label: "Serie A", terms: ["italy: serie a"] },
  { slug: "france-ligue-1", label: "Ligue 1", terms: ["france: ligue 1"] },
  { slug: "uefa-champions-league", label: "Champions League", terms: ["uefa: champions league", "uefa champions league", "europe: champions league"] },
];
const TOP_LEAGUES = [
  { id: 39, name: "Premier League", country: "England" },
  { id: 140, name: "La Liga", country: "Spain" },
  { id: 78, name: "Bundesliga", country: "Germany" },
  { id: 135, name: "Serie A", country: "Italy" },
  { id: 61, name: "Ligue 1", country: "France" },
  { id: 2, name: "UEFA Champions League", country: "Europe" },
];
const topRank = (id: number | null) => { const i = TOP_LEAGUES.findIndex((l) => l.id === id); return i < 0 ? TOP_LEAGUES.length : i; };
const leagueIndex = (value: string) => {
  const normalized = value.toLowerCase();
  return PRIORITY_LEAGUES.findIndex(({ slug, terms }) => normalized.includes(slug) ||
    (slug === "uefa-champions-league" && /^champions league(?:$|:)/.test(normalized)) ||
    terms.some((term) => normalized.includes(term)));
};
const leagueRank = (value: string) => {
  const rank = leagueIndex(value);
  return rank < 0 ? PRIORITY_LEAGUES.length : rank;
};

const dateLabel = (d: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });
const utcTime = (iso: string) => {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? "Time n/a" : `${t.toLocaleTimeString("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit" })} UTC`;
};
const utcStamp = (iso: string) => {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? "n/a" : `${t.toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} UTC`;
};
const shiftDay = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10);
};
const todayUtc = () => new Date().toISOString().slice(0, 10);
const currentProviderSeason = () => {
  const now = new Date();
  return now.getUTCFullYear() - (now.getUTCMonth() < 7 ? 1 : 0);
};

const TABS: { id: FeedKind | "updated"; label: string; icon: typeof Radio }[] = [
  { id: "live", label: "Live streams", icon: Radio },
  { id: "replay", label: "Replays", icon: History },
  { id: "featured", label: "Featured", icon: Star },
  { id: "competition", label: "Competition", icon: Trophy },
  { id: "team", label: "Team", icon: Shield },
  { id: "updated", label: "Updated", icon: History },
];

export function FootballPage({ canPlay, accessPrompt }: { canPlay: boolean; accessPrompt: ReactNode }) {
  const [feedKind, setFeedKind] = useState<FeedKind>("live");
  const [slug, setSlug] = useState<string | undefined>(undefined);
  const [showUpdated, setShowUpdated] = useState(false);
  const [date, setDate] = useState<string | undefined>(undefined);
  const [liveLeagueFilter, setLiveLeagueFilter] = useState<number>(0);
  const [open, setOpen] = useState<{ matchId: string; videoId: string } | null>(null);
  const [knownDates, setKnownDates] = useState<string[]>([]);

  const params = useMemo(() => ({ feed: feedKind, ...(slug ? { slug } : {}), ...(date ? { date } : {}) }), [feedKind, slug, date]);
  const q = useGetQtoneFootball(params, {
    query: {
      queryKey: [...getGetQtoneFootballQueryKey(params), canPlay],
      staleTime: 5 * 60_000,
      refetchInterval: 5 * 60_000,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  });
  const cat = useGetQtoneFootballCatalog({
    query: {
      queryKey: getGetQtoneFootballCatalogQueryKey(),
      staleTime: 15 * 60_000,
      refetchInterval: 15 * 60_000,
      refetchIntervalInBackground: false,
      retry: 1,
    },
  });

  // Only accept data that belongs to the exact feed + slug + date requested.
  const d = q.data;
  const feed = d && (d.feed ?? "featured") === feedKind && (d.slug || undefined) === slug && (!date || d.selectedDate === date) ? d : undefined;
  const feedId = `${feedKind}:${slug ?? ""}`;
  useEffect(() => { if (feed?.availableDates) setKnownDates(feed.availableDates); }, [feed]);
  useEffect(() => { setOpen(null); }, [date, canPlay, feedId]);

  const choose = (k: FeedKind, s?: string) => {
    const nextSlug = s ?? DEFAULT_SLUG[k];
    if (k === feedKind && nextSlug === slug) return;
    setFeedKind(k); setSlug(nextSlug); setDate(undefined); setKnownDates([]); setOpen(null); setLiveLeagueFilter(0);
  };

  const entries = cat.data?.entries ?? [];
  const nameFor = (id?: string) => (id && (entries.find((e) => e.id === id)?.name || FALLBACK_NAMES[id])) || id || "";
  const shown = date ?? feed?.selectedDate;
  const shortcuts = useMemo(() => knownDates.slice(0, 7), [knownDates]);
  const selectDay = (v: string) => { if (v && v !== shown) { setDate(v); setOpen(null); } };
  const today = todayUtc();
  const isLive = feedKind === "live";
  const playable = canPlay && !!feed?.playbackAllowed;

  const orderedMatches = useMemo(() => {
    if (!feed) return [];
    return feed.matches.map((match, index) => ({ match, index }))
      .sort((a, b) => leagueRank(a.match.competition) - leagueRank(b.match.competition) || a.index - b.index)
      .map(({ match }) => match);
  }, [feed, feedKind]);
  const leagueCounts = useMemo(() => PRIORITY_LEAGUES.map((_, index) => feed?.matches.filter((match) => leagueIndex(match.competition) === index).length ?? 0), [feed]);
  const visibleMatches = useMemo(() => orderedMatches.filter((match) => (feedKind !== "live" && feedKind !== "replay") || leagueIndex(match.competition) === liveLeagueFilter), [orderedMatches, liveLeagueFilter, feedKind]);
  const coveredTotal = leagueCounts.reduce((a, b) => a + b, 0);
  const heading = isLive ? <>Official <em>streams</em></>
    : feedKind === "replay" ? <>Official <em>match replays</em></>
    : feedKind === "featured" ? <>Featured <em>match videos</em></>
    : <>{nameFor(slug)} <em>{feedKind === "team" ? "team feed" : "competition"}</em></>;

  return (
    <div className="football-page" data-brand={isMonetixBrand ? "monetix" : "qtone"} data-testid="page-football">
      <DashboardPanel />
      <div className="football-video-intro">
        <span className="football-section-kicker"><Tv size={14} aria-hidden /> Official video desk</span>
        <h2>Watch the match, <em>from the source.</em></h2>
        <p>Scorebat streams, replays and highlights stay separate from provider-backed scores.</p>
      </div>
      <header className="football-hero">
        <div className="football-hero-copy">
          <span className="football-kicker"><Tv size={14} aria-hidden /> Football</span>
          <h1 data-testid="text-football-heading">{heading}</h1>
          <p>{isLive
            ? "Official Scorebat streams, grouped by UTC day. Availability varies by match and region."
            : feedKind === "replay" ? "Official replays supplied by Scorebat, grouped by UTC day."
            : "Official match videos from Scorebat, grouped by UTC day. Some entries may also include an official stream or replay."}</p>
        </div>
        <div className="football-hero-day" aria-live="polite">
          <CalendarDays size={18} aria-hidden />
          <span>{shown ? dateLabel(shown, { weekday: "long" }) : isLive ? "Today" : "Latest"}</span>
          <strong>{shown ? dateLabel(shown, { day: "numeric", month: "short", year: "numeric" }) : "Loading day"}</strong>
        </div>
      </header>

      <nav className="football-tabs" aria-label="Football feeds">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = id === "updated" ? showUpdated : !showUpdated && feedKind === id;
          return (
            <button key={id} type="button" className="football-tab" aria-current={active ? "page" : undefined} data-testid={`tab-football-${id}`}
              onClick={() => { if (id === "updated") setShowUpdated((v) => !v); else { setShowUpdated(false); choose(id); } }}>
              <Icon size={15} aria-hidden /><span>{label}</span>
            </button>
          );
        })}
        <button type="button" className="football-tab football-tab-epl" aria-pressed={feedKind === "competition" && slug === "england-premier-league"}
          onClick={() => { setShowUpdated(false); choose("competition", "england-premier-league"); }} data-testid="button-shortcut-epl">
          Premier League
        </button>
      </nav>

      {(isLive || feedKind === "replay") && (
        <section className="football-live-filters" aria-label="Filter live feed by league" data-testid="panel-live-league-filters">
          <div className="football-live-filters-heading">
            <strong>Top-league video coverage</strong>
            <span aria-live="polite">{`${visibleMatches.length} ${visibleMatches.length === 1 ? "match" : "matches"} · ${PRIORITY_LEAGUES[liveLeagueFilter].label} · ${coveredTotal} across the top leagues`}</span>
          </div>
          <div className="football-live-filter-buttons" role="group" aria-label="Live league filters">
            {PRIORITY_LEAGUES.map(({ slug, label }, index) => (
              <button key={slug} type="button" className="football-live-filter" aria-pressed={liveLeagueFilter === index}
                onClick={() => setLiveLeagueFilter(index)} data-testid={`button-live-league-${slug}`}>
                <span>{label}</span><span className="football-live-filter-count">{leagueCounts[index]}</span>
              </button>
            ))}
          </div>
          <p className="football-live-filters-note">Live streams and replays are limited to the Premier League, La Liga, Bundesliga, Serie A, Ligue 1 and the UEFA Champions League. Other competitions remain in Featured, Competition and Team.</p>
        </section>
      )}

      {showUpdated && <UpdatedPanel entries={entries} loading={cat.isLoading} error={cat.isError && !cat.data} onRetry={() => cat.refetch()} notice={cat.data?.notice}
        fetchedAt={cat.data?.fetchedAt} onPick={(e) => { setShowUpdated(false); choose(e.entityType, e.id); }} />}

      {(feedKind === "competition" || feedKind === "team") && !showUpdated && (
        <EntityPicker kind={feedKind} entries={entries} value={slug} nameFor={nameFor} onPick={(s) => choose(feedKind, s)} catalogLoading={cat.isLoading} />
      )}

      <section className="football-controls" aria-label="Choose a day">
        <div className="football-stepper">
          <button type="button" className="football-icon-btn" aria-label="Previous day" disabled={!shown} onClick={() => shown && selectDay(shiftDay(shown, -1))} data-testid="button-prev-day"><ChevronLeft size={18} /></button>
          <label className="football-date">
            <span className="football-sr">Feed date (UTC)</span>
            <input type="date" value={shown ?? ""} max={today} onChange={(e) => selectDay(e.target.value)} data-testid="input-football-date" />
          </label>
          <button type="button" className="football-icon-btn" aria-label="Next day" disabled={!shown || shown >= today} onClick={() => shown && selectDay(shiftDay(shown, 1))} data-testid="button-next-day"><ChevronRight size={18} /></button>
        </div>
        {shortcuts.length > 0 && (
          <div className="football-chips" role="group" aria-label="Days with videos in this feed">
            {shortcuts.map((v) => (
              <button key={v} type="button" className="football-chip" aria-pressed={v === shown} onClick={() => selectDay(v)} data-testid={`button-day-${v}`}>
                <span>{dateLabel(v, { weekday: "short" })}</span><strong>{dateLabel(v, { day: "numeric", month: "short" })}</strong>
              </button>
            ))}
          </div>
        )}
      </section>

      <p className="football-notice" data-testid="text-football-notice">
        <Info size={14} aria-hidden />
         <span>{feed?.notice ? `${feed.notice} ` : "Only officially supplied streams and videos are shown. "}Final scores are not supplied, and these plays do not earn creator rewards.</span>
      </p>

      {!canPlay && <div className="football-access" role="status">{accessPrompt}</div>}
      {canPlay && feed && !feed.playbackAllowed && <div className="football-access" role="status">
        Playback access could not be confirmed.
        <button type="button" className="football-btn" onClick={() => q.refetch()} data-testid="button-football-recheck">Check access again</button>
      </div>}

      {q.isError && !feed ? (
        <div className="football-state" role="alert">
          <h2>This feed could not load</h2>
          <p>The football feed did not respond. Check your connection and try again.</p>
          <button type="button" className="football-btn" onClick={() => q.refetch()} data-testid="button-football-retry"><RefreshCw size={16} /> Try again</button>
        </div>
      ) : !feed ? (
        <div className="football-grid" aria-busy="true" aria-label="Loading feed">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="football-skel"><div /><span /><span /></div>)}
        </div>
      ) : feed.matches.length === 0 ? (
        <div className="football-state" data-testid="state-football-empty">
          <Tv size={28} aria-hidden />
          <h2>{isLive ? "No official stream supplied" : feedKind === "replay" ? "No official replays" : "No videos"} for {dateLabel(feed.selectedDate, { day: "numeric", month: "long", year: "numeric" })}</h2>
          <p>{isLive
            ? "Scorebat has not supplied an official stream for this UTC day. This is not a playback failure. Try another day or browse the featured feed."
            : feedKind === "replay" ? "Scorebat has not supplied an official replay for this UTC day. Try another day or browse the featured feed."
            : "This feed has no videos for this day. Older days may fall outside the feed."}</p>
          {knownDates[0] && knownDates[0] !== feed.selectedDate && (
            <button type="button" className="football-btn" onClick={() => selectDay(knownDates[0])} data-testid="button-latest-day">Go to latest day in this feed</button>
          )}
          {isLive && <button type="button" className="football-btn football-btn-ghost" onClick={() => choose("featured")} data-testid="button-go-featured">Browse featured</button>}
        </div>
      ) : visibleMatches.length === 0 ? (
        <div className="football-state" data-testid="state-live-filter-empty">
          <Tv size={28} aria-hidden />
          <h2>No {PRIORITY_LEAGUES[liveLeagueFilter].label} {isLive ? "streams" : "replays"} supplied</h2>
          <p>Scorebat has not supplied an official {isLive ? "stream" : "replay"} from this league for the selected UTC day. Nothing is substituted.</p>
          {coveredTotal > 0 && <button type="button" className="football-btn" onClick={() => setLiveLeagueFilter(leagueCounts.findIndex((c) => c > 0))} data-testid="button-live-filter-next">Show a top league with coverage</button>}
        </div>
      ) : (
        <div className="football-grid">
          {visibleMatches.map((m) => (
            <MatchCard key={m.id} match={m} canPlay={playable} openVideo={open?.matchId === m.id ? open.videoId : null}
              onOpen={(v) => setOpen({ matchId: m.id, videoId: v })} onClose={() => setOpen(null)} />
          ))}
        </div>
      )}

      <footer className="football-attrib">
        <span>Videos and streams provided by <strong>Scorebat</strong></span>
        {feed && <span><Clock size={12} aria-hidden /> Updated {utcStamp(feed.fetchedAt)}{q.isFetching ? " · refreshing" : ""}</span>}
      </footer>
    </div>
  );
}

function DashboardPanel() {
  const [region, setRegion] = useState<"europe" | "africa" | "world">("europe");
  const [country, setCountry] = useState("");
  const [date, setDate] = useState(todayUtc());
  const [view, setView] = useState<"live" | "results" | "fixtures" | "all">("live");
  const [selectedLeague, setSelectedLeague] = useState<number | null>(null);
  const [countryTerm, setCountryTerm] = useState("");
  const [matchTerm, setMatchTerm] = useState("");
  const [focusLeague, setFocusLeague] = useState<number | null>(null);
  const params = useMemo(() => ({
    region,
    ...(country ? { country } : {}),
    ...(view === "live" ? {} : { date }),
    view,
  }), [region, country, date, view]);
  const countriesParams = useMemo(() => ({ region }), [region]);
  const dashboard = useGetQtoneFootballDashboard(params, {
    query: {
      queryKey: getGetQtoneFootballDashboardQueryKey(params),
      staleTime: 45_000,
      refetchInterval: view === "live" ? 60_000 : false,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  });
  const countries = useGetQtoneFootballCountries(countriesParams, {
    query: { queryKey: getGetQtoneFootballCountriesQueryKey(countriesParams), staleTime: 30 * 60_000, retry: 1 },
  });
  const leagues = useMemo(() => {
    const seen = new Map<number, { id: number; name: string; country: string; season: number }>();
    (dashboard.data?.matches ?? []).forEach((fixture) => {
      const league = fixture.league;
      if (league.id !== null && league.season !== null) {
        seen.set(league.id, { id: league.id, name: league.name, country: league.country, season: league.season });
      }
    });
    if (region === "europe" && !country) {
      const season = currentProviderSeason();
      const priority = TOP_LEAGUES;
      return [
        ...priority.map((entry) => {
          const real = seen.get(entry.id);
          return { ...entry, name: real?.name ?? entry.name, country: real?.country ?? entry.country, season };
        }),
        ...[...seen.values()].filter((entry) => !priority.some((known) => known.id === entry.id)),
      ];
    }
    return [...seen.values()];
  }, [dashboard.data?.matches, region, country]);
  const activeLeague = leagues.find((league) => league.id === selectedLeague) ?? leagues[0];
  const standingsParams = useMemo(() => ({
    leagueId: activeLeague?.id ?? 0,
    season: activeLeague?.season ?? currentProviderSeason(),
  }), [activeLeague?.id, activeLeague?.season]);
  const standings = useGetQtoneFootballStandings(standingsParams, {
    query: {
      queryKey: getGetQtoneFootballStandingsQueryKey(standingsParams),
      enabled: !!activeLeague,
      staleTime: 10 * 60_000,
      retry: 1,
    },
  });
  const fixtures = useMemo(() => {
    const t = matchTerm.trim().toLowerCase();
    return (dashboard.data?.matches ?? [])
      .filter((f) => focusLeague === null || f.league.id === focusLeague)
      .filter((f) => !t || [f.home.name, f.away.name, f.league.name, f.league.country].some((v) => v.toLowerCase().includes(t)))
      .map((fixture, index) => ({ fixture, index }))
      .sort((a, b) => topRank(a.fixture.league.id) - topRank(b.fixture.league.id) || a.index - b.index)
      .map(({ fixture }) => fixture);
  }, [dashboard.data?.matches, matchTerm, focusLeague]);
  const countryList = useMemo(() => {
    const t = countryTerm.trim().toLowerCase();
    const list = countries.data?.countries ?? [];
    return t ? list.filter((c) => c.name.toLowerCase().includes(t) || (c.code ?? "").toLowerCase() === t) : list;
  }, [countries.data?.countries, countryTerm]);
  const pickTop = (id: number) => {
    if (focusLeague === id) { setFocusLeague(null); return; }
    if (region !== "europe") setRegion("europe");
    setCountry(""); setFocusLeague(id); setSelectedLeague(id);
  };
  const isLiveView = view === "live";
  const dateLabelText = dateLabel(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const changeRegion = (next: "europe" | "africa" | "world") => {
    if (next === region) return;
    setRegion(next);
    setCountry("");
    setCountryTerm("");
    setFocusLeague(null);
    setSelectedLeague(null);
  };

  return (
    <section className="fb-dashboard" aria-labelledby="fb-dashboard-title" data-testid="football-scores-dashboard">
      <header className="fb-dash-hero">
        <div className="fb-dash-heading">
          <div>
            <h1 id="fb-dashboard-title">Football</h1>
          </div>
          <div className="fb-region-switch" role="group" aria-label="Choose football region">
            <button type="button" onClick={() => changeRegion("europe")} aria-pressed={region === "europe"}>Europe</button>
            <button type="button" onClick={() => changeRegion("africa")} aria-pressed={region === "africa"}>Africa</button>
            <button type="button" onClick={() => changeRegion("world")} aria-pressed={region === "world"}>All countries</button>
          </div>
        </div>
        <div className="fb-dash-controls">
          <label className="fb-country-control fb-country-search">
            <Search size={15} aria-hidden />
            <span className="football-sr">Search countries</span>
            <input type="search" value={countryTerm} onChange={(e) => setCountryTerm(e.target.value)} placeholder="Search countries" aria-label="Search countries" data-testid="input-country-search" />
          </label>
          <label className="fb-country-control">
            <MapPin size={15} aria-hidden />
            <span className="football-sr">Country competitions</span>
            <select value={country} onChange={(event) => { setCountry(event.target.value); setSelectedLeague(null); setFocusLeague(null); }} aria-label="Country competitions">
              <option value="">{region === "world" ? "All countries" : `All ${region === "europe" ? "Europe" : "Africa"}`}</option>
              {country && !countryList.some((c) => c.name === country) && <option value={country}>{country}</option>}
              {countryList.map((item) => (
                <option key={`${item.code ?? item.name}-${item.name}`} value={item.name}>{item.name}</option>
              ))}
            </select>
          </label>
          {countryTerm && !countries.isLoading && countries.data && <span className="fb-country-state" role="status">{countryList.length ? `${countryList.length} ${countryList.length === 1 ? "country" : "countries"} match` : "No country matches that search"}</span>}
          {countries.isLoading && <span className="fb-country-state" role="status">Loading countries</span>}
          {countries.isError && !countries.data && <button className="fb-country-retry" type="button" onClick={() => countries.refetch()}>Retry country list</button>}
          {view !== "live" && <div className="fb-date-control">
            <button type="button" aria-label="Previous day" onClick={() => setDate(shiftDay(date, -1))}><ChevronLeft size={17} /></button>
            <label>
              <span className="football-sr">Scores date</span>
              <input aria-label="Scores date" type="date" value={date} onChange={(event) => event.target.value && setDate(event.target.value)} />
            </label>
            <button type="button" aria-label="Next day" onClick={() => setDate(shiftDay(date, 1))}><ChevronRight size={17} /></button>
          </div>}
        </div>
      </header>

      <div className="fb-top-leagues" role="group" aria-label="Top leagues for scores and standings">
        {TOP_LEAGUES.map((l) => (
          <button key={l.id} type="button" aria-pressed={focusLeague === l.id} onClick={() => pickTop(l.id)} data-testid={`button-top-league-${l.id}`}>
            <strong>{l.name}</strong><span>{l.country}</span>
          </button>
        ))}
      </div>

      <div className="fb-dash-nav">
        <div className="fb-view-tabs" role="tablist" aria-label="Scoreboard view">
          {([
            ["live", "Live"],
            ["results", "Results"],
            ["fixtures", "Fixtures"],
            ["all", "All matches"],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => { setView(id); if (id === "live") setDate(todayUtc()); }}>
              {id === "live" && <span className="fb-live-dot" aria-hidden />}
              {label}
            </button>
          ))}
        </div>
        <label className="fb-match-search">
          <Search size={14} aria-hidden />
          <span className="football-sr">Search teams or competitions</span>
          <input type="search" value={matchTerm} onChange={(e) => setMatchTerm(e.target.value)} placeholder="Search team or league" data-testid="input-score-search" />
        </label>
        <span className="fb-match-count" aria-live="polite">{fixtures.length} {fixtures.length === 1 ? "match" : "matches"}</span>
      </div>

      {dashboard.data?.notice && <details className="fb-provider-details"><summary>Details</summary><p className="fb-provider-notice">{dashboard.data.notice}</p></details>}
      {dashboard.data?.partial && <p className="fb-provider-notice fb-partial-notice"><Info size={14} aria-hidden />Some provider pages could not be retrieved. The matches shown may be incomplete.</p>}

      {dashboard.isError && !dashboard.data ? (
        <div className="fb-state" role="alert">
          <h2>Scores are temporarily unavailable</h2>
          <button type="button" onClick={() => dashboard.refetch()}><RefreshCw size={15} /> Retry scoreboard</button>
        </div>
      ) : dashboard.isLoading && !dashboard.data ? (
        <div className="fb-fixture-list" aria-label="Loading provider scores" aria-busy="true">
          {Array.from({ length: 4 }).map((_, index) => <div className="fb-fixture-skeleton" key={index}><span /><span /><span /></div>)}
        </div>
      ) : fixtures.length === 0 && (matchTerm.trim() || focusLeague !== null) && (dashboard.data?.matches.length ?? 0) > 0 ? (
        <div className="fb-state">
          <Search size={25} aria-hidden />
          <h2>No matches for this filter</h2>
          <p>{focusLeague !== null ? `The provider listed no ${TOP_LEAGUES.find((l) => l.id === focusLeague)?.name} matches for this view.` : "No listed team or league matches your search."}</p>
          <button type="button" onClick={() => { setMatchTerm(""); setFocusLeague(null); }}>Clear filters</button>
        </div>
      ) : fixtures.length === 0 ? (
        <div className="fb-state">
          <CalendarDays size={25} aria-hidden />
          <h2>{isLiveView ? "No live matches right now" : "No matches returned"}</h2>
        </div>
      ) : (
        <div className="fb-fixture-list" aria-live="polite">
          {fixtures.map((fixture) => <FixtureRow key={fixture.id} fixture={fixture} liveQuery={isLiveView} />)}
        </div>
      )}

      <div className="fb-lower-grid">
        <section className="fb-table-panel" aria-labelledby="fb-table-title">
          <div className="fb-panel-heading">
            <div><span className="fb-eyebrow">League table</span><h2 id="fb-table-title">Standings</h2></div>
            <label className="fb-league-select">
              <span className="football-sr">Select league standings</span>
              <select aria-label="Select league standings" value={activeLeague?.id ?? ""} onChange={(event) => { const id = Number(event.target.value) || null; setSelectedLeague(id); if (focusLeague !== null) setFocusLeague(id !== null && topRank(id) < TOP_LEAGUES.length ? id : null); }} disabled={!leagues.length}>
                {!leagues.length && <option value="">No listed league</option>}
                {leagues.map((league) => <option value={league.id} key={league.id}>{league.name}</option>)}
              </select>
            </label>
          </div>
          {!activeLeague ? (
            <div className="fb-mini-empty"><TableProperties size={20} /><p>Standings appear when a provider-listed competition is available for this selection.</p></div>
          ) : standings.isError && !standings.data ? (
            <div className="fb-mini-empty" role="alert"><p>Standings could not load for {activeLeague.name}.</p><button type="button" onClick={() => standings.refetch()}>Try again</button></div>
          ) : standings.isLoading && !standings.data ? (
            <div className="fb-table-skeleton" aria-busy="true"><span /><span /><span /><span /></div>
          ) : (
            <div className="fb-table-scroll">
              {(standings.data?.groups ?? []).length === 0 ? <div className="fb-mini-empty"><p>No standings were returned for {activeLeague.name}.</p></div> :
                (standings.data?.groups ?? []).map((group) => (
                  <div className="fb-standings-group" key={group.name}>
                    {group.name && <h3>{group.name}</h3>}
                    <table>
                      <thead><tr><th scope="col">#</th><th scope="col">Club</th><th scope="col" title="Played">P</th><th scope="col" className="fb-col-x" title="Won">W</th><th scope="col" className="fb-col-x" title="Drawn">D</th><th scope="col" className="fb-col-x" title="Lost">L</th><th scope="col" title="Goal difference">GD</th><th scope="col" title="Points">Pts</th></tr></thead>
                      <tbody>{group.rows.map((row) => (
                        <tr key={`${group.name}-${row.rank}-${row.team}`}>
                          <td className="fb-rank">{row.rank}</td>
                          <th scope="row"><span className="fb-table-team">{row.logo && <img src={row.logo} alt="" loading="lazy" referrerPolicy="no-referrer" />}<span>{row.team}</span></span></th>
                          <td>{row.played}</td><td className="fb-col-x">{row.wins}</td><td className="fb-col-x">{row.draws}</td><td className="fb-col-x">{row.losses}</td><td>{row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}</td><td className="fb-points">{row.points}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ))}
            </div>
          )}
          <p className="fb-attribution">Standings by API-Football{standings.data ? ` · ${standings.data.season} season` : ""}</p>
        </section>

        <section className="fb-news-panel" aria-labelledby="fb-news-title">
          <span className="fb-eyebrow">Around the game</span>
          <h2 id="fb-news-title">Football news</h2>
          <div className="fb-news-empty"><span className="fb-news-mark"><Info size={18} /></span><p>No news source is configured yet.</p><small>Headlines will appear here only when an attributable source is connected.</small></div>
        </section>
      </div>
      <footer className="fb-dashboard-foot">
        <span>Scores and match status provided by <strong>API-Football</strong></span>
        <span>{dashboard.data ? `Checked ${utcStamp(dashboard.data.fetchedAt)}${dashboard.isFetching ? " · refreshing" : ""}` : "Provider data only"}</span>
      </footer>
    </section>
  );
}

function FixtureRow({ fixture, liveQuery }: { fixture: FootballDashboardFixture; liveQuery: boolean }) {
  const kickoff = new Date(fixture.date);
  const validDate = !Number.isNaN(kickoff.getTime());
  const time = validDate ? kickoff.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) : "Time n/a";
  const showScore = fixture.goalsHome !== null && fixture.goalsAway !== null;
  return (
    <article className="fb-fixture-row" data-testid={`fixture-${fixture.id}`}>
      <div className="fb-fixture-league">
        {fixture.league.logo && <img src={fixture.league.logo} alt="" loading="lazy" referrerPolicy="no-referrer" />}
        <span>{fixture.league.name}</span><i>{fixture.league.country}</i>
      </div>
      <div className="fb-fixture-match">
        <div className={`fb-club${fixture.home.winner ? " is-winner" : ""}`}>
          <span>{fixture.home.name}</span>{fixture.home.logo && <img src={fixture.home.logo} alt="" loading="lazy" referrerPolicy="no-referrer" />}
        </div>
        <div className="fb-score-block">
          {showScore ? <strong>{fixture.goalsHome}<span>:</span>{fixture.goalsAway}</strong> : <strong className="fb-kickoff">{time}</strong>}
          <span className={`fb-status${liveQuery ? " is-live" : ""}`}>{fixture.status.short}{fixture.status.elapsed !== null ? ` · ${fixture.status.elapsed}′` : ""}</span>
        </div>
        <div className={`fb-club fb-away${fixture.away.winner ? " is-winner" : ""}`}>
          {fixture.away.logo && <img src={fixture.away.logo} alt="" loading="lazy" referrerPolicy="no-referrer" />}<span>{fixture.away.name}</span>
        </div>
      </div>
      <div className="fb-fixture-meta">
        <span>{fixture.status.long}</span>
        {fixture.venue && <span className="fb-venue"><MapPin size={11} aria-hidden />{fixture.venue}</span>}
      </div>
    </article>
  );
}

function EntityPicker({ kind, entries, value, nameFor, onPick, catalogLoading }: { kind: "competition" | "team"; entries: FootballCatalogEntry[]; value?: string; nameFor: (id?: string) => string; onPick: (s: string) => void; catalogLoading: boolean }) {
  const [term, setTerm] = useState("");
  const options = useMemo(() => {
    const list = entries.filter((e) => e.entityType === kind);
    const def = DEFAULT_SLUG[kind]!;
    if (!list.some((e) => e.id === def)) list.unshift({ id: def, entityType: kind, name: FALLBACK_NAMES[def], changedAt: "" });
    if (value && !list.some((e) => e.id === value)) list.unshift({ id: value, entityType: kind, name: nameFor(value), changedAt: "" });
    return list.sort((a, b) => kind === "competition"
      ? leagueRank(`${a.id} ${a.name}`) - leagueRank(`${b.id} ${b.name}`) || a.name.localeCompare(b.name)
      : a.name.localeCompare(b.name));
  }, [entries, kind, value, nameFor]);
  const t = term.trim().toLowerCase();
  const filtered = t ? options.filter((o) => o.name.toLowerCase().includes(t) || o.id.includes(t)) : options;
  const label = kind === "team" ? "Team" : "Competition";
  return (
    <section className="football-picker" aria-label={`Choose ${label.toLowerCase()}`}>
      <label className="football-search">
        <Search size={15} aria-hidden />
        <span className="football-sr">Search {label.toLowerCase()}s</span>
        <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder={`Search ${label.toLowerCase()}s`} data-testid={`input-search-${kind}`} />
      </label>
      <label className="football-select">
        <span className="football-sr">{label}</span>
        <select value={value ?? ""} onChange={(e) => e.target.value && onPick(e.target.value)} data-testid={`select-${kind}`}>
          {value && !filtered.some((o) => o.id === value) && <option value={value}>{nameFor(value)}</option>}
          {filtered.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <span className="football-picker-meta">{catalogLoading ? "Loading list" : `${filtered.length} of ${options.length}`}</span>
    </section>
  );
}

function UpdatedPanel({ entries, loading, error, onRetry, onPick, notice, fetchedAt }: { entries: FootballCatalogEntry[]; loading: boolean; error: boolean; onRetry: () => void; onPick: (e: FootballCatalogEntry) => void; notice?: string; fetchedAt?: string }) {
  const [type, setType] = useState<"all" | "competition" | "team">("all");
  const [limit, setLimit] = useState(12);
  const sorted = useMemo(() => [...entries].filter((e) => type === "all" || e.entityType === type)
    .sort((a, b) => (b.changedAt || "").localeCompare(a.changedAt || "")), [entries, type]);
  return (
    <section className="football-updated" aria-label="Recently updated feeds" data-testid="panel-football-updated">
      <div className="football-updated-head">
        <h2>Recently updated</h2>
        <div className="football-seg" role="group" aria-label="Filter type">
          {(["all", "competition", "team"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={type === t} onClick={() => { setType(t); setLimit(12); }} data-testid={`button-updated-${t}`}>{t === "all" ? "All" : t === "team" ? "Teams" : "Competitions"}</button>
          ))}
        </div>
      </div>
      {error ? (
        <p className="football-updated-msg">The list could not load. <button type="button" className="football-link" onClick={onRetry} data-testid="button-catalog-retry">Try again</button></p>
      ) : loading ? (
        <p className="football-updated-msg">Loading recently updated feeds</p>
      ) : sorted.length === 0 ? (
        <p className="football-updated-msg">No recently updated feeds right now.</p>
      ) : (
        <>
          <ul className="football-updated-list">
            {sorted.slice(0, limit).map((e) => (
              <li key={`${e.entityType}-${e.id}`}>
                <button type="button" onClick={() => onPick(e)} data-testid={`button-updated-entry-${e.entityType}-${e.id}`}>
                  {e.entityType === "team" ? <Shield size={14} aria-hidden /> : <Trophy size={14} aria-hidden />}
                  <span>{e.name}</span>
                  <time>{e.changedAt ? utcStamp(e.changedAt) : "Popular"}</time>
                </button>
              </li>
            ))}
          </ul>
          {sorted.length > limit && <button type="button" className="football-link" onClick={() => setLimit((l) => l + 12)} data-testid="button-updated-more">Show more ({sorted.length - limit} left)</button>}
        </>
      )}
      {(notice || fetchedAt) && <p className="football-updated-foot">{notice}{fetchedAt ? ` List checked ${utcStamp(fetchedAt)}.` : ""}</p>}
    </section>
  );
}

function MatchCard({ match, canPlay, openVideo, onOpen, onClose }: { match: FootballMatch; canPlay: boolean; openVideo: string | null; onOpen: (id: string) => void; onClose: () => void }) {
  const video = match.videos.find((v) => v.id === openVideo);
  const safe = canPlay && video && video.embedUrl.startsWith("https://www.scorebat.com/embed/v/") ? video : undefined;
  return (
    <article className={`football-card${safe ? " is-open" : ""}`} data-testid={`card-match-${match.id}`}>
      {safe ? (
        <div className="football-player">
          <iframe src={safe.embedUrl} title={`${match.title} — ${safe.title}`}
            sandbox="allow-scripts allow-same-origin allow-presentation"
            allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
          <button type="button" className="football-close" onClick={onClose} aria-label="Close player" data-testid={`button-close-${match.id}`}><X size={18} /></button>
        </div>
      ) : (
        <div className="football-thumb">
          {match.thumbnail && <img src={match.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" />}
          <div className="football-badges">
            {match.streamAvailable && <span className="football-badge" data-testid={`badge-stream-${match.id}`}><Radio size={11} aria-hidden /> Stream / replay</span>}
            {match.replayAvailable && <span className="football-badge football-badge-replay" data-testid={`badge-replay-${match.id}`}>Replay available</span>}
          </div>
          <span className="football-comp">{match.competition}</span>
        </div>
      )}
      <div className="football-card-body">
        <h3><span>{match.homeTeam}</span><i>vs</i><span>{match.awayTeam}</span></h3>
        <p className="football-meta"><Clock size={12} aria-hidden /> {utcTime(match.date)} · {dateLabel(match.date.slice(0, 10), { day: "numeric", month: "short" })}</p>
        <div className="football-videos">
          {match.videos.length === 0 ? <span className="football-meta">No official player supplied</span> : match.videos.map((v) => (
            <button key={v.id} type="button" className="football-btn football-btn-sm" aria-pressed={v.id === openVideo}
              disabled={!canPlay} onClick={() => onOpen(v.id)} data-testid={`button-watch-${match.id}-${v.id}`}>
              <PlayCircle size={16} aria-hidden /> <span>{v.title || (match.streamAvailable ? "Watch stream / replay" : "Watch video")}</span>
            </button>
          ))}
        </div>
      </div>
    </article>
  );
}
