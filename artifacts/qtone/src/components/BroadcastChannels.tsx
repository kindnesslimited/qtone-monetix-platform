import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Radio, Tv, X } from 'lucide-react';
import { LiveRadioAudio } from './LiveRadioAudio';
import { getGetPublicSiteContentQueryKey, getListPublicRadioStationsQueryKey, useGetPublicSiteContent, useListPublicRadioStations } from '@workspace/api-client-react';

export function broadcasterSlug(name: string): string | undefined {
  const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (['efm', 'efmtanzania', 'efmtv'].includes(normalized)) return 'efm-tanzania';
  if (['bb', 'bbkigali', 'bbkigalifm', 'bbkigalitv'].includes(normalized)) return 'bb-kigali-fm';
  return undefined;
}

// Never frame a broadcaster website: only official, supported player URLs.
function televisionPlayer(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (['youtube.com', 'www.youtube.com', 'youtu.be'].includes(url.hostname)) {
      const id = url.hostname === 'youtu.be' ? url.pathname.slice(1) : url.searchParams.get('v') ?? url.pathname.match(/^\/(?:live|embed)\/([^/]+)/)?.[1];
      if (id && /^[\w-]{11}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`;
    }
    if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(url.hostname)) {
      const id = url.pathname.match(/^\/(?:video\/)?(\d+)\/?$/)?.[1];
      if (id) return `https://player.vimeo.com/video/${id}${url.search}`;
    }
  } catch { /* Missing or unsupported destinations are shown honestly below. */ }
  return null;
}

export function BroadcastChannels({ canPlay, accessOptions, stationSlug, mode = 'all' }: {
  canPlay: boolean;
  accessOptions: React.ReactNode;
  stationSlug?: string;
  mode?: 'all' | 'directory';
}) {
  const stations = useListPublicRadioStations({ query: { queryKey: getListPublicRadioStationsQueryKey(), refetchInterval: 30_000 } });
  const settings = useGetPublicSiteContent({ query: { queryKey: getGetPublicSiteContentQueryKey(), staleTime: 30_000 } });
  const [selected, setSelected] = useState<string | null>(null);
  const [radioPlayAttempt, setRadioPlayAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!canPlay) setSelected(null); }, [canPlay]);
  const visible = (stations.data ?? []).filter(station => !stationSlug || station.slug === stationSlug);
  return <section className="broadcast-channels" aria-label="Radio and television broadcasters">
    {stations.isLoading && <p>Loading broadcasters…</p>}
    {stations.isError && <p role="alert">Broadcasters could not be loaded. <button className="text-button" onClick={() => stations.refetch()}>Retry</button></p>}
    {stationSlug && !stations.isLoading && !stations.isError && !visible.length && <p>This broadcaster is not available.</p>}
    {visible.map(station => {
      const key = station.slug === 'efm-tanzania' ? 'tv.efmUrl' : 'tv.bbUrl';
      const source = settings.data?.find(item => item.key === key)?.value;
      const player = source ? televisionPlayer(source) : null;
      return <article className="member-radio-card" key={station.slug}>
        <div className="member-radio-identity"><img src={station.logoUrl} alt="" loading="lazy"/><div><h3><Link href={`/broadcaster/${station.slug}`}>{station.stationName}</Link></h3><span>{station.frequency}</span></div></div>
        <p>{station.description}</p>
        <Link className="text-button" href={`/broadcaster/${station.slug}`}>Broadcaster profile</Link>
        {mode === 'directory' ? <Link href={`/live?station=${encodeURIComponent(station.slug)}`} className="button button-gold"><Radio size={16}/>Radio &amp; TV</Link> : <>
          <h4><Radio size={16}/> Radio {station.status === 'live' ? <span className="qtone-live-badge">LIVE</span> : <span>{station.status === 'offline' ? 'Offline' : 'Checking signal'}</span>}</h4>
          {canPlay ? <>
            <button className="button button-gold" onClick={() => { setSelected(`radio:${station.slug}`); setRadioPlayAttempt(value => value + 1); setError(null); }}>Listen here</button>
            {selected === `radio:${station.slug}` && <LiveRadioAudio key={`${station.slug}:${radioPlayAttempt}`} slug={station.slug} name={station.stationName} />}
          </> : accessOptions}
          <h4><Tv size={16}/> Television</h4>
          {settings.isLoading ? <p>Checking TV player…</p> : settings.isError ? <p role="alert">TV settings could not be loaded.</p> : player ? <>
            {canPlay ? <><button className="button button-gold" onClick={() => { setSelected(`tv:${station.slug}`); setError(null); }}>Watch TV here</button>{selected === `tv:${station.slug}` && <iframe className="broadcaster-tv-player" src={player} title={`${station.stationName} television`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>}</> : accessOptions}
          </> : <p>TV player not connected yet. The broadcaster must add a supported YouTube or Vimeo broadcast link. Radio remains available here.</p>}
          {error && selected?.endsWith(`:${station.slug}`) && <p role="alert">{error}</p>}
        </>}
      </article>;
    })}
  </section>;
}

