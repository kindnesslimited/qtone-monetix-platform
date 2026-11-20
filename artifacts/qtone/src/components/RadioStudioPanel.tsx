import { brandName, brandText } from '@/lib/platform-brand';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle, ArrowLeft, ArrowRight, AudioLines, Check, ChevronRight, CircleAlert,
  Clipboard, Copy, ExternalLink, Headphones, LoaderCircle, LockKeyhole, Plus,
  Radio, RefreshCw, Save, Search, Settings2, ShieldCheck, Trash2, X, Zap,
} from 'lucide-react';
import {
  getGetRadioDashboardQueryKey,
  getGetRadioServerConfigQueryKey,
  getGetRadioStationQueryKey,
  getListRadioStationsQueryKey,
  useCreateRadioStation,
  useDeleteRadioStation,
  useGetRadioDashboard,
  useGetRadioServerConfig,
  useGetRadioStation,
  useListRadioStations,
  useRotateRadioStationPassword,
  useSaveRadioServerConfig,
  useUpdateRadioStation,
} from '@workspace/api-client-react';
import type {
  RadioServerConfigInput,
  RadioStation,
  RadioStationInput,
} from '@workspace/api-client-react';
import './RadioStudioPanel.css';

type Section = 'overview' | 'stations' | 'server';
type StationForm = { stationName: string; customerName: string; customerEmail: string };
type ServerForm = { protocol: 'icecast' | 'shoutcast'; serverHost: string; sourcePort: string; playerBaseUrl: string };
type Secret = { password: string; station: RadioStation };

const blankStation: StationForm = { stationName: '', customerName: '', customerEmail: '' };
const blankServer: ServerForm = { protocol: 'icecast', serverHost: '', sourcePort: '', playerBaseUrl: '' };

function errorMessageRaw(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'data' in error) {
    const data = (error as { data?: { error?: unknown } }).data;
    if (typeof data?.error === 'string' && data.error.trim()) return data.error;
  }
  return fallback;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function CopyControl({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  return <button type="button" className="qt-radio-copy" onClick={copy} aria-label={copied ? `${label} copied` : label} data-testid={`button-copy-${label.toLowerCase().replaceAll(' ', '-')}`}>
    {copied ? <Check size={14} /> : <Copy size={14} />}<span>{copied ? 'Copied' : 'Copy'}</span>
  </button>;
}

function StatusPill({ enabled }: { enabled: boolean }) {
  return <span className={`qt-radio-status ${enabled ? 'is-enabled' : 'is-disabled'}`}><i />{enabled ? 'Enabled' : 'Disabled'}</span>;
}

function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div className="qt-radio-skeleton" role="status" aria-label="Loading radio workspace" data-testid="status-radio-loading">
    {Array.from({ length: rows }, (_, index) => <span key={index} />)}
  </div>;
}

function QueryFailure({ title, retry }: { title: string; retry: () => void }) {
  return <div className="qt-radio-state qt-radio-error" role="alert" data-testid="status-radio-error">
    <AlertCircle size={20} /><strong>{title}</strong><p>There was a problem reaching your radio workspace.</p>
    <button type="button" className="qt-radio-button qt-radio-button-secondary" onClick={retry} data-testid="button-radio-retry">Try again</button>
  </div>;
}

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode }) {
  return <label className="qt-radio-field"><span className="qt-radio-field-label">{label}{required && <b> REQUIRED</b>}</span>{children}{hint && <small>{hint}</small>}</label>;
}

function StationFields({ value, onChange }: { value: StationForm; onChange: (value: StationForm) => void }) {
  return <>
    <Field label="Station name" required><input required maxLength={120} autoFocus placeholder="e.g. Hillside Radio" value={value.stationName} onChange={event => onChange({ ...value, stationName: event.target.value })} data-testid="input-radio-station-name" /></Field>
    <Field label="Owner / operator name" required><input required maxLength={120} placeholder="Name or organization" value={value.customerName} onChange={event => onChange({ ...value, customerName: event.target.value })} data-testid="input-radio-customer-name" /></Field>
    <Field label="Contact email" hint="Optional. Used for the station handoff."><input type="email" maxLength={320} placeholder="operator@example.com" value={value.customerEmail} onChange={event => onChange({ ...value, customerEmail: event.target.value })} data-testid="input-radio-customer-email" /></Field>
  </>;
}

