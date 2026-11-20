import { ArrowUpRight, Tv } from 'lucide-react';
import { assetUrl } from '@/components/brand';
import { PublicLayout, usePublicCopy } from '@/components/public-site';

export default function PublicTvPage() {
  const introTitle = usePublicCopy(/tv.*(title|headline)|television.*(title|headline)/i, 'Watch the story as it happens.');
  const introDescription = usePublicCopy(/tv\.summary/i, 'Go straight to a live TV broadcast from one of the stations below. Each link opens the broadcaster’s own live page.');
  const tvNote = usePublicCopy(/tv\.note/i, 'TV playback is provided on each station’s own website. Monetix links you directly to the supplied live destination.');
  const bbLiveUrl = usePublicCopy(/tv\.bbUrl/i, 'https://bbkigali.com/live');
  const efmLiveUrl = usePublicCopy(/tv\.efmUrl/i, 'https://efmtz.info/live');
  const tvStations = [
    { name: 'B&B KIGALI TV', region: 'Kigali, Rwanda', href: bbLiveUrl, image: '/bb-kigali-logo.jpeg', description: 'Watch the B&B Kigali TV live broadcast.' },
    { name: 'EFM TV', region: 'Tanzania', href: efmLiveUrl, image: '/efm-logo.jpg', description: 'Watch EFM TV live.' },
  ];
  return <PublicLayout><main className="tv-page">
    <section className="tv-intro"><span className="public-eyebrow"><i /> TELEVISION, LIVE</span><h1>{introTitle}</h1><p>{introDescription}</p></section>
    <section className="tv-station-grid" aria-label="Live TV stations">{tvStations.map((station, index) => <a className="tv-station-card" href={station.href} target="_blank" rel="noopener noreferrer" key={station.name} data-testid={`link-tv-${index + 1}`}>
      <div className="tv-station-image"><img src={assetUrl(station.image)} alt={`${station.name} logo`} /><span><i /> LIVE PAGE</span></div>
      <div className="tv-station-details"><span className="public-eyebrow">{station.region} / TV</span><h2>{station.name}</h2><p>{station.description}</p><span className="tv-watch">Open live broadcast <ArrowUpRight size={17} /></span></div>
    </a>)}</section>
     <aside className="tv-note"><Tv size={18} /><p>{tvNote}</p></aside>
  </main></PublicLayout>;
}
