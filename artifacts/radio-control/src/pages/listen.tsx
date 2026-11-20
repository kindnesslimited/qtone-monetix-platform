import { useState } from 'react';
import { Link } from 'wouter';
import { useUser } from '@clerk/react';
import { getListPublicRadioStationsQueryKey, useListPublicRadioStations, type ListenerAccess } from '@workspace/api-client-react';
import { AudioLines, Check, CircleAlert, Link2, LoaderCircle, Pause, Play, RefreshCw, Users, Volume2, VolumeX, Radio } from 'lucide-react';
import { Brand, assetUrl } from '@/components/brand';
import { ListenerAccessPanel } from '@/components/listener-access-panel';
import { useLivePlayer } from '@/hooks/use-live-player';

export default function ListenPage() {
  const { isSignedIn } = useUser();
  const q = useListPublicRadioStations({ query: { refetchInterval: 15000, queryKey: getListPublicRadioStationsQueryKey() } });
  const [selectedSlug, setSelectedSlug] = useState(() => new URLSearchParams(window.location.search).get('station') || '');
  const [access, setAccess] = useState<ListenerAccess | null>(null);
  const station = q.data?.find(item => item.slug === selectedSlug) ?? q.data?.[0];
  const hasAccess = !!station && access?.authorized === true && access.stationSlug === station.slug;
  const player = useLivePlayer(hasAccess ? station?.streamUrl : undefined);
  const [copied, setCopied] = useState(false);
  const isLive = station?.status === 'live';
  const share = async () => {
    const url = new URL(assetUrl('/listen'), window.location.origin);
    if (station) url.searchParams.set('station', station.slug);
    try {
      if (navigator.share) await navigator.share({ title: station?.stationName ?? 'Monetix', url: url.toString() });
      else { await navigator.clipboard.writeText(url.toString()); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    } catch { /* cancelled or unavailable */ }
  };
  const statusLabel = !station ? '' : isLive ? 'Live now' : station.status === 'offline' ? 'Off air' : 'Status unavailable';
  const playerText = player.state === 'playing'
    ? (isLive ? 'Playing live' : 'Playing')
    : player.state === 'reconnecting'
      ? 'Reconnecting to the live stream'
      : player.state === 'buffering'
        ? 'Connecting'
        : player.state === 'error'
          ? 'Playback problem'
          : isLive ? 'Ready to play' : 'Not broadcasting right now';
  const busy = player.state === 'buffering' || player.state === 'reconnecting';
  const active = player.state === 'playing' || busy;

  return <div className="listen-page">
    <header className="listen-nav">
      <Link href="/" className="brand-link" aria-label="Monetix home"><Brand /></Link>
      <nav className="listen-public-links" aria-label="Public navigation"><Link href="/radio">Radio directory</Link><Link href="/tv">TV</Link></nav>
      {isSignedIn ? <Link href="/dashboard" className="admin-link" data-testid="link-workspace">Workspace</Link> : <Link href="/sign-in" className="admin-link" data-testid="link-admin-sign-in">Administrator sign in</Link>}
    </header>
    <main className="listen-main">
      {q.isLoading ? <section className="listen-card" aria-label="Loading station"><div className="skeleton skeleton-box listen-skel" /><div><div className="skeleton skeleton-title" /><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line short" /></div></section>
      : q.isError ? <section className="listen-card listen-empty"><CircleAlert size={26} /><h1>Could not reach the station list</h1><p>Check your connection and try again.</p><button className="button button-primary" onClick={() => q.refetch()}><RefreshCw size={15} /> Retry</button></section>
      : !station ? <section className="listen-card listen-empty"><Radio size={26} /><h1>No station is published right now</h1><p>Check back soon. Nothing is being broadcast from this page at the moment.</p></section>
      : <>
        {q.data && q.data.length > 1 && <div className="station-picker" role="group" aria-label="Choose a radio station">
          {q.data.map(item => <button key={item.slug} type="button" className={`station-option ${station.slug === item.slug ? 'station-option-active' : ''}`} aria-pressed={station.slug === item.slug} onClick={() => { setSelectedSlug(item.slug); setAccess(null); player.pause(); }} data-testid={`button-station-${item.slug}`}>
            <img src={assetUrl(item.logoUrl)} alt="" width={42} height={42} />
            <span className="station-option-copy"><strong>{item.stationName}</strong><small>{item.frequency}</small></span>
            <span className={`live-pill live-${item.status}`}><i />{item.status === 'live' ? 'Live' : item.status === 'offline' ? 'Off air' : 'Checking'}</span>
          </button>)}
        </div>}
        <section className="listen-card">
        <div className="listen-logo"><img src={assetUrl(station.logoUrl)} alt={`${station.stationName} logo`} width={3000} height={3000} /></div>
        <div className="listen-body">
          <div className="listen-meta"><span className={`live-pill live-${station.status}`} data-testid="status-station"><i />{statusLabel}</span><span className="freq" data-testid="text-frequency">{station.frequency}</span></div>
          <h1 data-testid="text-station-name">{station.stationName}</h1>
          {station.description && <p className="listen-desc">{station.description}</p>}
          <ListenerAccessPanel station={station} access={hasAccess ? access : null} onAccessChange={setAccess} />
          {hasAccess && <div className="player" role="group" aria-label="Audio player">
            <button className={`play-btn ${active ? 'play-active' : ''}`} onClick={player.toggle} disabled={!isLive && !active && player.state !== 'error'} aria-label={active ? 'Pause live stream' : 'Play live stream'} data-testid="button-play">
              {busy ? <LoaderCircle className="spin" size={26} /> : active ? <Pause size={26} /> : <Play size={26} />}
            </button>
            <div className="player-info">
              <strong data-testid="text-player-state" role="status" aria-live="polite">{playerText}</strong>
              <span className="now-playing" data-testid="text-now-playing">{station.nowPlaying ? station.nowPlaying : 'Track information not provided'}</span>
              <div className={`eq ${player.state === 'playing' ? 'eq-on' : ''}`} aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ animationDelay: `${(i * 97) % 700}ms` }} />)}</div>
            </div>
            <div className="volume">
              <button onClick={player.toggleMute} aria-label={player.muted ? 'Unmute' : 'Mute'} data-testid="button-mute">{player.muted || player.volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
              <input type="range" min={0} max={1} step={0.01} value={player.muted ? 0 : player.volume} onChange={e => player.setVolume(Number(e.target.value))} aria-label="Volume" data-testid="input-volume" />
            </div>
          </div>
          }
          {hasAccess && player.state === 'error' && <div className="inline-error" role="alert"><CircleAlert size={15} /> The stream could not be played. It may be off air. <button className="link-btn" onClick={player.play}>Try again</button></div>}
          {hasAccess && !isLive && player.state !== 'error' && <p className="listen-hint">The station is not sending audio at the moment. This page checks again every few seconds.</p>}
          <div className="listen-facts">
            <span><Users size={14} /> {station.listeners} {station.listeners === 1 ? 'listener' : 'listeners'}</span>
            {station.bitrate != null && <span><AudioLines size={14} /> {station.bitrate} kbps</span>}
            <button className="share-btn" onClick={share} data-testid="button-share">{copied ? <Check size={14} /> : <Link2 size={14} />}{copied ? 'Link copied' : 'Share this page'}</button>
          </div>
        </div>
        </section>
      </>}
      <p className="listen-free">Paid access is required. B&B works with an active Monetix pass or a paid station code.</p>
    </main>
    <footer className="listen-foot"><Brand /><span>Streaming by Monetix</span></footer>
  </div>;
}