function SecretCard({ secret, server, onDismiss }: { secret: Secret; server: { protocol?: string | null; serverHost?: string | null; sourcePort?: number | null; playerBaseUrl?: string | null } | null; onDismiss?: () => void }) {
  const handoff = [
    `Station: ${secret.station.stationName}`,
    `Stream ID: ${secret.station.streamId}`,
    `Server type: ${server?.protocol?.toUpperCase() || 'Configure external server'}`,
    `Server host: ${server?.serverHost || 'Not configured'}`,
    `Source port: ${server?.sourcePort || 'Not configured'}`,
    `DJ username: ${secret.station.djUsername}`,
    `Source password: ${secret.password}`,
    `Player URL: ${server?.playerBaseUrl || 'Not configured'}`,
    'Server status: External / unverified',
  ].join('\n');
  return <section className="qt-radio-secret" aria-live="polite" data-testid="status-source-password-once">
    <div className="qt-radio-secret-heading"><span className="qt-radio-shield"><ShieldCheck size={18} /></span><div><strong>Save this source password now</strong><p>This password is shown once. Copy it and store it securely before closing this panel.</p></div></div>
    <div className="qt-radio-secret-value"><div><small>ONE-TIME SOURCE PASSWORD</small><code>{secret.password}</code></div><CopyControl value={secret.password} label="Copy source password" /></div>
    <div className="qt-radio-handoff">
      <div><Clipboard size={15} /><strong>Operator handoff</strong><CopyControl value={handoff} label="Copy operator handoff" /></div>
      <p>These details do not configure the external streaming server. Create the station and DJ login there, then securely share the credentials with the broadcaster.</p>
    </div>
    {onDismiss && <button type="button" className="qt-radio-button qt-radio-button-primary" onClick={onDismiss} data-testid="button-dismiss-secret">I’ve saved it <Check size={15} /></button>}
  </section>;
}

