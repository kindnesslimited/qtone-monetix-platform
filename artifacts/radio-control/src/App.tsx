import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, SignIn, SignUp, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import {
  Activity, ArrowDownRight, ArrowRight, AudioLines, Check, CheckCircle2,
  ChevronLeft, ChevronRight, CircleAlert, Clipboard, Copy, CreditCard, ExternalLink, FileText, Headphones,
  LoaderCircle, LogOut, Menu, MessageCircle, Plus, Radio, RefreshCw, Search, Settings2, ShieldCheck,
  SlidersHorizontal, Trash2, UserRound, X, Zap,
} from 'lucide-react';
import {
  getGetRadioAccessQueryKey, getGetRadioDashboardQueryKey, getGetRadioServerConfigQueryKey, getGetRadioStationQueryKey,
  getListRadioStationsQueryKey, useCreateRadioStation, useDeleteRadioStation,
  useGetRadioAccess, useGetRadioDashboard, useGetRadioServerConfig, useGetRadioStation, useListRadioStations,
  useRotateRadioStationPassword, useSaveRadioServerConfig, useUpdateRadioStation,
} from '@workspace/api-client-react';
import { Route, Switch, Link, Redirect, useLocation, Router as WouterRouter } from 'wouter';
import NotFound from '@/pages/not-found';
import ListenPage from '@/pages/listen';
import PublicRadioPage from '@/pages/public-radio';
import PublicTvPage from '@/pages/public-tv';
import WhatIsMonetixPage from '@/pages/what-is-monetix';
import { BroadcastForm } from '@/pages/broadcast';
import {
  AdminPaymentReportPage, AdminSupportPage, OwnerApplicationPage, OwnerApplicationsPage,
  OwnerPaymentReportPage, WebsiteContentPage, VisitorSupportChat,
} from '@/pages/monetix-features';
import { Brand } from '@/components/brand';
import { AdminGate } from '@/components/admin-gate';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';

const queryClient = new QueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

if (!clerkPubKey) throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file');

function stripBase(path: string) {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
}

const appearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    socialButtonsPlacement: 'top' as const,
    socialButtonsVariant: 'blockButton' as const,
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/monetix-logo.svg`,
  },
  variables: {
    colorPrimary: '#35a777',
    colorForeground: '#f2fff8',
    colorMutedForeground: '#c0d9ca',
    colorDanger: '#c64d43',
    colorBackground: '#174b38',
    colorInput: '#103c2d',
    colorInputForeground: '#f2fff8',
    colorNeutral: '#3b6b54',
    fontFamily: 'DM Sans, sans-serif',
    borderRadius: '0.65rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-[#174b38] rounded-2xl w-[440px] max-w-full overflow-hidden shadow-xl',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'text-[#f2fff8] font-semibold tracking-tight',
    headerSubtitle: 'text-[#c0d9ca]',
    socialButtonsBlockButtonText: 'text-[#f2fff8] font-medium',
    formFieldLabel: 'text-[#e3f4e9] font-medium',
    footerActionLink: 'text-[#83e0b4] font-semibold',
    footerActionText: 'text-[#c0d9ca]',
    dividerText: 'text-[#c0d9ca]',
    identityPreviewEditButton: 'text-[#83e0b4]',
    formFieldSuccessText: 'text-[#83e0b4]',
    alertText: 'text-[#f2fff8]',
    logoBox: 'mb-4',
    logoImage: 'h-12 w-auto',
    socialButtonsBlockButton: 'border-[#4b7a60] bg-[#103c2d] hover:bg-[#205b43]',
    formButtonPrimary: 'bg-[#22875e] text-white hover:bg-[#2da36f] shadow-none font-semibold',
    formFieldInput: 'border-[#4b7a60] bg-[#103c2d] text-[#f2fff8]',
    footerAction: 'text-[#c0d9ca]',
    dividerLine: 'bg-[#4b7a60]',
    alert: 'border-[#4b7a60] bg-[#205b43]',
    otpCodeFieldInput: 'border-[#4b7a60] bg-[#103c2d] text-[#f2fff8]',
    formFieldRow: 'mb-4',
    main: 'text-[#f2fff8]',
  },
};



function StatusTag({ children, variant = 'neutral' }: { children: ReactNode; variant?: 'good' | 'warn' | 'neutral' }) {
  return <span className={`status-tag status-${variant}`}><i />{children}</span>;
}

function LoadingPanel({ label = 'Loading station data' }: { label?: string }) {
  return <section className="panel loading-panel" aria-label={label}><div className="skeleton skeleton-title" /><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line short" /><div className="skeleton-row"><div className="skeleton skeleton-box" /><div className="skeleton skeleton-box" /><div className="skeleton skeleton-box" /></div></section>;
}

function QueryError({ retry, title = 'Could not load this view' }: { retry: () => void; title?: string }) {
  return <div className="error-state"><CircleAlert size={20} /><div><strong>{title}</strong><p>Check your connection and try again.</p></div><button className="button button-secondary button-small" onClick={retry}><RefreshCw size={14} /> Retry</button></div>;
}

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setCopied(false); }
  };
  return <button className="icon-copy" type="button" onClick={copy} aria-label={copied ? 'Copied' : label} title={copied ? 'Copied' : label}>{copied ? <Check size={15} /> : <Copy size={15} />}</button>;
}

function SignInPage() {
  return <div className="auth-screen"><div className="auth-brand"><Link href="/" className="brand-link"><Brand /></Link><Link href="/listen" className="admin-link">Just listen</Link></div><p className="auth-note">Administrators: continue with Google or your email. Listeners do not need an account.</p><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /></div>;
}

function SignUpPage() {
  return <div className="auth-screen"><div className="auth-brand"><Link href="/" className="brand-link"><Brand /></Link><Link href="/listen" className="admin-link">Just listen</Link></div><p className="auth-note">Workspace access is limited to approved administrators.</p><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /></div>;
}

function AuthGate({ children }: { children: ReactNode }) {
  return <AdminGate>{children}</AdminGate>;
}

function BroadcastPage() {
  return <AppShell title="Live station" eyebrow="PUBLIC STATION / 04"><BroadcastForm /></AppShell>;
}

export function AppShell({ children, title, eyebrow }: { children: ReactNode; title: string; eyebrow: string }) {
  const [location] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { signOut } = useClerk();
  const { user } = useUser();
  const access = useGetRadioAccess({ query: { enabled: !!user, queryKey: getGetRadioAccessQueryKey() } });
  const nav = [
    { href: '/dashboard', label: 'Overview', icon: Activity },
    { href: '/broadcast', label: 'Live station', icon: AudioLines },
    { href: '/listen', label: 'Listen', icon: Headphones },
    { href: '/stations', label: 'Stations', icon: Radio },
    { href: '/settings', label: 'Server settings', icon: Settings2 },
    { href: '/owner-applications', label: 'Applications', icon: FileText },
    { href: '/payments', label: 'Payment reports', icon: CreditCard },
    { href: '/website-content', label: 'Website copy', icon: Clipboard },
    { href: '/support', label: 'Support inbox', icon: MessageCircle },
  ];
  return <div className="app-shell">
    {mobileOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
      <Link href="/dashboard" className="sidebar-brand" onClick={() => setMobileOpen(false)}><Brand light /></Link>
      <div className="side-label">WORKSPACE</div>
      <nav className="side-nav">{(access.data?.isOwner && !access.data.isAdmin ? nav.filter(item => item.href === '/dashboard') : nav).map(item => {
        const Icon = item.icon;
        const active = location === item.href || (item.href === '/stations' && location.startsWith('/stations/'));
        return <Link key={item.href} href={item.href} className={`side-link ${active ? 'side-link-active' : ''}`} onClick={() => setMobileOpen(false)}><Icon size={17} /><span>{item.label}</span>{item.label === 'Stations' && <ChevronRight size={14} className="side-chevron" />}</Link>;
      })}</nav>
       <div className="sidebar-lower">{!(access.data?.isOwner && !access.data.isAdmin) && <div className="external-note"><span className="external-note-mark"><AudioLines size={16} /></span><strong>Streaming is external</strong><p>We manage station profiles. Your stream server runs separately.</p><Link href="/settings">Review server settings <ArrowRight size={13} /></Link></div>}
        <div className="operator-card"><div className="operator-avatar"><UserRound size={16} /></div><div className="operator-ident"><strong>{user?.fullName || user?.primaryEmailAddress?.emailAddress || 'Station operator'}</strong><span>OPERATOR ACCESS</span></div><button className="logout-button" title="Sign out" aria-label="Sign out" onClick={() => signOut({ redirectUrl: basePath || '/' })}><LogOut size={16} /></button></div>
      </div>
    </aside>
    <div className="main-column"><header className="topbar"><button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={20} /></button><div className="breadcrumb"><span>MONETIX</span><ChevronRight size={13} /><strong>{title}</strong></div><div className="topbar-meta"><span className="topbar-dot" /> PRIVATE WORKSPACE</div></header>
      <main className="page-content"><div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1></div><div className="heading-mark"><span>CONTROL<br />ROOM</span><AudioLines size={20} /></div></div>{children}</main>
      <footer className="app-footer"><span>MONETIX <b>·</b> OPERATOR WORKSPACE</span><span>STATION PROFILES / ACCESS / HANDOFF</span></footer>
    </div>
  </div>;
}

function DashboardPage() {
  const dashboard = useGetRadioDashboard();
  const stations = useListRadioStations();
  const config = useGetRadioServerConfig();
  return <AppShell title="Overview" eyebrow="SYSTEM OVERVIEW / 01">
    {dashboard.isLoading ? <LoadingPanel label="Loading dashboard" /> : dashboard.isError ? <QueryError retry={() => dashboard.refetch()} /> : dashboard.data && <>
      <section className="dashboard-banner"><div className="banner-grid" /><div className="banner-content"><div className="banner-kicker"><span className="live-dot" /> OPERATOR STATUS</div><h2>Your stations,<br />in good order.</h2><p>A concise read on your profiles and server configuration.</p></div><div className="banner-readout"><span>ENABLED PROFILES</span><strong>{String(dashboard.data.enabledCount).padStart(2, '0')}</strong><div className="readout-line" /><small>of {dashboard.data.stationCount} total stations</small></div><div className="banner-stamp">RC<span>01</span></div></section>
      <section className="metric-grid" aria-label="Station summary">
        <Metric label="Total stations" value={dashboard.data.stationCount} index="01" icon={<Radio size={17} />} />
        <Metric label="Enabled profiles" value={dashboard.data.enabledCount} index="02" icon={<Zap size={17} />} accent />
        <Metric label="Missing host details" value={dashboard.data.setupRequiredCount} index="03" icon={<ArrowDownRight size={17} />} warning={dashboard.data.setupRequiredCount > 0} />
      </section>
      <section className="dashboard-columns">
        <div className="panel recent-panel"><div className="panel-heading"><div><span className="section-index">01 / WORKING SET</span><h2>Recent stations</h2></div><Link className="inline-link" href="/stations">All stations <ArrowRight size={14} /></Link></div>
          {stations.isLoading ? <div className="inner-loading"><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line" /></div> : stations.isError ? <QueryError retry={() => stations.refetch()} /> : stations.data?.length ? <div className="station-preview-list">{stations.data.slice(0, 5).map((station, i) => <Link className="station-preview" key={station.id} href={`/stations/${station.id}`}><span className="station-index">{String(i + 1).padStart(2, '0')}</span><span className="station-name-wrap"><strong>{station.stationName}</strong><small>{station.customerName} · Stream {station.streamId}</small></span><StatusTag variant={station.enabled ? 'good' : 'neutral'}>{station.enabled ? 'Enabled' : 'Disabled'}</StatusTag><ChevronRight size={16} /></Link>)}</div> : <EmptyState icon={<Radio size={21} />} title="No station profiles yet" copy="Create the first profile and keep the client handoff in one place." action={<Link href="/stations" className="button button-primary button-small"><Plus size={15} /> Create station</Link>} />}
        </div>
        <div className="panel server-panel"><div className="panel-heading"><div><span className="section-index">02 / SERVER</span><h2>Stream connection</h2></div><Link className="round-link" href="/settings" aria-label="Edit server settings"><Settings2 size={17} /></Link></div>
          {config.isLoading ? <div className="inner-loading"><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line short" /></div> : config.isError ? <QueryError retry={() => config.refetch()} /> : config.data ? <><div className="server-status-row"><span className="server-led" /><div><strong>{config.data.configured ? 'Configuration saved' : 'Not configured'}</strong><small>External stream server · not monitored</small></div></div>
            <dl className="server-facts"><div><dt>PROTOCOL</dt><dd>{config.data.protocol?.toUpperCase() || '—'}</dd></div><div><dt>HOST</dt><dd>{config.data.serverHost || 'Not set'}</dd></div><div><dt>SOURCE PORT</dt><dd>{config.data.sourcePort || 'Not set'}</dd></div></dl><div className="unverified-callout"><CircleAlert size={15} /><span>Configuration is external and unverified. This portal does not check whether the server is online.</span></div></> : null}
        </div>
      </section>
      <div className="dashboard-bottom"><span><ShieldCheck size={15} /> Your client credentials stay within this private workspace.</span><Link href="/settings">Configure external server <ArrowRight size={14} /></Link></div>
    </>}
  </AppShell>;
}

function DashboardAccessPage() {
  const { isLoaded, isSignedIn } = useUser();
  const access = useGetRadioAccess({ query: { enabled: isLoaded && !!isSignedIn, queryKey: getGetRadioAccessQueryKey() } });
  if (isLoaded && !isSignedIn) return <Redirect to="/sign-in" />;
  if (!isLoaded) return <AppShell title="Workspace" eyebrow="ACCESS CHECK"><LoadingPanel label="Checking sign-in" /></AppShell>;
  if (access.isLoading) return <AppShell title="Workspace" eyebrow="ACCESS CHECK"><LoadingPanel label="Checking workspace access" /></AppShell>;
  if (access.isError) return <AppShell title="Workspace" eyebrow="ACCESS CHECK"><QueryError retry={() => access.refetch()} /></AppShell>;
  if (access.data?.isAdmin) return <DashboardPage />;
  if (access.data?.isOwner) return <OwnerPaymentReportPage />;
  return <AppShell title="Workspace" eyebrow="ACCESS CHECK"><div className="feature-empty"><ShieldCheck size={23} /><strong>No approved station access</strong><p>Owner access is available after an application is approved for the verified email address used to sign in.</p><Link href="/for-stations" className="button button-primary button-small">Apply as a broadcaster <ArrowRight size={14} /></Link></div></AppShell>;
}

function Metric({ label, value, index, icon, accent = false, warning = false }: { label: string; value: number; index: string; icon: ReactNode; accent?: boolean; warning?: boolean }) {
  return <div className={`metric-card ${accent ? 'metric-accent' : ''} ${warning ? 'metric-warning' : ''}`}><div className="metric-top"><span>{index} / {label}</span><span className="metric-icon">{icon}</span></div><strong>{String(value).padStart(2, '0')}</strong><div className="metric-baseline"><span>{warning ? 'NEEDS ATTENTION' : 'PROFILE COUNT'}</span><i /></div></div>;
}

function EmptyState({ icon, title, copy, action }: { icon: ReactNode; title: string; copy: string; action?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon">{icon}</span><strong>{title}</strong><p>{copy}</p>{action}</div>;
}

function StationsPage() {
  const stations = useListRadioStations();
  const server = useGetRadioServerConfig();
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createdSecret, setCreatedSecret] = useState<{ password: string; station: { id: string; stationName: string; streamId: number; djUsername: string } } | null>(null);
  const [form, setForm] = useState({ customerName: '', customerEmail: '', stationName: '' });
  const client = useQueryClient();
  const create = useCreateRadioStation();
  const visible = useMemo(() => (stations.data || []).filter(s => `${s.stationName} ${s.customerName} ${s.customerEmail || ''} ${s.streamId}`.toLowerCase().includes(query.toLowerCase())), [stations.data, query]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    create.mutate({ data: { customerName: form.customerName.trim(), customerEmail: form.customerEmail.trim() || undefined, stationName: form.stationName.trim() } }, {
      onSuccess: result => {
        setCreatedSecret({ password: result.sourcePassword, station: result.station });
        setForm({ customerName: '', customerEmail: '', stationName: '' });
        client.invalidateQueries({ queryKey: getListRadioStationsQueryKey() });
        client.invalidateQueries({ queryKey: getGetRadioDashboardQueryKey() });
      },
    });
  };
  return <AppShell title="Stations" eyebrow="PROFILE REGISTER / 02">
    <div className="toolbar"><div className="search-box"><Search size={16} /><input aria-label="Search stations" data-testid="input-search-stations" placeholder="Search station, customer or stream ID" value={query} onChange={e => setQuery(e.target.value)} /><kbd>⌘ K</kbd></div><button className="button button-primary" onClick={() => { setCreateOpen(true); setCreatedSecret(null); }}><Plus size={16} /> New station</button></div>
    {stations.isLoading ? <LoadingPanel label="Loading station list" /> : stations.isError ? <QueryError retry={() => stations.refetch()} /> : stations.data?.length ? <section className="panel station-table-panel">
      <div className="table-meta"><span><strong>{visible.length}</strong> {visible.length === 1 ? 'profile' : 'profiles'} in view</span><span><SlidersHorizontal size={14} /> SORTED BY RECENT</span></div>
      {visible.length ? <><div className="station-table-head"><span>STATION / CUSTOMER</span><span>STREAM ID</span><span>DJ USERNAME</span><span>STATUS</span><span>CREATED</span><span /></div><div className="station-table-body">{visible.map((station, i) => <Link key={station.id} href={`/stations/${station.id}`} className="station-row" data-testid={`station-row-${station.id}`}><span className="station-cell-main"><span className="table-row-index">{String(i + 1).padStart(2, '0')}</span><span><strong>{station.stationName}</strong><small>{station.customerName}{station.customerEmail ? ` · ${station.customerEmail}` : ''}</small></span></span><span className="mono-cell">#{station.streamId}</span><span className="mono-cell">{station.djUsername}</span><span><StatusTag variant={station.enabled ? 'good' : 'neutral'}>{station.enabled ? 'Enabled' : 'Disabled'}</StatusTag></span><span className="date-cell">{new Date(station.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span><ChevronRight size={16} className="row-chevron" /></Link>)}</div></> : <EmptyState icon={<Search size={20} />} title="No matching stations" copy="Try a different station name, customer, or stream ID." />}
    </section> : <div className="panel"><EmptyState icon={<Radio size={22} />} title="Your station register is empty" copy="Create your first profile to prepare a client-ready broadcast handoff." action={<button className="button button-primary" onClick={() => setCreateOpen(true)}><Plus size={16} /> Create first station</button>} /></div>}
    {createOpen && <div className="modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setCreateOpen(false); }}><section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="create-title">
      <div className="modal-header"><div><span className="section-index">NEW PROFILE / 01</span><h2 id="create-title">{createdSecret ? 'Profile is ready' : 'Create a station'}</h2></div><button className="close-button" onClick={() => { setCreateOpen(false); setCreatedSecret(null); }} aria-label="Close"><X size={18} /></button></div>
      {createdSecret ? <div className="secret-result"><div className="secret-alert"><ShieldCheck size={19} /><div><strong>Source password — shown once</strong><p>Copy it now and pass it securely to the station operator. It will not be shown again.</p></div></div><SecretField password={createdSecret.password} /><ClientSetup station={createdSecret.station} password={createdSecret.password} server={server.data || null} /><div className="modal-actions"><button className="button button-primary" onClick={() => { setCreateOpen(false); setCreatedSecret(null); }}>Done <Check size={16} /></button><Link className="button button-secondary" href={`/stations/${createdSecret.station.id}`} onClick={() => setCreateOpen(false)}>Open profile <ArrowRight size={15} /></Link></div></div> : <form className="form-stack" onSubmit={submit}><p className="form-intro">Start with the details your client will recognize. You can add or change them later.</p><FormField label="Station name" required><input required maxLength={120} data-testid="input-station-name" placeholder="e.g. Northside FM" value={form.stationName} onChange={e => setForm({ ...form, stationName: e.target.value })} /></FormField><FormField label="Customer / operator name" required><input required maxLength={120} data-testid="input-customer-name" placeholder="Name or organization" value={form.customerName} onChange={e => setForm({ ...form, customerName: e.target.value })} /></FormField><FormField label="Contact email" hint="Optional"><input type="email" maxLength={320} data-testid="input-customer-email" placeholder="operator@example.com" value={form.customerEmail} onChange={e => setForm({ ...form, customerEmail: e.target.value })} /></FormField>{create.isError && <div className="inline-error"><CircleAlert size={15} /> Profile could not be created. Please try again.</div>}<div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setCreateOpen(false)}>Cancel</button><button type="submit" disabled={create.isPending} className="button button-primary">{create.isPending ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}{create.isPending ? 'Creating profile…' : 'Create profile'}</button></div></form>}
    </section></div>}
  </AppShell>;
}

function FormField({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: ReactNode }) {
  return <label className="form-field"><span className="field-label">{label}{required && <b> REQUIRED</b>}{hint && <small>{hint}</small>}</span>{children}</label>;
}

function SecretField({ password }: { password: string }) {
  return <div className="secret-field"><div><span>ONE-TIME SOURCE PASSWORD</span><code>{password}</code></div><CopyButton value={password} label="Copy source password" /></div>;
}

function ClientSetup({ station, password, server }: { station: { id: string; stationName: string; streamId: number; djUsername: string }; password: string; server: { protocol?: string | null; serverHost?: string | null; sourcePort?: number | null; playerBaseUrl?: string | null } | null }) {
  const details = [
    `Station: ${station.stationName}`,
    `Stream ID: ${station.streamId}`,
    `Server type: ${server?.protocol?.toUpperCase() || 'Configure external server'}`,
    `Server host: ${server?.serverHost || 'Not configured'}`,
    `Source port: ${server?.sourcePort || 'Not configured'}`,
    `DJ username: ${station.djUsername}`,
    `Source password: ${password}`,
    `Player URL: ${server?.playerBaseUrl || 'Not configured'}`,
    'Server status: External / unverified',
  ].join('\n');
  return <div className="setup-card"><div className="setup-title"><span>CLIENT SETUP HANDOFF</span><CopyButton value={details} label="Copy client setup" /></div><p>These values are not added to your external server automatically. Create the station and DJ login there before the broadcaster connects. Password changes here also need to be applied on that server.</p><div className="setup-chip-row"><span><i /> Station profile</span><span><i /> One-time password</span><span><i /> External server</span></div></div>;
}

function StationDetailPage({ stationId }: { stationId: string }) {
  const station = useGetRadioStation(stationId);
  const server = useGetRadioServerConfig();
  const update = useUpdateRadioStation();
  const remove = useDeleteRadioStation();
  const rotate = useRotateRadioStationPassword();
  const client = useQueryClient();
  const [, setLocation] = useLocation();
  const [edit, setEdit] = useState(false);
  const [savedSecret, setSavedSecret] = useState<string | null>(null);
  const [values, setValues] = useState({ customerName: '', customerEmail: '', stationName: '' });
  const data = station.data;
  const fill = () => { if (data) { setValues({ customerName: data.customerName, customerEmail: data.customerEmail || '', stationName: data.stationName }); setEdit(true); } };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update.mutate({ stationId, data: { customerName: values.customerName.trim(), customerEmail: values.customerEmail.trim() || null, stationName: values.stationName.trim() } }, {
      onSuccess: result => {
        client.setQueryData(getGetRadioStationQueryKey(stationId), result);
        client.invalidateQueries({ queryKey: getListRadioStationsQueryKey() });
        client.invalidateQueries({ queryKey: getGetRadioDashboardQueryKey() });
        setEdit(false);
      },
    });
  };
  const rotatePassword = () => {
    if (!window.confirm('Rotate this source password? The current password will stop working immediately.')) return;
    rotate.mutate({ stationId }, { onSuccess: result => { setSavedSecret(result.sourcePassword); client.setQueryData(getGetRadioStationQueryKey(stationId), result.station); client.invalidateQueries({ queryKey: getListRadioStationsQueryKey() }); } });
  };
  const toggleEnabled = () => {
    if (!data) return;
    update.mutate({ stationId, data: { enabled: !data.enabled } }, {
      onSuccess: result => {
        client.setQueryData(getGetRadioStationQueryKey(stationId), result);
        client.invalidateQueries({ queryKey: getListRadioStationsQueryKey() });
        client.invalidateQueries({ queryKey: getGetRadioDashboardQueryKey() });
      },
    });
  };
  const deleteStation = () => {
    if (!window.confirm(`Delete ${data?.stationName || 'this station'}? This cannot be undone.`)) return;
    remove.mutate({ stationId }, { onSuccess: () => { client.invalidateQueries({ queryKey: getListRadioStationsQueryKey() }); client.invalidateQueries({ queryKey: getGetRadioDashboardQueryKey() }); setLocation('/stations'); } });
  };
  if (station.isLoading) return <AppShell title="Station profile" eyebrow="PROFILE DETAIL / 03"><LoadingPanel label="Loading station profile" /></AppShell>;
  if (station.isError || !data) return <AppShell title="Station profile" eyebrow="PROFILE DETAIL / 03"><QueryError retry={() => station.refetch()} title="Station profile unavailable" /><Link className="back-link" href="/stations"><ChevronLeft size={15} /> Back to stations</Link></AppShell>;
  return <AppShell title="Station profile" eyebrow={`PROFILE DETAIL / ${data.streamId}`}>
    <div className="detail-backline"><Link className="back-link" href="/stations"><ChevronLeft size={15} /> All stations</Link><span className="detail-created">CREATED {new Date(data.createdAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase()}</span></div>
    {savedSecret && <section className="rotation-banner"><div className="secret-alert"><ShieldCheck size={19} /><div><strong>New source password — shown once</strong><p>The old password remains on the external server until you replace it there. Copy this new password and update the server and client.</p></div></div><SecretField password={savedSecret} /><ClientSetup station={data} password={savedSecret} server={server.data || null} /><button className="rotation-dismiss" onClick={() => setSavedSecret(null)}>Dismiss <X size={14} /></button></section>}
    <section className="detail-hero"><div className="detail-hero-icon"><Radio size={26} /></div><div className="detail-title"><span className="section-index">STATION / {String(data.streamId).padStart(4, '0')}</span><h2>{data.stationName}</h2><p>{data.customerName}{data.customerEmail ? ` · ${data.customerEmail}` : ''}</p></div><StatusTag variant={data.enabled ? 'good' : 'neutral'}>{data.enabled ? 'Enabled' : 'Disabled'}</StatusTag><button className="button button-secondary button-small" onClick={toggleEnabled} disabled={update.isPending}>{update.isPending ? <LoaderCircle className="spin" size={14} /> : <Zap size={14} />}{data.enabled ? 'Disable' : 'Enable'}</button><button className="button button-secondary button-small" onClick={fill}><Settings2 size={14} /> Edit details</button></section>
    {update.isError && !edit && <div className="inline-error detail-mutation-error"><CircleAlert size={15} /> Station changes could not be saved. Try again.</div>}
    <div className="detail-grid">
      <section className="panel detail-info"><div className="panel-heading"><div><span className="section-index">01 / PROFILE DETAILS</span><h2>Client record</h2></div><span className="panel-id">RC—{String(data.streamId).padStart(3, '0')}</span></div>
        {edit ? <form className="form-stack detail-edit-form" onSubmit={save}><FormField label="Station name" required><input required maxLength={120} value={values.stationName} onChange={e => setValues({ ...values, stationName: e.target.value })} /></FormField><FormField label="Customer / operator name" required><input required maxLength={120} value={values.customerName} onChange={e => setValues({ ...values, customerName: e.target.value })} /></FormField><FormField label="Contact email" hint="Optional"><input type="email" maxLength={320} value={values.customerEmail} onChange={e => setValues({ ...values, customerEmail: e.target.value })} /></FormField>{update.isError && <div className="inline-error"><CircleAlert size={15} /> Changes could not be saved.</div>}<div className="form-actions"><button className="button button-secondary button-small" type="button" onClick={() => setEdit(false)}>Cancel</button><button className="button button-primary button-small" type="submit" disabled={update.isPending}>{update.isPending ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} Save profile</button></div></form> : <dl className="detail-facts"><div><dt>STATION NAME</dt><dd>{data.stationName}</dd></div><div><dt>CUSTOMER / OPERATOR</dt><dd>{data.customerName}</dd></div><div><dt>CONTACT EMAIL</dt><dd>{data.customerEmail || 'Not provided'}</dd></div><div><dt>CREATED</dt><dd>{new Date(data.createdAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</dd></div></dl>}
      </section>
      <section className="panel credentials-panel"><div className="panel-heading"><div><span className="section-index">02 / BROADCAST ACCESS</span><h2>Client credentials</h2></div><Headphones size={18} className="muted-icon" /></div><div className="credential-row"><span>STREAM ID</span><strong className="mono-cell">{data.streamId}</strong><CopyButton value={String(data.streamId)} label="Copy stream ID" /></div><div className="credential-row"><span>DJ USERNAME</span><strong className="mono-cell">{data.djUsername}</strong><CopyButton value={data.djUsername} label="Copy DJ username" /></div><div className="credential-row credential-password"><span>SOURCE PASSWORD</span><strong>Stored securely</strong><button className="text-action" onClick={rotatePassword} disabled={rotate.isPending}>{rotate.isPending ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />} Rotate</button></div>{rotate.isError && <div className="inline-error"><CircleAlert size={15} /> Password rotation failed. Try again.</div>}<div className="credential-note"><ShieldCheck size={15} /> Passwords are never retrieved. New passwords appear once after rotation.</div><div className="external-config-note"><CircleAlert size={14} /> Connection details come from the external server configuration. They are not verified here.</div></section>
      <section className="panel handoff-panel"><div className="panel-heading"><div><span className="section-index">03 / HANDOFF</span><h2>Broadcast setup</h2></div><Clipboard size={18} className="muted-icon" /></div><p>Client setup values can be copied after creating a profile or rotating its source password. Passwords are only returned at those moments.</p><div className="handoff-fields"><div><span>SERVER TYPE</span><strong>{server.data?.protocol?.toUpperCase() || 'Configure in settings'}</strong></div><div><span>SERVER HOST</span><strong>{server.data?.serverHost || 'Not configured'}</strong></div><div><span>SOURCE PORT</span><strong>{server.data?.sourcePort || 'Not configured'}</strong></div><div><span>PLAYER URL</span><strong>{server.data?.playerBaseUrl || 'Not configured'}</strong></div></div><div className="unverified-callout"><CircleAlert size={15} /><span>External configuration only. Stream availability and server connectivity are not verified.</span></div></section>
    </div>
    <div className="danger-zone"><div><span className="section-index">IRREVERSIBLE ACTION</span><strong>Remove this profile</strong><p>Deleting removes this station record and its access settings.</p>{remove.isError && <p className="delete-error">The station could not be deleted. Retry when your connection is available.</p>}</div><button className="button button-danger button-small" onClick={deleteStation} disabled={remove.isPending}>{remove.isPending ? <LoaderCircle size={15} className="spin" /> : <Trash2 size={15} />} Delete station</button></div>
  </AppShell>;
}

function ServerSettingsPage() {
  const config = useGetRadioServerConfig();
  const save = useSaveRadioServerConfig();
  const client = useQueryClient();
  const [form, setForm] = useState({ protocol: 'icecast' as 'icecast' | 'shoutcast', serverHost: '', sourcePort: '', playerBaseUrl: '' });
  const [initialized, setInitialized] = useState(false);
  if (config.data && !initialized) {
    setForm({ protocol: config.data.protocol === 'shoutcast' ? 'shoutcast' : 'icecast', serverHost: config.data.serverHost || '', sourcePort: config.data.sourcePort ? String(config.data.sourcePort) : '', playerBaseUrl: config.data.playerBaseUrl || '' });
    setInitialized(true);
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    save.mutate({ data: { protocol: form.protocol, serverHost: form.serverHost.trim(), sourcePort: Number(form.sourcePort), playerBaseUrl: form.playerBaseUrl.trim() || null } }, { onSuccess: result => { client.setQueryData(getGetRadioServerConfigQueryKey(), result); client.invalidateQueries({ queryKey: getGetRadioDashboardQueryKey() }); } });
  };
  return <AppShell title="Server settings" eyebrow="EXTERNAL SERVER / 04">
    <div className="settings-intro"><span className="settings-orbit"><AudioLines size={25} /></span><div><h2>Keep your stream details straight.</h2><p>Save external server details for broadcaster handoffs. These reference settings do not provision or change the server. Manage the public player under Live station.</p></div></div>
    {config.isLoading ? <LoadingPanel label="Loading server configuration" /> : config.isError ? <QueryError retry={() => config.refetch()} /> : <div className="settings-layout">
      <section className="panel settings-form-panel"><div className="panel-heading"><div><span className="section-index">01 / CONNECTION PROFILE</span><h2>External streaming server</h2></div><span className="external-pill"><ExternalLink size={13} /> EXTERNAL</span></div>
        <div className="warning-band"><CircleAlert size={17} /><div><strong>Configuration is not a live connection check.</strong><p>A saved host and port are reference details only. They are never presented as a verified or online stream.</p></div></div>
        <form className="form-stack settings-form" onSubmit={submit}>
          <FormField label="Streaming protocol" required><div className="protocol-options"><label className={`protocol-choice ${form.protocol === 'icecast' ? 'selected' : ''}`}><input type="radio" name="protocol" value="icecast" checked={form.protocol === 'icecast'} onChange={() => setForm({ ...form, protocol: 'icecast' })} /><span className="radio-dot" /><span><strong>Icecast</strong><small>Mount point based streams</small></span><span className="protocol-no">01</span></label><label className={`protocol-choice ${form.protocol === 'shoutcast' ? 'selected' : ''}`}><input type="radio" name="protocol" value="shoutcast" checked={form.protocol === 'shoutcast'} onChange={() => setForm({ ...form, protocol: 'shoutcast' })} /><span className="radio-dot" /><span><strong>SHOUTcast</strong><small>Stream ID based setup</small></span><span className="protocol-no">02</span></label></div></FormField>
          <div className="field-pair"><FormField label="Server host" required><input required maxLength={255} placeholder="stream.example.net" value={form.serverHost} onChange={e => setForm({ ...form, serverHost: e.target.value })} /></FormField><FormField label="Source port" required><input required type="number" min="1" max="65535" placeholder="8000" value={form.sourcePort} onChange={e => setForm({ ...form, sourcePort: e.target.value })} /></FormField></div>
          <FormField label="Player base URL" hint="Optional"><input type="url" maxLength={500} placeholder="https://listen.example.net" value={form.playerBaseUrl} onChange={e => setForm({ ...form, playerBaseUrl: e.target.value })} /></FormField>
          {save.isError && <div className="inline-error"><CircleAlert size={15} /> Could not save server details. Check the host and port, then retry.</div>}
          {save.isSuccess && <div className="inline-success"><CheckCircle2 size={15} /> Configuration saved as external reference details.</div>}
          <div className="settings-save-row"><span>Changes update the saved profile, not the server.</span><button className="button button-primary" type="submit" disabled={save.isPending}>{save.isPending ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}{save.isPending ? 'Saving…' : 'Save configuration'}</button></div>
        </form>
      </section>
      <aside className="settings-side"><div className="panel current-config"><span className="section-index">02 / CURRENT REFERENCE</span><h3>Saved details</h3><div className="config-state"><span className="config-state-dot" /><span>{config.data?.configured ? 'Configuration present' : 'No configuration saved'}</span></div><dl><div><dt>PROTOCOL</dt><dd>{config.data?.protocol?.toUpperCase() || '—'}</dd></div><div><dt>SERVER HOST</dt><dd>{config.data?.serverHost || '—'}</dd></div><div><dt>SOURCE PORT</dt><dd>{config.data?.sourcePort || '—'}</dd></div><div><dt>PLAYER URL</dt><dd>{config.data?.playerBaseUrl || '—'}</dd></div></dl><div className="config-unverified"><CircleAlert size={15} /><span>External / unverified. This portal does not monitor stream availability or server connectivity.</span></div></div><div className="side-note"><span className="side-note-icon"><ShieldCheck size={16} /></span><strong>Clear handoffs, safer access</strong><p>New source passwords only appear once at creation or rotation. Copy and deliver them securely.</p></div></aside>
    </div>}
  </AppShell>;
}

function ClerkRoutes() {
  const [, setLocation] = useLocation();
  return <ClerkProvider publishableKey={clerkPubKey} proxyUrl={clerkProxyUrl} appearance={appearance} signInUrl={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} localization={{ signIn: { start: { title: 'Welcome back', subtitle: 'Administrator sign in. Google is supported.' } }, signUp: { start: { title: 'Request access', subtitle: 'Workspace access is limited to approved administrators' } } }} routerPush={to => setLocation(stripBase(to))} routerReplace={to => setLocation(stripBase(to), { replace: true })}>
    <ClerkQueryCacheInvalidator />
    <Switch>
      <Route path="/"><CreatorPlatformHost monetix /></Route>
      <Route path="/radio" component={PublicRadioPage} />
      <Route path="/tv" component={PublicTvPage} />
      <Route path="/what-is-monetix" component={WhatIsMonetixPage} />
      <Route path="/for-stations" component={OwnerApplicationPage} />
      <Route path="/sign-in/*?" component={SignInPage} />
      <Route path="/sign-up/*?" component={SignUpPage} />
      <Route path="/dashboard"><DashboardAccessPage /></Route>
      <Route path="/owner-applications"><AuthGate><OwnerApplicationsPage /></AuthGate></Route>
      <Route path="/payments"><AuthGate><AdminPaymentReportPage /></AuthGate></Route>
      <Route path="/website-content"><AuthGate><WebsiteContentPage /></AuthGate></Route>
      <Route path="/support"><AuthGate><AdminSupportPage /></AuthGate></Route>
      <Route path="/listen" component={ListenPage} />
      <Route path="/broadcast"><AuthGate><BroadcastPage /></AuthGate></Route>
      <Route path="/stations"><AuthGate><StationsPage /></AuthGate></Route>
      <Route path="/stations/:stationId">{params => <AuthGate><StationDetailPage stationId={params.stationId} /></AuthGate>}</Route>
      <Route path="/settings"><AuthGate><ServerSettingsPage /></AuthGate></Route>
      <Route component={NotFound} />
    </Switch>
  </ClerkProvider>;
}

function ClerkQueryCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const previousUserId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (previousUserId.current !== undefined && previousUserId.current !== userId) client.clear();
      previousUserId.current = userId;
    });
    return unsubscribe;
  }, [addListener, client]);
  return null;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function CreatorPlatformHost({ monetix }: { monetix: boolean }) {
  const brand = monetix ? 'MONETIX' : 'QTONE';
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameUrl, setFrameUrl] = useState(() => {
    const path = window.location.pathname === '/' ? '/' : window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    if (monetix) params.set('platform', 'monetix');
    return `/qtone${path}${params.size ? `?${params}` : ''}${window.location.hash}`;
  });

  useEffect(() => {
    document.title = `${brand} — Stories, creators, and ideas`;
    document.querySelector('meta[name="description"]')?.setAttribute(
      'content',
      `Discover original videos, stories, creators, and live radio on ${brand}.`,
    );
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', `${brand} — Stories, creators, and ideas`);
    document.querySelector('meta[property="og:description"]')?.setAttribute(
      'content',
      `Discover original videos, stories, creators, and live radio on ${brand}.`,
    );
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (favicon) {
      favicon.href = monetix ? '/apple-touch-icon.png?brand=monetix' : '/qtone/qtone-mark.jpeg';
      favicon.type = monetix ? 'image/png' : 'image/jpeg';
    }
    let themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!themeColor) {
      themeColor = document.createElement('meta');
      themeColor.name = 'theme-color';
      document.head.append(themeColor);
    }
    themeColor.content = monetix ? '#0f3829' : '#32101c';

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      const message = event.data as { type?: unknown; path?: unknown };
      if (message?.type !== 'qtone:route' || typeof message.path !== 'string') return;
      const path = message.path;
      if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/qtone')) return;
      const next = `${path}${window.location.search}${window.location.hash}`;
      if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) {
        window.history.pushState({ qtoneRoute: true }, '', next);
      }
    };
    const onPopState = () => {
      const path = window.location.pathname === '/' ? '/' : window.location.pathname;
      const params = new URLSearchParams(window.location.search);
      if (monetix) params.set('platform', 'monetix');
      setFrameUrl(`/qtone${path}${params.size ? `?${params}` : ''}${window.location.hash}`);
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('popstate', onPopState);
    };
  }, [brand, monetix]);

  return <iframe
    ref={frame}
    title={brand}
    src={frameUrl}
    allow="autoplay; fullscreen; picture-in-picture; storage-access"
    className="qtone-domain-frame"
    data-testid={monetix ? 'frame-monetix-domain' : 'frame-qtone-domain'}
  />;
}

function App() {
  const hostname = window.location.hostname.toLowerCase();
  if (hostname === 'qtone.info' || hostname === 'www.qtone.info') {
    return <CreatorPlatformHost monetix={false} />;
  }
  // Retire the separate station/listener experience without deleting existing
  // accounts or changing source credentials. Bookmarked URLs enter creator UI.
  const legacyPublicRadio = /^\/(?:radio|tv|listen|what-is-monetix)(?:\/|$)/.test(window.location.pathname);
  const legacyRadioManagement = /^\/(?:stations|broadcast|dashboard|settings|for-stations)(?:\/|$)/.test(window.location.pathname);
  if (legacyPublicRadio || legacyRadioManagement) {
    window.history.replaceState(null, '', `${legacyPublicRadio ? '/live' : '/studio/radio'}${window.location.search}`);
    return <CreatorPlatformHost monetix />;
  }
  // Keep established broadcaster, reporting and listening URLs working.
  // All creator-platform routes, including the homepage, use the unified flow.
  const legacyRoute = /^\/(?:radio|tv|what-is-monetix|for-stations|dashboard|owner-applications|payments|website-content|support|listen|broadcast|stations|settings)(?:\/|$)/.test(window.location.pathname);
  if (!legacyRoute) {
    return <CreatorPlatformHost monetix />;
  }
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={basePath}><RoutedErrorBoundary><ClerkRoutes /></RoutedErrorBoundary></WouterRouter><Toaster /></TooltipProvider></QueryClientProvider>;
}

export default App;