/* ---------- Compact creator broadcast helpers ---------- */

type StationLike = { slug: string; stationName: string; status: string };

const normalizeName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Polls public station status every 30s and on window focus. */
export function usePublicStations() {
  return useListPublicRadioStations({ query: { queryKey: getListPublicRadioStationsQueryKey(), refetchInterval: 30_000, refetchOnWindowFocus: true } });
}

/** Only known aliases or exact normalized slug/name matches; never arbitrary profiles. */
export function matchCreatorStation<T extends StationLike>(stations: T[] | undefined, creator: { handle: string; displayName: string }): T | undefined {
  if (!stations?.length) return undefined;
  const alias = broadcasterSlug(creator.displayName) ?? broadcasterSlug(creator.handle);
  const names = [normalizeName(creator.handle), normalizeName(creator.displayName)].filter(name => name.length >= 2);
  return stations.find(station => station.slug === alias)
    ?? stations.find(station => names.includes(normalizeName(station.slug)) || names.includes(normalizeName(station.stationName)));
}

export function useRadioOnAir() {
  const stations = usePublicStations();
  return (creator: { handle: string; displayName: string }) => matchCreatorStation(stations.data, creator)?.status === 'live';
}

export function useCreatorBroadcast(creator: { handle: string; displayName: string }) {
  const stations = usePublicStations();
  const settings = useGetPublicSiteContent({ query: { queryKey: getGetPublicSiteContentQueryKey(), staleTime: 30_000 } });
  const station = matchCreatorStation(stations.data, creator);
  const key = station ? (station.slug === 'efm-tanzania' ? 'tv.efmUrl' : station.slug === 'bb-kigali-fm' ? 'tv.bbUrl' : null) : null;
  const source = key ? settings.data?.find(item => item.key === key)?.value : undefined;
  return { station, onAir: station?.status === 'live', tvConfigured: !!source?.trim(), tvPlayer: source ? televisionPlayer(source) : null };
}

export function BroadcastIconButton({ kind, label, active, onAir, onClick }: {
  kind: 'radio' | 'tv'; label: string; active: boolean; onAir?: boolean; onClick: () => void;
}) {
  const Icon = kind === 'radio' ? Radio : Tv;
  const name = `${kind === 'radio' ? 'Radio' : 'TV'}: ${label}${onAir ? ' · Live radio' : ''}`;
  return <button type="button" className={`creator-channel-icon${active ? ' active' : ''}${onAir ? ' on-air' : ''}`} onClick={onClick} aria-pressed={active} aria-label={name} title={name} data-testid={`button-creator-${kind}`}>
    <Icon size={17} aria-hidden="true"/>{onAir && <span className="creator-channel-live-dot" aria-hidden="true"/>}
  </button>;
}

export function InlineRadioPlayer({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  return <div className="creator-inline-media creator-inline-radio">
    <LiveRadioAudio key={slug} slug={slug} name={name}/>
    <button type="button" className="creator-channel-icon" onClick={onClose} aria-label="Close player" title="Close player"><X size={16} aria-hidden="true"/></button>
  </div>;
}

export function InlineTvPlayer({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  return <div className="creator-inline-media creator-inline-tv">
    <iframe src={src} title={`${name} television`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
    <button type="button" className="creator-channel-icon" onClick={onClose} aria-label="Close player" title="Close player"><X size={16} aria-hidden="true"/></button>
  </div>;
}

/** Honest inline notice when a TV URL is configured but is not an embeddable player. */
export function InlineTvUnavailable({ name, onClose }: { name: string; onClose: () => void }) {
  return <div className="creator-inline-media creator-inline-tv-unavailable" role="status">
    <p className="creator-inline-error">{name} TV player not connected yet. Radio remains available here.</p>
    <button type="button" className="creator-channel-icon" onClick={onClose} aria-label="Close" title="Close"><X size={16} aria-hidden="true"/></button>
  </div>;
}