export function RadioStudioPanel() {
  const client = useQueryClient();
  const dashboard = useGetRadioDashboard();
  const stations = useListRadioStations();
  const server = useGetRadioServerConfig();
  const [section, setSection] = useState<Section>('overview');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [stationForm, setStationForm] = useState<StationForm>(blankStation);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<StationForm>(blankStation);
  const [secret, setSecret] = useState<Secret | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [serverForm, setServerForm] = useState<ServerForm>(blankServer);
  const [serverInitialized, setServerInitialized] = useState(false);
  const [savedServer, setSavedServer] = useState(false);

  const create = useCreateRadioStation();
  const update = useUpdateRadioStation();
  const remove = useDeleteRadioStation();
  const rotate = useRotateRadioStationPassword();
  const saveServer = useSaveRadioServerConfig();
  const stationQuery = useGetRadioStation(selectedId ?? '', {
    query: { enabled: Boolean(selectedId), queryKey: getGetRadioStationQueryKey(selectedId ?? '') },
  });
  const activeStation = stationQuery.data;

  useEffect(() => {
    if (server.data && !serverInitialized) {
      setServerForm({
        protocol: server.data.protocol === 'shoutcast' ? 'shoutcast' : 'icecast',
        serverHost: server.data.serverHost || '',
        sourcePort: server.data.sourcePort ? String(server.data.sourcePort) : '',
        playerBaseUrl: server.data.playerBaseUrl || '',
      });
      setServerInitialized(true);
    }
  }, [server.data, serverInitialized]);

  const visibleStations = useMemo(() => (stations.data ?? []).filter(station =>
    `${station.stationName} ${station.customerName} ${station.customerEmail || ''} ${station.streamId}`.toLowerCase().includes(search.toLowerCase().trim()),
  ), [stations.data, search]);

  const invalidateStationData = () => {
    void client.invalidateQueries({ queryKey: getListRadioStationsQueryKey() });
    void client.invalidateQueries({ queryKey: getGetRadioDashboardQueryKey() });
  };

  const openCreate = () => {
    setStationForm(blankStation);
    setSecret(null);
    setCreateOpen(true);
  };

  const submitCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data: RadioStationInput = {
      stationName: stationForm.stationName.trim(),
      customerName: stationForm.customerName.trim(),
      customerEmail: stationForm.customerEmail.trim() || null,
    };
    create.mutate({ data }, { onSuccess: result => {
      setSecret({ station: result.station, password: result.sourcePassword });
      setSelectedId(result.station.id);
      invalidateStationData();
    } });
  };

  const beginEdit = () => {
    if (!activeStation) return;
    setEditForm({ stationName: activeStation.stationName, customerName: activeStation.customerName, customerEmail: activeStation.customerEmail || '' });
    setEditing(true);
  };

  const submitEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedId) return;
    update.mutate({ stationId: selectedId, data: {
      stationName: editForm.stationName.trim(),
      customerName: editForm.customerName.trim(),
      customerEmail: editForm.customerEmail.trim() || null,
    } }, { onSuccess: result => {
      client.setQueryData(getGetRadioStationQueryKey(selectedId), result);
      invalidateStationData();
      setEditing(false);
    } });
  };

  const toggleStation = () => {
    if (!selectedId || !activeStation) return;
    update.mutate({ stationId: selectedId, data: { enabled: !activeStation.enabled } }, { onSuccess: result => {
      client.setQueryData(getGetRadioStationQueryKey(selectedId), result);
      invalidateStationData();
    } });
  };

  const rotatePassword = () => {
    if (!selectedId || !activeStation) return;
    if (!window.confirm(`Replace the source password for ${activeStation.stationName}? The current credential will stop working in ${brandName}. Update the external server separately.`)) return;
    rotate.mutate({ stationId: selectedId }, { onSuccess: result => {
      setSecret({ station: result.station, password: result.sourcePassword });
      client.setQueryData(getGetRadioStationQueryKey(selectedId), result.station);
      invalidateStationData();
    } });
  };

  const deleteStation = () => {
    if (!selectedId) return;
    remove.mutate({ stationId: selectedId }, { onSuccess: () => {
      invalidateStationData();
      setSelectedId(null);
      setConfirmDelete(false);
      setSecret(null);
    } });
  };

  const submitServer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data: RadioServerConfigInput = {
      protocol: serverForm.protocol,
      serverHost: serverForm.serverHost.trim(),
      sourcePort: Number(serverForm.sourcePort),
      playerBaseUrl: serverForm.playerBaseUrl.trim() || null,
    };
    saveServer.mutate({ data }, { onSuccess: result => {
      client.setQueryData(getGetRadioServerConfigQueryKey(), result);
      void client.invalidateQueries({ queryKey: getGetRadioDashboardQueryKey() });
      setSavedServer(true);
      window.setTimeout(() => setSavedServer(false), 3200);
    } });
  };

  const showStations = () => { setSection('stations'); setSelectedId(null); };
  const currentSectionLabel = selectedId ? 'Station profile' : section === 'overview' ? 'Studio overview' : section === 'stations' ? 'Station register' : 'Server settings';

  return <div className="qt-radio" data-testid="radio-studio-panel">
    <header className="qt-radio-header">
      <div className="qt-radio-header-top"><div className="qt-radio-brand"><span className="qt-radio-brand-mark"><AudioLines size={20} /></span><span>{brandName} <i>·</i> CREATOR STUDIO</span></div><span className="qt-radio-private"><LockKeyhole size={13} /> PRIVATE WORKSPACE</span></div>
      <div className="qt-radio-intro">
        <div><span className="qt-radio-eyebrow">CREATOR + BROADCASTER / 04</span><h1>One home for <em>your voice.</em></h1><p>Keep your creator work and radio station in one account. Manage the station handoff here; your stream server remains external.</p></div>
        <div className="qt-radio-intro-seal"><Radio size={22} /><span>ON AIR<br />CONTROL</span></div>
      </div>
    </header>

    <nav className="qt-radio-nav" aria-label="Radio studio sections">
      {([
        ['overview', 'Overview', <AudioLines size={15} />],
        ['stations', 'Stations', <Radio size={15} />],
        ['server', 'Server settings', <Settings2 size={15} />],
      ] as const).map(([id, label, icon]) => <button key={id} type="button" className={`qt-radio-nav-item${section === id && !selectedId ? ' active' : ''}`} onClick={() => { setSection(id); setSelectedId(null); }} aria-current={section === id && !selectedId ? 'page' : undefined} data-testid={`button-radio-section-${id}`}>{icon}{label}</button>)}
      <span className="qt-radio-nav-current">{currentSectionLabel}</span>
    </nav>

    <main className="qt-radio-content">
      {section === 'overview' && !selectedId && <>
        {dashboard.isLoading ? <Skeleton rows={4} /> : dashboard.isError ? <QueryFailure title="Radio overview unavailable" retry={() => { void dashboard.refetch(); }} /> : dashboard.data && <>
          <section className="qt-radio-overview-hero">
            <div className="qt-radio-overview-copy"><span className="qt-radio-kicker"><i /> STUDIO STATUS</span><h2>Your stations,<br /><em>in good order.</em></h2><p>A clear view of your broadcast profiles and the server details you share with operators.</p><button type="button" className="qt-radio-button qt-radio-button-gold" onClick={openCreate} data-testid="button-radio-create-first"><Plus size={15} /> Create a station</button></div>
            <div className="qt-radio-overview-visual"><div className="qt-radio-orbit orbit-one" /><div className="qt-radio-orbit orbit-two" /><div className="qt-radio-frequency"><AudioLines size={35} /><span>QT / LIVE</span></div><div className="qt-radio-stamp">CREATOR<br />STUDIO <b>01</b></div></div>
            <div className="qt-radio-overview-readout"><small>PROFILE REGISTER</small><strong>{String(dashboard.data.stationCount).padStart(2, '0')}</strong><span>STATIONS</span><div /><p>{dashboard.data.serverConfigured ? 'External server settings saved' : 'Server details still needed'}</p></div>
          </section>
          <section className="qt-radio-metrics" aria-label="Station summary">
            <div><span><Radio size={15} /> STATION PROFILES</span><strong>{dashboard.data.stationCount}</strong><small>registered to your account</small></div>
            <div><span><Zap size={15} /> ENABLED</span><strong>{dashboard.data.enabledCount}</strong><small>available for broadcaster setup</small></div>
            <div className={dashboard.data.setupRequiredCount ? 'needs-attention' : ''}><span><CircleAlert size={15} /> SETUP NEEDED</span><strong>{dashboard.data.setupRequiredCount}</strong><small>{dashboard.data.setupRequiredCount ? 'missing host details' : 'profiles ready for handoff'}</small></div>
          </section>
          <div className="qt-radio-home-grid">
            <section className="qt-radio-panel qt-radio-recent"><div className="qt-radio-panel-heading"><div><span className="qt-radio-index">01 / WORKING SET</span><h2>Recent stations</h2></div><button type="button" className="qt-radio-text-link" onClick={showStations} data-testid="button-radio-all-stations">All stations <ArrowRight size={14} /></button></div>
              {stations.isLoading ? <Skeleton rows={3} /> : stations.isError ? <QueryFailure title="Station list unavailable" retry={() => { void stations.refetch(); }} /> : stations.data?.length ? <div className="qt-radio-recent-list">{stations.data.slice(0, 4).map((item, index) => <button className="qt-radio-recent-row" type="button" key={item.id} onClick={() => { setSection('stations'); setSelectedId(item.id); }} data-testid={`button-radio-open-${item.id}`}><span className="qt-radio-row-no">{String(index + 1).padStart(2, '0')}</span><span className="qt-radio-row-title"><strong>{item.stationName}</strong><small>{item.customerName} · Stream {item.streamId}</small></span><StatusPill enabled={item.enabled} /><ChevronRight size={16} /></button>)}</div> : <div className="qt-radio-empty"><span><Radio size={20} /></span><strong>No station profiles yet</strong><p>Create your first profile to prepare a broadcaster handoff.</p><button type="button" className="qt-radio-button qt-radio-button-secondary" onClick={openCreate}><Plus size={14} /> Create profile</button></div>}
            </section>
            <section className="qt-radio-panel qt-radio-server-summary"><div className="qt-radio-panel-heading"><div><span className="qt-radio-index">02 / CONNECTION</span><h2>Stream server</h2></div><button type="button" className="qt-radio-icon-button" onClick={() => setSection('server')} aria-label="Edit server settings" data-testid="button-radio-edit-server"><Settings2 size={16} /></button></div>
              {server.isLoading ? <Skeleton rows={2} /> : server.isError ? <QueryFailure title="Server details unavailable" retry={() => { void server.refetch(); }} /> : server.data && <>
                <div className="qt-radio-connection-status"><i className={server.data.configured ? 'configured' : ''} /><div><strong>{server.data.configured ? 'Details saved' : 'Not configured'}</strong><small>External server · availability not checked</small></div></div>
                <dl className="qt-radio-facts"><div><dt>PROTOCOL</dt><dd>{server.data.protocol?.toUpperCase() || '—'}</dd></div><div><dt>HOST</dt><dd>{server.data.serverHost || 'Not set'}</dd></div><div><dt>SOURCE PORT</dt><dd>{server.data.sourcePort || 'Not set'}</dd></div></dl>
                <div className="qt-radio-unverified"><CircleAlert size={14} /><span>{brandName} stores your reference details; it does not monitor the external stream.</span></div>
              </>}
            </section>
          </div>
          <div className="qt-radio-footnote"><ShieldCheck size={15} /><span>Source passwords are never retrieved. New credentials are shown once when created or rotated.</span></div>
        </>}
      </>}

      {section === 'stations' && !selectedId && <>
        <div className="qt-radio-page-heading"><div><span className="qt-radio-eyebrow">PROFILE REGISTER / 02</span><h2>Your station profiles</h2><p>Client records, DJ usernames and source-password handoffs in one place.</p></div><button type="button" className="qt-radio-button qt-radio-button-primary" onClick={openCreate} data-testid="button-radio-new-station"><Plus size={16} /> New station</button></div>
        <div className="qt-radio-toolbar"><label className="qt-radio-search"><Search size={16} /><input type="search" placeholder="Search station, owner or stream ID" value={search} onChange={event => setSearch(event.target.value)} aria-label="Search stations" data-testid="input-radio-search" /><kbd>⌘ K</kbd></label><span>{stations.data?.length ?? 0} {stations.data?.length === 1 ? 'profile' : 'profiles'}</span></div>
        {stations.isLoading ? <Skeleton rows={5} /> : stations.isError ? <QueryFailure title="Station register unavailable" retry={() => { void stations.refetch(); }} /> : stations.data?.length ? visibleStations.length ? <section className="qt-radio-table" aria-label="Station profiles">
          <div className="qt-radio-table-head"><span>STATION / OWNER</span><span>STREAM ID</span><span>DJ USERNAME</span><span>STATUS</span><span>CREATED</span><span /></div>
          {visibleStations.map((item, index) => <button key={item.id} type="button" className="qt-radio-table-row" onClick={() => setSelectedId(item.id)} data-testid={`button-radio-station-row-${item.id}`}><span className="qt-radio-station-name"><i>{String(index + 1).padStart(2, '0')}</i><span><strong>{item.stationName}</strong><small>{item.customerName}{item.customerEmail ? ` · ${item.customerEmail}` : ''}</small></span></span><span className="qt-radio-mono">#{item.streamId}</span><span className="qt-radio-mono">{item.djUsername}</span><StatusPill enabled={item.enabled} /><span className="qt-radio-date">{formatDate(item.createdAt)}</span><ChevronRight size={16} /></button>)}
        </section> : <div className="qt-radio-empty qt-radio-empty-large"><Search size={22} /><strong>No matching profiles</strong><p>Try a different station name, owner, email or stream ID.</p></div> : <div className="qt-radio-empty qt-radio-empty-large"><span><Radio size={22} /></span><strong>Your station register is empty</strong><p>Create your first profile to prepare the broadcaster’s handoff.</p><button type="button" className="qt-radio-button qt-radio-button-primary" onClick={openCreate}><Plus size={15} /> Create first station</button></div>}
      </>}

      {section === 'stations' && selectedId && <>
        <button type="button" className="qt-radio-back" onClick={() => { setSelectedId(null); setEditing(false); setSecret(null); }} data-testid="button-radio-back-to-stations"><ArrowLeft size={15} /> All stations</button>
        {stationQuery.isLoading ? <Skeleton rows={4} /> : stationQuery.isError || !activeStation ? <QueryFailure title="Station profile unavailable" retry={() => { void stationQuery.refetch(); }} /> : <>
          {secret && <SecretCard secret={secret} server={server.data || null} onDismiss={() => setSecret(null)} />}
          <section className="qt-radio-detail-banner"><span className="qt-radio-detail-icon"><Radio size={25} /></span><div><span className="qt-radio-index">STATION / {String(activeStation.streamId).padStart(4, '0')}</span><h2>{activeStation.stationName}</h2><p>{activeStation.customerName}{activeStation.customerEmail ? ` · ${activeStation.customerEmail}` : ''}</p></div><StatusPill enabled={activeStation.enabled} /><span className="qt-radio-created">CREATED {formatDate(activeStation.createdAt).toUpperCase()}</span></section>
          <div className="qt-radio-detail-actions">
            <button type="button" className="qt-radio-button qt-radio-button-secondary" onClick={toggleStation} disabled={update.isPending} data-testid="button-radio-toggle-station">{update.isPending ? <LoaderCircle className="qt-radio-spin" size={15} /> : <Zap size={15} />}{activeStation.enabled ? 'Disable profile' : 'Enable profile'}</button>
            <button type="button" className="qt-radio-button qt-radio-button-secondary" onClick={beginEdit} data-testid="button-radio-edit-station"><Settings2 size={15} /> Edit details</button>
          </div>
          {(update.isError && !editing) && <div className="qt-radio-inline-error" role="alert"><CircleAlert size={15} /> Station changes could not be saved. Please try again.</div>}
          <div className="qt-radio-detail-grid">
            <section className="qt-radio-panel"><div className="qt-radio-panel-heading"><div><span className="qt-radio-index">01 / PROFILE DETAILS</span><h3>Client record</h3></div><span className="qt-radio-ref">QT—{String(activeStation.streamId).padStart(3, '0')}</span></div>
              {editing ? <form className="qt-radio-form" onSubmit={submitEdit}><StationFields value={editForm} onChange={setEditForm} />{update.isError && <div className="qt-radio-inline-error" role="alert"><CircleAlert size={15} /> Details could not be saved.</div>}<div className="qt-radio-form-actions"><button type="button" className="qt-radio-button qt-radio-button-secondary" onClick={() => setEditing(false)}>Cancel</button><button type="submit" className="qt-radio-button qt-radio-button-primary" disabled={update.isPending}>{update.isPending ? <LoaderCircle className="qt-radio-spin" size={15} /> : <Save size={15} />} Save details</button></div></form> : <dl className="qt-radio-detail-facts"><div><dt>STATION NAME</dt><dd>{activeStation.stationName}</dd></div><div><dt>OWNER / OPERATOR</dt><dd>{activeStation.customerName}</dd></div><div><dt>CONTACT EMAIL</dt><dd>{activeStation.customerEmail || 'Not provided'}</dd></div><div><dt>CREATED</dt><dd>{formatDate(activeStation.createdAt)}</dd></div></dl>}
            </section>
            <section className="qt-radio-panel qt-radio-credentials"><div className="qt-radio-panel-heading"><div><span className="qt-radio-index">02 / BROADCAST ACCESS</span><h3>Client credentials</h3></div><Headphones size={18} /></div>
              <div className="qt-radio-credential"><span>STREAM ID</span><strong className="qt-radio-mono">{activeStation.streamId}</strong><CopyControl value={String(activeStation.streamId)} label="Copy stream ID" /></div>
              <div className="qt-radio-credential"><span>DJ USERNAME</span><strong className="qt-radio-mono">{activeStation.djUsername}</strong><CopyControl value={activeStation.djUsername} label="Copy DJ username" /></div>
              <div className="qt-radio-credential"><span>SOURCE PASSWORD</span><strong>Stored securely</strong><button type="button" className="qt-radio-text-action" onClick={rotatePassword} disabled={rotate.isPending} data-testid="button-radio-rotate-password">{rotate.isPending ? <LoaderCircle className="qt-radio-spin" size={14} /> : <RefreshCw size={14} />} Rotate</button></div>
              {rotate.isError && <div className="qt-radio-inline-error" role="alert"><CircleAlert size={15} /> Password rotation failed. Try again.</div>}
              <div className="qt-radio-credential-note"><ShieldCheck size={15} /> Passwords are not retrieved. A newly rotated password appears once and must also be updated on your external server.</div>
            </section>
            <section className="qt-radio-panel qt-radio-handoff-panel"><div className="qt-radio-panel-heading"><div><span className="qt-radio-index">03 / HANDOFF</span><h3>Broadcast setup</h3></div><ExternalLink size={17} /></div><p>Share connection details with the operator after creating the station and DJ login on your external server.</p>
              <dl className="qt-radio-handoff-facts"><div><dt>SERVER TYPE</dt><dd>{server.data?.protocol?.toUpperCase() || 'Configure settings'}</dd></div><div><dt>SERVER HOST</dt><dd>{server.data?.serverHost || 'Not configured'}</dd></div><div><dt>SOURCE PORT</dt><dd>{server.data?.sourcePort || 'Not configured'}</dd></div><div><dt>PLAYER URL</dt><dd>{server.data?.playerBaseUrl || 'Not configured'}</dd></div></dl>
              <div className="qt-radio-unverified"><CircleAlert size={14} /><span>External configuration only. {brandName} does not verify server connectivity or broadcast availability.</span></div>
            </section>
          </div>
          <section className="qt-radio-danger"><div><span className="qt-radio-index">IRREVERSIBLE ACTION</span><strong>Remove this profile</strong><p>Deleting removes this station record and its access settings.</p>{remove.isError && <small role="alert">{errorMessage(remove.error, 'The station could not be deleted. Retry when your connection is available.')}</small>}</div><button type="button" className="qt-radio-button qt-radio-button-danger" onClick={() => setConfirmDelete(true)} disabled={remove.isPending} data-testid="button-radio-delete-station"><Trash2 size={15} /> Delete station</button></section>
        </>}
      </>}

      {section === 'server' && <>
        <div className="qt-radio-page-heading"><div><span className="qt-radio-eyebrow">EXTERNAL SERVER / 03</span><h2>Connection reference</h2><p>Keep the streaming details ready for your broadcaster’s setup. These values do not provision or control a server.</p></div></div>
        {server.isLoading ? <Skeleton rows={4} /> : server.isError ? <QueryFailure title="Server settings unavailable" retry={() => { void server.refetch(); }} /> : <>
          <div className="qt-radio-warning"><CircleAlert size={17} /><div><strong>Reference details, not a live connection check.</strong><p>{brandName} saves these details for handoffs. Your radio server runs independently and its online status is not monitored here.</p></div></div>
          <form className="qt-radio-server-form" onSubmit={submitServer}>
            <div className="qt-radio-panel-heading"><div><span className="qt-radio-index">01 / CONNECTION PROFILE</span><h3>External streaming server</h3></div><span className="qt-radio-external"><ExternalLink size={13} /> EXTERNAL</span></div>
            <Field label="Streaming protocol" required><div className="qt-radio-protocols">
              {(['icecast', 'shoutcast'] as const).map((protocol, index) => <label key={protocol} className={`qt-radio-protocol-choice${serverForm.protocol === protocol ? ' selected' : ''}`}><input type="radio" name="radio-protocol" value={protocol} checked={serverForm.protocol === protocol} onChange={() => setServerForm({ ...serverForm, protocol })} data-testid={`input-radio-protocol-${protocol}`} /><span className="qt-radio-radio-dot" /><span><strong>{protocol === 'icecast' ? 'Icecast' : 'SHOUTcast'}</strong><small>{protocol === 'icecast' ? 'Mount point based streams' : 'Stream ID based setup'}</small></span><i>0{index + 1}</i></label>)}
            </div></Field>
            <div className="qt-radio-fields-pair"><Field label="Server host" required><input required maxLength={255} placeholder="stream.example.net" value={serverForm.serverHost} onChange={event => setServerForm({ ...serverForm, serverHost: event.target.value })} data-testid="input-radio-server-host" /></Field><Field label="Source port" required><input required type="number" min="1" max="65535" placeholder="8000" value={serverForm.sourcePort} onChange={event => setServerForm({ ...serverForm, sourcePort: event.target.value })} data-testid="input-radio-source-port" /></Field></div>
            <Field label="Player base URL" hint="Optional. Enter the listener-facing page or player address."><input type="url" maxLength={500} placeholder="https://listen.example.net" value={serverForm.playerBaseUrl} onChange={event => setServerForm({ ...serverForm, playerBaseUrl: event.target.value })} data-testid="input-radio-player-url" /></Field>
            {saveServer.isError && <div className="qt-radio-inline-error" role="alert"><CircleAlert size={15} />{errorMessage(saveServer.error, 'Server details could not be saved. Please try again.')}</div>}
            {savedServer && <div className="qt-radio-success" role="status"><Check size={15} /> Server reference saved.</div>}
            <div className="qt-radio-form-actions"><span><ShieldCheck size={14} /> Shared only as a broadcaster reference</span><button type="submit" className="qt-radio-button qt-radio-button-primary" disabled={saveServer.isPending}>{saveServer.isPending ? <LoaderCircle className="qt-radio-spin" size={15} /> : <Save size={15} />} {saveServer.isPending ? 'Saving…' : 'Save server details'}</button></div>
          </form>
        </>}
      </>}
    </main>

    {createOpen && <div className="qt-radio-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !secret) setCreateOpen(false); }}>
      <section className="qt-radio-modal" role="dialog" aria-modal="true" aria-labelledby="qt-radio-create-title" data-testid="dialog-radio-create">
        <div className="qt-radio-modal-header"><div><span className="qt-radio-index">NEW PROFILE / 01</span><h2 id="qt-radio-create-title">{secret ? 'Station is ready' : 'Create a station'}</h2></div>{!secret && <button type="button" className="qt-radio-close" aria-label="Close create station" onClick={() => setCreateOpen(false)} data-testid="button-radio-close-create"><X size={18} /></button>}</div>
        {secret ? <><SecretCard secret={secret} server={server.data || null} onDismiss={() => { setCreateOpen(false); setSecret(null); setSection('stations'); }} /><div className="qt-radio-modal-links"><button type="button" className="qt-radio-button qt-radio-button-secondary" onClick={() => { setCreateOpen(false); setSecret(null); setSection('stations'); }} data-testid="button-radio-view-station">View profile <ArrowRight size={15} /></button></div></> : <form className="qt-radio-form" onSubmit={submitCreate}><p className="qt-radio-form-intro">Start with the details your broadcaster will recognize. You can update these anytime.</p><StationFields value={stationForm} onChange={setStationForm} />{create.isError && <div className="qt-radio-inline-error" role="alert"><CircleAlert size={15} />{errorMessage(create.error, 'Station profile could not be created. Please try again.')}</div>}<div className="qt-radio-form-actions"><button type="button" className="qt-radio-button qt-radio-button-secondary" onClick={() => setCreateOpen(false)}>Cancel</button><button type="submit" className="qt-radio-button qt-radio-button-primary" disabled={create.isPending}>{create.isPending ? <LoaderCircle className="qt-radio-spin" size={15} /> : <Plus size={15} />}{create.isPending ? 'Creating profile…' : 'Create profile'}</button></div></form>}
      </section>
    </div>}

    {confirmDelete && activeStation && <div className="qt-radio-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !remove.isPending) setConfirmDelete(false); }}><section className="qt-radio-modal qt-radio-confirm" role="dialog" aria-modal="true" aria-labelledby="qt-radio-delete-title"><div className="qt-radio-modal-header"><div><span className="qt-radio-index">REMOVE PROFILE</span><h2 id="qt-radio-delete-title">Delete {activeStation.stationName}?</h2></div><button type="button" className="qt-radio-close" aria-label="Close delete confirmation" onClick={() => setConfirmDelete(false)}><X size={18} /></button></div><p>This cannot be undone. The station profile and its access settings will be removed from your {brandName} account.</p>{remove.isError && <div className="qt-radio-inline-error" role="alert"><CircleAlert size={15} />{errorMessage(remove.error, 'Station could not be deleted.')}</div>}<div className="qt-radio-form-actions"><button type="button" className="qt-radio-button qt-radio-button-secondary" onClick={() => setConfirmDelete(false)}>Keep profile</button><button type="button" className="qt-radio-button qt-radio-button-danger" onClick={deleteStation} disabled={remove.isPending} data-testid="button-radio-confirm-delete">{remove.isPending ? <LoaderCircle className="qt-radio-spin" size={15} /> : <Trash2 size={15} />}{remove.isPending ? 'Deleting…' : 'Delete station'}</button></div></section></div>}
  </div>;
}

export default RadioStudioPanel;

const errorMessage = (...args: Parameters<typeof errorMessageRaw>): string => brandText(errorMessageRaw(...args));
