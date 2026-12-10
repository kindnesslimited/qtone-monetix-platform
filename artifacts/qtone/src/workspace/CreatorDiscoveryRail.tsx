import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'wouter';
import { ChevronDown, RotateCw, Search, X } from 'lucide-react';
import {
  useGetQtoneDiscoveryCreators,
  getGetQtoneDiscoveryCreatorsQueryKey,
  getListQtoneDiscoveryCreatorDirectoryQueryKey,
  listQtoneDiscoveryCreatorDirectory,
} from '@workspace/api-client-react';
import type { QtoneDiscoveryCreator } from '@workspace/api-client-react';
import { brandName } from '@/lib/platform-brand';
import { creatorNavigationLabel, OPEN_CREATOR_PICKER_EVENT } from './creator-navigation';
import './CreatorDiscoveryRail.css';

type Props = {
  onOpenCreator: (handle: string) => void;
  isLive?: (creator: { handle: string; displayName: string }) => boolean;
  compact?: boolean;
};

const fmt = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const VISIBLE_CREATOR_COUNT = 5;
const DIRECTORY_PAGE_SIZE = 30;

function Avatar({ creator }: { creator: QtoneDiscoveryCreator }) {
  return <span className="cdr-avatar" aria-hidden="true">
    {creator.avatarUrl
      ? <img src={creator.avatarUrl} alt="" onError={e => { e.currentTarget.style.display = 'none'; }}/>
      : null}
    <span className="cdr-initial">{creator.displayName.slice(0, 1).toUpperCase()}</span>
  </span>;
}

function Row({ creator, live, onOpen, testPrefix }: { creator: QtoneDiscoveryCreator; live: boolean; onOpen: (h: string) => void; testPrefix: string }) {
  return <li className="cdr-row">
    <button type="button" className="cdr-person" onClick={() => onOpen(creator.handle)} data-testid={`${testPrefix}-${creator.id}`}>
      <Avatar creator={creator}/>
      <span className="cdr-copy">
        <strong>{creator.displayName}{live && <span className="cdr-live">LIVE</span>}</strong>
        <small>@{creator.handle} · {creator.primaryCategory}</small>
        <small>{fmt.format(creator.followers)} {brandName} followers</small>
      </span>
    </button>
    {creator.latestContentId && <Link href={`/content/${encodeURIComponent(creator.latestContentId)}`} className="cdr-latest" title={creator.latestContentTitle ?? 'Latest video'} data-testid={`link-latest-${creator.id}`}>
      {creator.latestContentTitle ?? 'Latest video'}
    </Link>}
  </li>;
}

