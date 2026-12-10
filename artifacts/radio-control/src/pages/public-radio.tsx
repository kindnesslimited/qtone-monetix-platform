import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { ArrowRight, CircleAlert, MapPin, Radio, RefreshCw, Search, Signal, SlidersHorizontal } from 'lucide-react';
import { getListPublicRadioStationsQueryKey, useListPublicRadioStations } from '@workspace/api-client-react';
import { assetUrl } from '@/components/brand';
import { PublicLayout, usePublicCopy } from '@/components/public-site';

export default function PublicRadioPage() {
  const directoryHeading = usePublicCopy(/radio.*(title|headline)|directory.*(title|heading)/i, 'Find the voices you came for.');
  const directoryIntro = usePublicCopy(/radio\.summary/i, 'Explore stations published on Monetix. Choose a station to open its listener page and see its current access details.');
  const searchPlaceholder = usePublicCopy(/radio\.searchPlaceholder/i, 'Search by station, location, frequency or station link');
  const searchHelp = usePublicCopy(/radio\.searchHint/i, 'Search across station names, listed frequencies, descriptions and station links.');
  const emptyTitle = usePublicCopy(/radio\.emptyTitle/i, 'No radio stations are published yet');
  const emptyCopy = usePublicCopy(/radio\.emptyCopy/i, 'There are no stations to browse at the moment. Check back later.');
  const accessNote = usePublicCopy(/radio\.accessNote/i, 'Access requirements and payment options can vary by station. The station’s listener page has the current details. Live availability depends on the broadcaster’s stream.');
  const stations = useListPublicRadioStations({ query: { queryKey: getListPublicRadioStationsQueryKey() } });
  const [search, setSearch] = useState('');
  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return stations.data ?? [];
    return (stations.data ?? []).filter(station =>
      `${station.stationName} ${station.frequency} ${station.slug} ${station.description}`.toLocaleLowerCase().includes(term),
    );
  }, [stations.data, search]);

  return <PublicLayout><main className="directory-page">
    <section className="directory-hero">
      <div><span className="public-eyebrow"><i /> THE MONETIX RADIO DIRECTORY</span><h1>{directoryHeading}</h1><p>{directoryIntro}</p></div>
      <div className="directory-art" aria-hidden="true"><div className="directory-record"><div><Radio size={38} /></div></div><span>ON YOUR FREQUENCY</span></div>
    </section>
    <section className="directory-content" aria-labelledby="radio-directory-heading">
      <div className="directory-heading"><div><span className="public-eyebrow">AVAILABLE ON MONETIX</span><h2 id="radio-directory-heading">Radio stations</h2></div><span className="directory-count"><Signal size={15} />{stations.isSuccess ? `${visible.length} ${visible.length === 1 ? 'station' : 'stations'}` : 'Station directory'}</span></div>
       <label className="directory-search"><Search size={19} /><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={searchPlaceholder} aria-label="Search radio stations by name, location or frequency" data-testid="input-public-radio-search" /><SlidersHorizontal size={16} /></label>
       <p className="search-hint">{searchHelp}</p>
      {stations.isLoading ? <div className="radio-loading" role="status" aria-label="Loading radio stations">{[1, 2, 3].map(item => <div className="radio-skeleton" key={item}><i /><span><b /><em /><em /></span></div>)}</div>
        : stations.isError ? <div className="radio-state radio-error" role="alert"><CircleAlert size={24} /><h3>We couldn’t load the stations</h3><p>The directory is temporarily unavailable. Check your connection and try again.</p><button type="button" className="monetix-button button-deep" onClick={() => stations.refetch()}><RefreshCw size={15} /> Try again</button></div>
         : !stations.data?.length ? <div className="radio-state"><Radio size={27} /><h3>{emptyTitle}</h3><p>{emptyCopy}</p></div>
        : !visible.length ? <div className="radio-state"><Search size={26} /><h3>No stations match “{search.trim()}”</h3><p>Try a station name, location, frequency or shorter search.</p><button className="directory-clear" type="button" onClick={() => setSearch('')}>Clear search</button></div>
        : <div className="radio-station-list">{visible.map((station, index) => <Link key={station.slug} href={`/listen?station=${encodeURIComponent(station.slug)}`} className="radio-station-card" data-testid={`link-public-station-${station.slug}`}>
          <span className="radio-card-number">{String(index + 1).padStart(2, '0')}</span>
          <span className="radio-card-logo"><img src={assetUrl(station.logoUrl)} alt="" loading="lazy" /></span>
          <span className="radio-card-copy"><span className={`station-live-label ${station.status === 'live' ? 'currently-live' : ''}`}><i />{station.status === 'live' ? 'LIVE NOW' : station.status === 'offline' ? 'OFF AIR' : 'STATUS UNAVAILABLE'}</span><strong>{station.stationName}</strong><span className="station-frequency">{station.frequency || 'Radio station'}{station.slug ? <><b>·</b><MapPin size={12} />{station.slug}</> : null}</span><small>{station.description || 'Open the listener page for station details and access options.'}</small></span>
          <span className="radio-card-access"><span>{station.price.toLocaleString()} {station.currency}</span><small>{station.accessDays}-day access</small><small>{station.currency === 'TZS' ? 'B Mobile Money · Azam Pesa' : [station.besoftAvailable, station.mopayAvailable].filter(Boolean).length > 1 ? 'M or B Mobile Money' : station.besoftAvailable ? 'B Mobile Money' : 'M Mobile Money'}</small>{!station.checkoutEnabled && <small className="radio-checkout-pending">Checkout unavailable</small>}<span className="radio-card-open">Open station <ArrowRight size={15} /></span></span>
        </Link>)}</div>}
       <aside className="directory-footnote"><span>LISTENER ACCESS</span><p>{accessNote}</p></aside>
    </section>
  </main></PublicLayout>;
}
