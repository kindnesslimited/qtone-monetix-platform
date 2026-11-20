import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowUpRight, BookOpen, CalendarDays, CircleUserRound, Code2, Compass, Globe2, Info, Mail, MessageCircle, PenSquare, ShieldCheck, Trophy, UserRound, Zap } from 'lucide-react';
import { useGetQtoneDiscovery, useListQtoneLiveStreams, getListQtoneLiveStreamsQueryKey } from '@workspace/api-client-react';
import { useRadioOnAir } from '@/components/BroadcastChannels';
import './workspace.css';

type StripCreator = { id: string; handle: string; displayName: string; avatarUrl?: string | null; primaryCategory?: string; countryCode?: string };
type StripOverride = { creators: StripCreator[]; count: number } | null;

type WorkspaceValue = {
  selectedCreatorHandle: string | null;
  setSelectedCreatorHandle: (handle: string | null) => void;
  category: string;
  setCategory: (category: string) => void;
  setStripOverride: (value: StripOverride) => void;
  /** Discovery registers an inline opener while mounted; otherwise creators open at /creator/:handle. */
  registerCreatorOpener: (fn: ((handle: string) => void) | null) => void;
};

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspace must be used inside WorkspaceShell');
  return value;
}

/** The single scroll host for routed content. */
export function getWorkspaceOutlet(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-workspace-outlet]');
}

/** Scroll the routed center content (never the page or rails). */
export function scrollWorkspaceTop(smooth = false) {
  const outlet = getWorkspaceOutlet();
  if (outlet) outlet.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  else window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
}

function OnAir({ live }: { live: boolean }) {
  return live ? <span className="creator-on-air-badge" role="img" aria-label="Live now" title="Live now">LIVE</span> : null;
}

type WorkspaceNavLink = { href: string; label: string };

