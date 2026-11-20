import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useGetCreatorApiAdmin, getGetCreatorApiAdminQueryKey, getGetCreatorApiPortalQueryKey, useUpdateCreatorApiAppStatus } from '@workspace/api-client-react';
import { ArrowLeft, Download, LogIn, Search, ShieldAlert } from 'lucide-react';
import { EmptyState, ErrorState, Pill, SkeletonRows, downloadCsv, errorStatus, errorText, formatDate, formatMoney, statusTone } from './shared';
import './creator-api.css';

type View = 'apps' | 'payments' | 'audit';

export function AdminCreatorApiPage() {
  const qc = useQueryClient();
  const report = useGetCreatorApiAdmin();
  const update = useUpdateCreatorApiAppStatus();
  const [view, setView] = useState<View>('apps');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const d = report.data;
  const appName = useMemo(() => new Map((d?.apps ?? []).map(a => [a.id, a])), [d]);
  const inRange = (iso: string) => {
    const t = Date.parse(iso);
    if (from && t < Date.parse(`${from}T00:00:00`)) return false;
    if (to && t > Date.parse(`${to}T23:59:59.999`)) return false;
    return true;
  };
  const needle = q.trim().toLowerCase();
  const has = (...v: Array<string | null | undefined>) => !needle || v.some(x => x?.toLowerCase().includes(needle));
  const apps = (d?.apps ?? []).filter(a => inRange(a.createdAt) && has(a.name, a.websiteUrl, a.creatorName, a.id));
  const payments = (d?.payments ?? []).filter(p => inRange(p.createdAt) && has(p.reference, p.id, p.status, appName.get(p.appId)?.name, appName.get(p.appId)?.creatorName));
  const audit = (d?.audit ?? []).filter(a => inRange(a.createdAt) && has(a.action, a.appId, appName.get(a.appId)?.name));

  if (report.isLoading) return <div className="ca-root"><SkeletonRows rows={6}/></div>;
  if (report.isError || !d) {
    const s = errorStatus(report.error);
    return <div className="ca-root">{s === 401 || s === 403
      ? <div className="ca-state" data-testid="status-admin-required"><LogIn size={20}/><div><strong>Administrator sign-in required</strong><span>{errorText(report.error, 'Only platform admins can review creator API activity.')}</span></div><Link href="/admin/login" className="button button-brand">Admin sign-in</Link></div>
      : <ErrorState message="Could not load the creator API report." retry={() => report.refetch()}/>}</div>;
  }

  const toggle = (appId: string, enabled: boolean) => {
    setBusy(appId);
    update.mutate({ appId, data: { enabled } }, {
      onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: getGetCreatorApiAdminQueryKey() }), qc.invalidateQueries({ queryKey: getGetCreatorApiPortalQueryKey() })]),
      onSettled: () => setBusy(null),
    });
  };
  const stamp = new Date().toISOString().slice(0, 10);
  const exportCsv = () => {
    if (view === 'apps') downloadCsv(`creator-api-websites-${stamp}.csv`, ['id', 'creator', 'name', 'website', 'webhook', 'enabled', 'created'], apps.map(a => [a.id, a.creatorName, a.name, a.websiteUrl, a.webhookUrl, a.enabled, a.createdAt]));
    else if (view === 'payments') downloadCsv(`creator-api-payments-${stamp}.csv`, ['id', 'website', 'creator', 'environment', 'amount', 'currency', 'method', 'reference', 'status', 'webhook', 'created'], payments.map(p => [p.id, appName.get(p.appId)?.name, appName.get(p.appId)?.creatorName, p.environment, formatMoney(p.amountMinor, p.currency), p.currency, p.method, p.reference, p.status, p.webhookStatus, p.createdAt]));
    else downloadCsv(`creator-api-audit-${stamp}.csv`, ['id', 'website', 'action', 'created'], audit.map(a => [a.id, appName.get(a.appId)?.name ?? a.appId, a.action, a.createdAt]));
  };
  const count = view === 'apps' ? apps.length : view === 'payments' ? payments.length : audit.length;

  return <div className="ca-root" data-testid="page-admin-creator-api">
    <header className="ca-head"><div>
      <Link href="/admin" className="ca-kicker"><ArrowLeft size={11} style={{ display: 'inline', verticalAlign: '-1px' }}/> Administration / Creator API</Link>
      <h1>Creator API oversight</h1><p>Creator-owned websites plus the most recent 500 live and sandbox payments and audit events (not full history). Suspending a website stops all of its keys immediately.</p>
    </div></header>
    <div className="ca-truth" role="note"><ShieldAlert size={20}/><div><strong>Card checkout: {d.cardPaymentsEnabled ? 'available' : 'unavailable'} · Mobile money: {d.livePaymentsEnabled ? 'available' : 'unavailable'}</strong><p>Live card payments use Stripe; live mobile money uses BeSoft. BESOFT IT collects for creator websites; these records do not automatically fund cash-outs. Sandbox never moves money. Pending records are not confirmed collections.</p></div></div>
    <div className="ca-metrics">
      <div className="ca-metric"><span>Websites</span><strong>{d.apps.length}</strong></div>
      <div className="ca-metric"><span>Suspended</span><strong>{d.apps.filter(a => !a.enabled).length}</strong></div>
      <div className="ca-metric"><span>Payments (recent 500)</span><strong>{d.payments.length}</strong></div>
      <div className="ca-metric"><span>Audit (recent 500)</span><strong>{d.audit.length}</strong></div>
    </div>
    <div className="ca-tabs" role="tablist">
      {(['apps', 'payments', 'audit'] as View[]).map(v => <button key={v} role="tab" className="ca-tab" aria-selected={view === v} onClick={() => setView(v)} data-testid={`tab-admin-${v}`}>{v === 'apps' ? 'Websites' : v === 'payments' ? 'Payments' : 'Audit'}</button>)}
    </div>
    <section className="ca-panel">
      <div className="ca-filters">
        <label className="ca-field" style={{ flexBasis: 240 }}>Search<span style={{ position: 'relative' }}><Search size={14} style={{ position: 'absolute', left: 11, top: 14 }}/><input style={{ paddingLeft: 32, width: '100%' }} value={q} onChange={e => setQ(e.target.value)} placeholder="Creator, website, reference…" data-testid="input-admin-search"/></span></label>
        <label className="ca-field">From<input type="date" value={from} onChange={e => setFrom(e.target.value)} data-testid="input-admin-from"/></label>
        <label className="ca-field">To<input type="date" value={to} onChange={e => setTo(e.target.value)} data-testid="input-admin-to"/></label>
        <button className="button button-outline" disabled={!count} onClick={exportCsv} data-testid="button-admin-export"><Download size={14}/>CSV ({count}{view === 'apps' ? '' : ', recent 500 window'})</button>
      </div>
      {update.isError && <p className="ca-inline-error" role="alert">{errorText(update.error, 'Status change failed.')}</p>}
      {!count ? <EmptyState title="Nothing matches" body={q || from || to ? 'Clear the search or widen the date range.' : 'No creator API activity yet.'}/> : <div className="ca-table-wrap"><table className="ca-table">
        {view === 'apps' && <><thead><tr><th>Created</th><th>Creator</th><th>Website</th><th>Status</th><th>Action</th></tr></thead><tbody>{apps.map(a => <tr key={a.id} data-testid={`row-admin-app-${a.id}`}>
          <td>{formatDate(a.createdAt)}</td><td>{a.creatorName ?? '—'}</td><td><strong>{a.name}</strong><div className="ca-mono">{a.websiteUrl}</div></td>
          <td><Pill tone={a.enabled ? 'ok' : 'bad'}>{a.enabled ? 'Enabled' : 'Suspended'}</Pill></td>
          <td><button className="ca-copy" disabled={busy === a.id} onClick={() => toggle(a.id, !a.enabled)} data-testid={`button-toggle-app-${a.id}`}>{busy === a.id ? 'Saving…' : a.enabled ? 'Suspend' : 'Enable'}</button></td>
        </tr>)}</tbody></>}
        {view === 'payments' && <><thead><tr><th>Created</th><th>Website</th><th>Reference</th><th>Method</th><th>Amount</th><th>Status</th><th>Webhook</th></tr></thead><tbody>{payments.map(p => <tr key={p.id} data-testid={`row-admin-payment-${p.id}`}>
          <td>{formatDate(p.createdAt)}</td><td>{appName.get(p.appId)?.name ?? '—'}</td><td className="ca-mono">{p.reference}</td><td>{p.method === 'card' ? 'Card' : 'Mobile money'}</td>
          <td>{formatMoney(p.amountMinor, p.currency)}</td><td><Pill tone={statusTone(p.status)}>{p.status}</Pill></td><td><Pill tone={statusTone(p.webhookStatus)}>{p.webhookStatus}</Pill></td>
        </tr>)}</tbody></>}
        {view === 'audit' && <><thead><tr><th>When</th><th>Website</th><th>Action</th></tr></thead><tbody>{audit.map(a => <tr key={a.id} data-testid={`row-admin-audit-${a.id}`}>
          <td>{formatDate(a.createdAt)}</td><td>{appName.get(a.appId)?.name ?? a.appId}</td><td className="ca-mono">{a.action}</td>
        </tr>)}</tbody></>}
      </table></div>}
    </section>
  </div>;
}
