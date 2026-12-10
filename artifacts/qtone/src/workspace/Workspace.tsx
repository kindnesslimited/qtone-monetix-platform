import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { BookOpen, CalendarDays, Camera, CircleUserRound, Code2, Compass, FileVideo2, Globe2, Mail, MessageCircle, PenSquare, Plus, Radio, ShieldCheck, Trophy, Upload, UserRound, Video, Zap } from 'lucide-react';
import { useGetQtoneDiscovery, useListQtoneLiveStreams, getListQtoneLiveStreamsQueryKey } from '@workspace/api-client-react';
import { useRadioOnAir } from '@/components/BroadcastChannels';
import { CreatorDiscoveryRail } from './CreatorDiscoveryRail';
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

type WorkspaceNavLink = { href: string; label: string };

export function WorkspaceShell({ platformName, navigationLinks, children, feed }: {
  platformName: string;
  logo: string;
  navigationLinks: WorkspaceNavLink[];
  children: ReactNode;
  feed: ReactNode;
}) {
  const [path, setLocation] = useLocation();
  const discover = path === '/' || path === '';
  const creatorRoute = /^\/creator\/[^/]+\/?$/.test(path);
  const focusedRoute = !discover;
  const [selectedCreatorHandle, setSelectedCreatorHandle] = useState<string | null>(null);
  const [category, setCategory] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('category') ?? ''; } catch { return ''; }
  });
  const [, setStripOverride] = useState<StripOverride>(null);
  const openerRef = useRef<((handle: string) => void) | null>(null);
  const outletRef = useRef<HTMLDivElement>(null);
  const registerCreatorOpener = useCallback((fn: ((handle: string) => void) | null) => { openerRef.current = fn; }, []);

  const baseline = useGetQtoneDiscovery({ feed: 'all' });
  const liveQuery = useListQtoneLiveStreams({ query: { queryKey: getListQtoneLiveStreamsQueryKey(), refetchInterval: 30_000, refetchOnWindowFocus: true } });
  const radioOnAir = useRadioOnAir();
  const liveHandles = new Set((liveQuery.data ?? []).filter(stream => stream.status === 'live').map(stream => stream.creatorHandle));
  const isLive = (creator: { handle: string; displayName: string }) => liveHandles.has(creator.handle) || radioOnAir(creator);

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
  const sidebarNavItems = [
    ...navItems.filter(item => item.href === '/utilities'),
    ...navItems.filter(item => item.href !== '/' && item.href !== '/studio' && item.href !== '/utilities'),
  ];
  const createActions = [
    { path: '/studio/post', label: 'New post', icon: PenSquare },
    { path: '/studio/upload', label: 'Upload media', icon: Upload },
    { path: '/studio/photo', label: 'Take photo', icon: Camera },
    { path: '/studio/video', label: 'Record video', icon: Video },
    { path: '/studio/live', label: 'Go live', icon: Radio },
  ];

  return <WorkspaceContext.Provider value={value}>
    <div className={`page-frame social-home-frame workspace-frame is-discover${discover ? '' : ' has-route-panel'}${creatorRoute ? ' is-creator-route' : ''}${focusedRoute ? ' is-focused-route' : ''}`}>
      <div className="social-layout discover-layout workspace-layout">
        <aside className="social-sidebar" aria-label={`${platformName} navigation`}>
          <div className="social-sidebar-label">YOUR SPACE</div>
          <details className="workspace-quick-create workspace-quick-create--sidebar" data-testid="workspace-quick-create-sidebar">
            <summary aria-label="Create post or upload" title="Create post or upload"><Plus size={16}/><span>Create post or upload</span></summary>
            <div className="workspace-quick-create__menu" aria-label="Create options">
              {createActions.map(({ path: actionPath, label, icon: Icon }) => <Link key={actionPath} href={actionPath} className="workspace-quick-create__item" onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')} data-testid={`link-quick-create-sidebar-${actionPath.slice('/studio/'.length)}`}><Icon size={16}/><span>{label}</span></Link>)}
            </div>
          </details>
          {sidebarNavItems.map(({ href, label, icon: Icon, active }) => <Link key={href} href={href} className={`social-nav-item${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} data-testid={`link-space-${href.slice(1)}`}><Icon size={17}/>{label}</Link>)}
          <div className="social-sidebar-label social-sidebar-categories">EXPLORE CATEGORIES</div>
          {categories.slice(0, 8).map(item => <button type="button" className={`social-nav-item social-category-link${discover && category === item ? ' active' : ''}`} aria-pressed={discover && category === item} key={item} onClick={() => chooseCategory(item)} data-testid={`button-category-${item}`}>{item}</button>)}
          <div className="social-sidebar-note">Only creator profiles and published {platformName} work appear here.</div>
        </aside>
        <section className="social-center workspace-center" aria-label="Creators and content">
          <div className="workspace-discovery-controls">
            <details className="workspace-quick-create" data-testid="workspace-quick-create">
              <summary aria-label="Create post or upload" title="Create post or upload"><Plus size={16}/><span>Create post or upload</span></summary>
              <div className="workspace-quick-create__menu" aria-label="Create options">
                {createActions.map(({ path: actionPath, label, icon: Icon }) => <Link
                  key={actionPath}
                  href={actionPath}
                  className="workspace-quick-create__item"
                  onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}
                  data-testid={`link-quick-create-${actionPath.slice('/studio/'.length)}`}
                ><Icon size={16}/><span>{label}</span></Link>)}
              </div>
            </details>
            <CreatorDiscoveryRail compact onOpenCreator={openCreator} isLive={isLive}/>
          </div>
          <div className="workspace-stage">
            <div className="workspace-outlet workspace-feed-slot" hidden={!discover} inert={!discover} aria-hidden={!discover} ref={discover ? outletRef : undefined} data-workspace-outlet={discover ? '' : undefined} tabIndex={-1} data-testid="workspace-video-feed">{feed}</div>
            {!discover && <section className="workspace-route-panel" aria-label="Opened menu" data-testid="workspace-route-panel">
              <div className="workspace-outlet" ref={outletRef} data-workspace-outlet tabIndex={-1} data-testid="workspace-outlet">
                {children}
                <footer className="workspace-return-feed"><button type="button" className="button button-outline small-button" onClick={() => { setSelectedCreatorHandle(null); setLocation('/'); }} data-testid="button-show-videos">View more videos</button></footer>
              </div>
            </section>}
            <div className="workspace-channel-host" id="workspace-channel-host"/>
          </div>
        </section>
        <div className="workspace-discovery-rail"><CreatorDiscoveryRail onOpenCreator={openCreator} isLive={isLive}/></div>
      </div>
    </div>
  </WorkspaceContext.Provider>;
}