export function CreatorDiscoveryRail({ onOpenCreator, isLive, compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [search, setSearch] = useState('');
  const [directorySearch, setDirectorySearch] = useState('');
  const [rotation, setRotation] = useState(0);
  const panelId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const q = useGetQtoneDiscoveryCreators({ query: { queryKey: getGetQtoneDiscoveryCreatorsQueryKey(), staleTime: 30_000, refetchInterval: 60_000 } });
  useEffect(() => {
    const timer = window.setTimeout(() => setDirectorySearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const directoryQuery = useInfiniteQuery({
    queryKey: [...getListQtoneDiscoveryCreatorDirectoryQueryKey({
      limit: DIRECTORY_PAGE_SIZE,
      ...(directorySearch ? { search: directorySearch } : {}),
    }), 'all-pages'],
    queryFn: ({ pageParam }) => listQtoneDiscoveryCreatorDirectory({
      offset: pageParam,
      limit: DIRECTORY_PAGE_SIZE,
      ...(directorySearch ? { search: directorySearch } : {}),
    }),
    initialPageParam: 0,
    getNextPageParam: page => page.nextOffset ?? undefined,
    enabled: open,
    staleTime: 30_000,
  });
  const data = q.data;
  useEffect(() => {
    if (!compact) return;
    const openPicker = () => { setSearch(''); setOpen(true); };
    window.addEventListener(OPEN_CREATOR_PICKER_EVENT, openPicker);
    return () => window.removeEventListener(OPEN_CREATOR_PICKER_EVENT, openPicker);
  }, [compact]);
  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);
  const live = (c: QtoneDiscoveryCreator) => !!isLive?.(c);
  const top = (data?.top ?? []).slice(0, 10);
  const matchingCreators = useMemo(
    () => directoryQuery.data?.pages.flatMap(page => page.creators) ?? [],
    [directoryQuery.data],
  );
  const chooseCreator = (handle: string) => {
    setOpen(false);
    setSearch('');
    onOpenCreator(handle);
  };
  useEffect(() => {
    setRotation(0);
    if (top.length <= VISIBLE_CREATOR_COUNT) return;
    const timer = window.setInterval(() => {
      setRotation(current => (current + VISIBLE_CREATOR_COUNT) % top.length);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [top.length]);
  const visibleTop = top.length > VISIBLE_CREATOR_COUNT
    ? Array.from({ length: VISIBLE_CREATOR_COUNT }, (_, index) => top[(rotation + index) % top.length])
    : top;

  const body = q.isLoading
    ? <ul className="cdr-list" aria-hidden="true">{Array.from({ length: VISIBLE_CREATOR_COUNT }, (_, i) => <li key={i} className="cdr-row cdr-skel"><span className="cdr-avatar"/><span className="cdr-bar"/></li>)}</ul>
    : q.isError && !data
      ? <div className="cdr-state" role="alert"><p>Rankings unavailable.</p><button type="button" className="cdr-retry" onClick={() => void q.refetch()} data-testid="button-retry-discovery-creators"><RotateCw size={13}/> Retry</button></div>
      : <>
        <section aria-label={creatorNavigationLabel(brandName)}>
          {top.length
            ? <ol className="cdr-list" aria-live="polite">{visibleTop.map((c, i) => {
              return <Row key={c.id} creator={c} live={live(c)} onOpen={onOpenCreator} testPrefix="button-top-creator"/>;
            })}</ol>
            : <p className="cdr-empty">No ranked creators yet.</p>}
        </section>
      </>;

  const info = data && <div className="cdr-info">
    <button type="button" className="cdr-details" aria-expanded={showInfo} onClick={() => setShowInfo(v => !v)} data-testid="button-discovery-details">{showInfo ? 'Less' : 'Details'}</button>
    {showInfo && <p>{brandName} visits, likes and comments over {data.windowDays} days; current followers. These are in-app counts, not source-platform statistics.</p>}
  </div>;

  const picker = open && <div className="cdr-picker-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
        <section id={panelId} className="cdr-picker" role="dialog" aria-modal="true" aria-labelledby={`${panelId}-title`} data-testid="creator-picker">
          <header className="cdr-picker-head">
            <div><span className="cdr-picker-kicker">{creatorNavigationLabel(brandName)}</span><h2 id={`${panelId}-title`}>Choose a creator</h2></div>
            <button type="button" className="cdr-picker-close" aria-label="Close creator selection" onClick={() => setOpen(false)} data-testid="button-close-creator-picker"><X size={19}/></button>
          </header>
          <label className="cdr-picker-search">
            <Search size={17} aria-hidden="true"/>
            <input ref={searchRef} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search creators" aria-label="Search creators" data-testid="input-creator-picker-search"/>
          </label>
          <div className="cdr-picker-results" aria-live="polite" onScroll={event => {
            const node = event.currentTarget;
            if (node.scrollHeight - node.scrollTop - node.clientHeight < 140 && directoryQuery.hasNextPage && !directoryQuery.isFetchingNextPage) {
              void directoryQuery.fetchNextPage();
            }
          }}>
            {directoryQuery.isLoading ? <div className="cdr-picker-skeleton" aria-label="Loading creators">{Array.from({ length: 6 }, (_, index) => <div className="cdr-picker-skeleton-row" key={index}><span/><i/><b/></div>)}</div>
              : directoryQuery.isError && !directoryQuery.data ? <div className="cdr-picker-state" role="alert"><span>Creators could not load.</span><button type="button" onClick={() => void directoryQuery.refetch()} data-testid="button-retry-picker-creators"><RotateCw size={14}/> Retry</button></div>
                : matchingCreators.length ? <>
                  <ul className="cdr-picker-list">{matchingCreators.map(creator => <li key={creator.id}>
                  <button type="button" className="cdr-picker-person" onClick={() => chooseCreator(creator.handle)} data-testid={`button-select-creator-${creator.id}`}>
                    <Avatar creator={creator}/>
                    <span className="cdr-picker-copy"><strong>{creator.displayName}{live(creator) && <span className="cdr-live">LIVE</span>}</strong><small>@{creator.handle} · {creator.primaryCategory}</small></span>
                    <span className="cdr-picker-followers">{fmt.format(creator.followers)} followers</span>
                  </button>
                </li>)}</ul>
                  {directoryQuery.isFetchingNextPage && <p className="cdr-picker-loading" role="status">Loading more creators…</p>}
                  {directoryQuery.hasNextPage && <button type="button" className="cdr-picker-load-more" onClick={() => void directoryQuery.fetchNextPage()} disabled={directoryQuery.isFetchingNextPage}>Load more creators</button>}
                </>
                  : <div className="cdr-picker-empty">{directorySearch ? 'No creators match your search.' : 'No creators available yet.'}</div>}
          </div>
          {info}
        </section>
      </div>;

  if (compact) {
    return <section className={`cdr cdr-compact${open ? ' is-open' : ''}`} aria-label={creatorNavigationLabel(brandName)}>
      <button type="button" className="cdr-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => { setSearch(''); setOpen(true); }} data-testid="button-toggle-creator-discovery">
        <span>{creatorNavigationLabel(brandName)}</span>
        <span className="cdr-faces" aria-hidden="true">{visibleTop.slice(0, 4).map(c => <Avatar key={c.id} creator={c}/>)}</span>
        <ChevronDown size={16} className="cdr-chev"/>
      </button>
      {picker}
    </section>;
  }

  return <>
    <aside className="cdr cdr-rail" aria-label={creatorNavigationLabel(brandName)}>
      <h2 className="cdr-title">{creatorNavigationLabel(brandName)}</h2>
      <div className="cdr-scroll">{body}</div>
      <button type="button" className="cdr-browse-all" onClick={() => { setSearch(''); setOpen(true); }} data-testid="button-browse-all-creators">Browse all creators</button>
      {info}
    </aside>
    {picker}
  </>;
}