export function WorkspaceShell({ platformName, logo, navigationLinks, children }: {
  platformName: string;
  logo: string;
  navigationLinks: WorkspaceNavLink[];
  children: ReactNode;
}) {
  const [path, setLocation] = useLocation();
  const [selectedCreatorHandle, setSelectedCreatorHandle] = useState<string | null>(null);
  const [category, setCategory] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('category') ?? ''; } catch { return ''; }
  });
  const [stripOverride, setStripOverride] = useState<StripOverride>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const openerRef = useRef<((handle: string) => void) | null>(null);
  const outletRef = useRef<HTMLDivElement>(null);
  const registerCreatorOpener = useCallback((fn: ((handle: string) => void) | null) => { openerRef.current = fn; }, []);

  const baseline = useGetQtoneDiscovery({ feed: 'all' });
  const liveQuery = useListQtoneLiveStreams({ query: { queryKey: getListQtoneLiveStreamsQueryKey(), refetchInterval: 30_000, refetchOnWindowFocus: true } });
  const radioOnAir = useRadioOnAir();
  const liveHandles = new Set((liveQuery.data ?? []).filter(stream => stream.status === 'live').map(stream => stream.creatorHandle));
  const isLive = (creator: { handle: string; displayName: string }) => liveHandles.has(creator.handle) || radioOnAir(creator);

  const discover = path === '/' || path === '';
  const creatorRouteHandle = path.startsWith('/creator/') ? decodeURIComponent(path.slice('/creator/'.length).split('/')[0] ?? '') : null;
  const activeHandle = discover ? selectedCreatorHandle : creatorRouteHandle;
  const stripCreators: StripCreator[] = (discover && stripOverride ? stripOverride.creators : baseline.data?.creators) ?? [];
  const stripCount = (discover && stripOverride ? stripOverride.count : baseline.data?.creatorCount) ?? 0;
  const baselineCreators = baseline.data?.creators ?? [];
  const categories = baseline.data?.categories ?? [];

  // Each internal route starts at the top of the center; the page and rails never move.
  useEffect(() => { outletRef.current?.scrollTo({ top: 0 }); }, [path]);

  const openCreator = (handle: string) => {
    if (discover && openerRef.current) openerRef.current(handle);
    else setLocation(`/creator/${encodeURIComponent(handle)}`);
  };
  const chooseCategory = (item: string) => {
    setCategory(category === item ? '' : item);
    if (!discover) setLocation('/');
  };

  const value = useMemo<WorkspaceValue>(() => ({
    selectedCreatorHandle, setSelectedCreatorHandle, category, setCategory, setStripOverride, registerCreatorOpener,
  }), [selectedCreatorHandle, category, registerCreatorOpener]);

  const existingMenuLinks: WorkspaceNavLink[] = [
    { href: '/studio', label: 'Create post' },
    { href: '/messages', label: 'Messages' },
    { href: '/sign-up', label: `Join ${platformName}` },
  ];
  const mergedNavLinks = Array.from(new Map([...navigationLinks, ...existingMenuLinks].map(item => [item.href, item])).values());
  const navIcon = (href: string) => {
    if (href === '/') return Compass;
    if (href === '/browser') return Globe2;
    if (href === '/events') return CalendarDays;
    if (href === '/football') return Trophy;
    if (href === '/brochure') return BookOpen;
    if (href === '/utilities') return Zap;
    if (href === '/studio') return PenSquare;
    if (href === '/communications') return MessageCircle;
    if (href === '/messages') return Mail;
    if (href === '/account' || href === '/sign-up') return UserRound;
    if (href.startsWith('/admin')) return ShieldCheck;
    if (href.includes('api')) return Code2;
    return CircleUserRound;
  };
  const navItems = mergedNavLinks.map(({ href, label }) => ({
    href,
    label,
    icon: navIcon(href),
    active: href === '/' ? discover : (href === '/events' ? path.startsWith('/event') : path.startsWith(href)),
  }));

  return <WorkspaceContext.Provider value={value}>
    <div className={`page-frame social-home-frame workspace-frame${discover ? ' is-discover' : ''}`}>
      <div className="social-layout discover-layout workspace-layout">
        <aside className="social-sidebar" aria-label={`${platformName} navigation`}>
          <div className="social-sidebar-label">YOUR SPACE</div>
          {navItems.map(({ href, label, icon: Icon, active }) => <Link key={href} href={href} className={`social-nav-item${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} data-testid={`link-space-${href === '/' ? 'discover' : href.slice(1)}`}><Icon size={17}/>{label}</Link>)}
          <div className="social-sidebar-label social-sidebar-categories">EXPLORE CATEGORIES</div>
          {categories.slice(0, 8).map(item => <button type="button" className={`social-nav-item social-category-link${discover && category === item ? ' active' : ''}`} aria-pressed={discover && category === item} key={item} onClick={() => chooseCategory(item)} data-testid={`button-category-${item}`}>{item}</button>)}
          <div className="social-sidebar-note">Only creator profiles and published {platformName} work appear here.</div>
        </aside>
        <section className="social-center workspace-center" aria-label="Creators and content">
          <div className="workspace-strip">
            <div className="social-section-label"><span>CREATORS TO EXPLORE</span><span data-testid="text-creator-count">{stripCount} on {platformName}</span></div>
            <div className="social-story-rail" aria-label="Creator profiles">
              {baseline.isLoading && !stripCreators.length && Array.from({ length: 6 }, (_, i) => <span key={i} className="social-story workspace-story-skeleton" aria-hidden="true"><span className="social-story-avatar"/><span className="social-story-name">&nbsp;</span></span>)}
              {stripCreators.slice(0, 16).map(creator => <button type="button" onClick={() => openCreator(creator.handle)} className={`social-story${activeHandle === creator.handle ? ' is-selected' : ''}`} key={creator.id} data-testid={`card-creator-${creator.id}`} aria-pressed={activeHandle === creator.handle}>
                <span className={`social-story-avatar${isLive(creator) ? ' is-live' : ''}`}>
                  {creator.avatarUrl && <span className="social-story-image"><img src={creator.avatarUrl} alt="" onError={event => { event.currentTarget.parentElement?.setAttribute('hidden', 'true'); }}/></span>}
                  <span className="social-story-avatar-fallback">{creator.displayName.slice(0, 1).toUpperCase()}</span>
                  {isLive(creator) && <span className="social-story-live-tag" title="Live now">LIVE</span>}
                </span>
                <span className="social-story-name">{creator.displayName}</span>
              </button>)}
              {!baseline.isLoading && !stripCreators.length && <span className="social-story-empty">Creator profiles will show here.</span>}
            </div>
          </div>
          <div className="workspace-stage">
            <div className="workspace-outlet" ref={outletRef} data-workspace-outlet tabIndex={-1} data-testid="workspace-outlet">{children}</div>
            <div className="workspace-channel-host" id="workspace-channel-host"/>
          </div>
        </section>
        <aside className="social-right-rail">
          <section className={`social-join-card${inviteOpen ? ' is-expanded' : ''}`}><div className="social-join-mark"><img src={logo} alt={platformName}/></div><div className="eyebrow">YOUR WORK, YOUR AUDIENCE</div><h2>Bring your channel to {platformName}.</h2><button type="button" className="social-join-toggle" aria-expanded={inviteOpen} aria-controls="social-join-details" onClick={() => setInviteOpen(v => !v)} data-testid="button-toggle-invitation"><Info size={15} aria-hidden="true"/><span>{inviteOpen ? 'Less' : 'Details'}</span></button><p id="social-join-details">Create a creator profile, connect a channel you manage and import its public posts to your {platformName} page.</p><Link href="/studio" className="button button-gold" data-testid="link-invite-get-started">Get started <ArrowUpRight size={15}/></Link><span className="social-secure-note"><ShieldCheck size={14}/> Read-only channel access</span></section>
          <section className="social-right-creators"><div className="social-sidebar-label">CREATORS ON {platformName}</div>
            {baselineCreators.slice(0, 6).map(creator => <button type="button" onClick={() => openCreator(creator.handle)} className="social-right-person" key={creator.id} data-testid={`button-right-creator-${creator.id}`}>
              <span className={`social-right-avatar creator-avatar-wrap${isLive(creator) ? ' is-on-air' : ''}`}>{creator.avatarUrl ? <img src={creator.avatarUrl} alt=""/> : creator.displayName.slice(0, 1).toUpperCase()}<OnAir live={isLive(creator)}/></span>
              <span><strong>{creator.displayName}</strong><small>{creator.primaryCategory} · {creator.countryCode}</small></span><ArrowUpRight size={15}/>
            </button>)}
            {!baseline.isLoading && !baselineCreators.length && <p className="social-muted">Creator recommendations will appear here as profiles join.</p>}
          </section>
          <section className="social-about-card"><div className="eyebrow">ABOUT {platformName}</div><p>A creator platform for sharing original work and building a wider audience.</p><Link href="/studio">Creator guide <ArrowUpRight size={14}/></Link></section>
        </aside>
      </div>
    </div>
  </WorkspaceContext.Provider>;
}
