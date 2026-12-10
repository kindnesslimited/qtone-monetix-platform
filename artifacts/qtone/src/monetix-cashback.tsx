import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetMonetixCashbackSettings, getGetMonetixCashbackSettingsQueryKey,
  getGetMonetixCashbackOptionsQueryKey,
  useProposeMonetixCashbackRates, useConfirmMonetixCashbackRates,
  useGetMonetixCashbackReport, getGetMonetixCashbackReportQueryKey,
  useGetMonetixCashbackDetail, getGetMonetixCashbackDetailQueryKey,
  useReconcileMonetixCashbackOrder, exportMonetixCashbackReport,
} from '@workspace/api-client-react';
import type { GetMonetixCashbackReportParams, GetMonetixCashbackReportStatus, MonetixCashbackApprovalChallenge, MonetixCashbackTransaction } from '@workspace/api-client-react';
import { AlertTriangle, ChevronLeft, ChevronRight, Download, History, LoaderCircle, Percent, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import './monetix-cashback.css';

const UTILITIES = [
  ['airtime', 'Airtime'], ['ers', 'Bundles (ERS)'], ['paytv', 'Pay TV'], ['rra', 'RRA tax'], ['cashinout', 'Cash in/out'], ['electricity', 'Electricity'],
] as const;
const PAGE = 50;
const fmt = (n: number) => n.toLocaleString('en-US');
const when = (s: string | null | undefined) => (s ? new Date(s).toLocaleString() : '-');
const pct = (bps: number) => `${(bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
const toPctText = (bps: number) => String(bps / 100);
function pctToBps(v: string): number | null {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v.trim())) return null;
  const bps = Math.round(Number(v) * 100);
  return bps >= 0 && bps <= 10000 ? bps : null;
}
const short = (id: string) => id.slice(0, 8).toUpperCase();
function errMsg(e: unknown, fallback: string): string {
  const x = e as { data?: { error?: unknown; message?: unknown } } | null;
  const m = x?.data?.error ?? x?.data?.message;
  return typeof m === 'string' && m.length < 240 ? m : fallback;
}
function tone(s: string): string {
  const v = s.toLowerCase();
  if (/fail|reject|error|revers|cancel/.test(v)) return 'bad';
  if (/paid|succe|deliver|complete|confirm|collected/.test(v)) return 'ok';
  if (/review|ambig|unknown|alert/.test(v)) return 'warn';
  return 'wait';
}
function Pill({ value, testId }: { value: string; testId?: string }) {
  return <span className={`cbk-pill cbk-${tone(value)}`} data-testid={testId}>{value.replace(/_/g, ' ')}</span>;
}
function useFlash() {
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => { if (!msg) return; const t = window.setTimeout(() => setMsg(null), 7000); return () => window.clearTimeout(t); }, [msg]);
  return [msg, setMsg] as const;
}

function RatePanel() {
  const qc = useQueryClient();
  const settings = useGetMonetixCashbackSettings({ query: { queryKey: getGetMonetixCashbackSettingsQueryKey() } });
  const propose = useProposeMonetixCashbackRates();
  const confirm = useConfirmMonetixCashbackRates();
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [challenge, setChallenge] = useState<MonetixCashbackApprovalChallenge | null>(null);
  const [code, setCode] = useState('');
  const [flash, setFlash] = useFlash();
  const s = settings.data;
  const current = (k: string) => s ? (s.rates[k] ?? s.defaultBps) : 0;
  const values = draft ?? (s ? Object.fromEntries(UTILITIES.map(([k]) => [k, toPctText(current(k))])) : {});
  const parsedOrNull = Object.fromEntries(UTILITIES.map(([k]) => [k, pctToBps(values[k] ?? '')]));
  const valid = UTILITIES.every(([k]) => parsedOrNull[k] != null);
  const parsed = Object.fromEntries(UTILITIES.map(([k]) => [k, parsedOrNull[k] ?? -1])) as Record<string, number>;
  const changed = !!s && UTILITIES.some(([k]) => parsed[k] !== current(k));
  const expired = challenge ? Date.parse(challenge.expiresAt) < Date.now() : false;

  const send = async () => {
    if (!s || !valid || !changed || propose.isPending) return;
    try {
      setChallenge(await propose.mutateAsync({ data: { version: s.version, rates: parsed } }));
      setCode('');
    } catch (e) { setFlash({ text: errMsg(e, 'Proposal refused. Rates may have changed; refresh and review.'), bad: true }); void settings.refetch(); }
  };
  const approve = async () => {
    if (!challenge || !/^\d{6}$/.test(code) || confirm.isPending) return;
    try {
      const p = await confirm.mutateAsync({ data: { proposalId: challenge.proposalId, code } });
      setChallenge(null); setDraft(null); setCode('');
      setFlash({ text: `Rates v${p.version} active. New orders only.` });
    } catch (e) { setFlash({ text: errMsg(e, 'Code not accepted or expired. Nothing changed.'), bad: true }); }
    finally {
      await Promise.all([
        qc.invalidateQueries({ queryKey: getGetMonetixCashbackSettingsQueryKey() }),
        qc.invalidateQueries({ queryKey: getGetMonetixCashbackOptionsQueryKey() }),
      ]);
    }
  };

  return <div className="cbk-block" data-testid="panel-cashback-rates">
    <div className="cbk-block-head"><strong><Percent size={14}/> Rates {s && <small>v{s.version} · default {pct(s.defaultBps)} · {s.mobileMoneyOnly ? 'Mobile Money only' : 'all methods'}</small>}</strong>
      {draft && !challenge && <button type="button" className="text-button" onClick={() => setDraft(null)} data-testid="button-cashback-reset-draft">Discard edits</button>}</div>
    {settings.isLoading ? <div className="cbk-skel-row">{UTILITIES.map(([k]) => <div key={k} className="cbk-skel"/>)}</div>
      : settings.isError || !s ? <div className="report-state report-error" role="alert">Rates unavailable. <button className="text-button" onClick={() => void settings.refetch()} data-testid="button-retry-cashback-settings">Retry</button></div>
      : <>
        <div className="cbk-rates">
          {UTILITIES.map(([k, name]) => {
            const v = parsed[k]; const ok = v >= 0; const diff = ok && v !== current(k);
            return <label key={k} className={`cbk-rate${diff ? ' cbk-rate-diff' : ''}`}>
              <span>{name}</span>
              <div><input type="number" inputMode="decimal" min={0} max={100} step={0.01} value={values[k] ?? ''} disabled={!!challenge}
                onChange={e => setDraft({ ...values, [k]: e.target.value })} data-testid={`input-cashback-bps-${k}`}/><em>%</em></div>
              <small>{ok ? `${v} bps${v === 10000 ? ' · business 0' : v === 0 ? ' · no reward' : ''}` : '0–100, max 2 decimals'}{diff ? ` · was ${pct(current(k))}` : ''}</small>
            </label>;
          })}
        </div>
        {!challenge ? <div className="cbk-row">
          <p className="cbk-note">Enter percent: 2 = 2%. 0–100, up to 2 decimals. Reward + business credit = collection. Changes need emailed single-use approval.</p>
          <button type="button" className="button button-gold small-button" disabled={!valid || !changed || propose.isPending} onClick={() => void send()} data-testid="button-cashback-propose">
            {propose.isPending ? <LoaderCircle className="spin" size={14}/> : <ShieldCheck size={14}/>} Request approval code</button>
        </div> : <div className="cbk-approve" role="alertdialog" aria-label="Approve rate change">
          <p>Code sent to <strong data-testid="text-cashback-masked-email">{challenge.maskedEmail}</strong> · expires {new Date(challenge.expiresAt).toLocaleTimeString()}{expired ? ' · expired' : ''}</p>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} placeholder="6-digit code" onChange={e => setCode(e.target.value.replace(/\D/g, ''))} data-testid="input-cashback-code"/>
          <button type="button" className="button button-outline small-button" onClick={() => { setChallenge(null); setCode(''); }} disabled={confirm.isPending} data-testid="button-cashback-cancel-approval">Back</button>
          {expired ? <button type="button" className="button button-gold small-button" onClick={() => void send()} disabled={propose.isPending} data-testid="button-cashback-new-code">New code</button>
            : <button type="button" className="button button-gold small-button" disabled={code.length !== 6 || confirm.isPending} onClick={() => void approve()} data-testid="button-cashback-confirm">{confirm.isPending ? <LoaderCircle className="spin" size={14}/> : null} Approve rates</button>}
        </div>}
        <details className="ejz-history">
          <summary data-testid="summary-cashback-history"><History size={13}/> Rate history · {s.history.length}</summary>
          {s.history.length ? <div className="report-table-wrap"><table className="report-table cbk-table"><thead><tr><th>Ver</th>{UTILITIES.map(([k]) => <th key={k}>{k}</th>)}<th>Actor</th><th>Notice</th><th>When</th></tr></thead>
            <tbody>{s.history.map(h => <tr key={h.version} data-testid={`row-cashback-history-${h.version}`}><td>v{h.version}</td>{UTILITIES.map(([k]) => <td key={k}>{h.rates[k] != null ? pct(h.rates[k]) : '-'}</td>)}<td><small>{h.actorId}</small></td><td><Pill value={h.notificationStatus}/></td><td>{when(h.createdAt)}</td></tr>)}</tbody></table></div>
            : <div className="report-state">No rate changes yet.</div>}
        </details>
      </>}
    {flash && <p className={`cbk-flash${flash.bad ? ' cbk-flash-bad' : ''}`} role="status" data-testid="status-cashback-rates">{flash.text}</p>}
  </div>;
}

function Detail({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useGetMonetixCashbackDetail(orderId, { query: { enabled: !!orderId, queryKey: getGetMonetixCashbackDetailQueryKey(orderId) } });
  const check = useReconcileMonetixCashbackOrder();
  const [flash, setFlash] = useFlash();
  const run = async () => {
    if (check.isPending) return;
    try {
      const d = await check.mutateAsync({ orderId });
      qc.setQueryData(getGetMonetixCashbackDetailQueryKey(orderId), d);
      void qc.invalidateQueries({ queryKey: getGetMonetixCashbackReportQueryKey() });
      setFlash({ text: `Checked. Payment ${d.transaction.paymentStatus.replace(/_/g, ' ')} · payout ${d.transaction.disbursementStatus.replace(/_/g, ' ')}.` });
    } catch (e) { setFlash({ text: errMsg(e, 'Provider check failed. Nothing moved. Try later.'), bad: true }); }
  };
  const t = detail.data?.transaction;
  return <div className="cbk-detail" data-testid={`panel-cashback-detail-${orderId}`}>
    <div className="cbk-block-head"><strong>Order {short(orderId)}</strong>
      <div className="cbk-row-tight">
        <button type="button" className="button button-outline small-button" onClick={() => void run()} disabled={check.isPending || !t} data-testid="button-cashback-check-original">
          {check.isPending ? <LoaderCircle className="spin" size={14}/> : <RefreshCw size={14}/>} Check original payment</button>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close" data-testid="button-cashback-detail-close"><X size={15}/></button>
      </div></div>
    <p className="cbk-note">Read-only provider lookup. It never debits or re-sends. Provider-confirmed disbursement is not independent proof of the recipient wallet balance.</p>
    {flash && <p className={`cbk-flash${flash.bad ? ' cbk-flash-bad' : ''}`} role="status" data-testid="status-cashback-check">{flash.text}</p>}
    {detail.isLoading ? <><div className="cbk-skel"/><div className="cbk-skel"/></>
      : detail.isError || !t ? <div className="report-state report-error" role="alert">Detail unavailable. <button className="text-button" onClick={() => void detail.refetch()}>Retry</button></div>
      : <>
        {t.alert && <div className="cbk-alert" role="alert"><AlertTriangle size={14}/> {t.alert}</div>}
        <dl className="cbk-kv">
          <div><dt>Service</dt><dd>{t.serviceName} · {t.utility}</dd></div>
          <div><dt>Charged once</dt><dd>{fmt(t.amount)} RWF</dd></div>
          <div><dt>Collection</dt><dd>{fmt(t.collectionAmount)} RWF = {fmt(t.cashbackAmount)} reward + {fmt(t.collectionAmount - t.cashbackAmount)} business</dd></div>
          <div><dt>Rate</dt><dd>{pct(t.rateBps)}{t.utility === 'rra' ? ' of RRA shared amount' : ''} · policy v{t.policyVersion}</dd></div>
          <div><dt>Payment</dt><dd><Pill value={t.paymentStatus}/></dd></div>
          <div><dt>Supplier delivery</dt><dd><Pill value={t.deliveryStatus}/></dd></div>
          <div><dt>Payout</dt><dd><Pill value={t.disbursementStatus}/></dd></div>
          <div><dt>Provider disbursement</dt><dd>{t.providerDisbursementConfirmed ? 'Confirmed by separate provider check' : 'Not confirmed'} · {t.providerReference ?? '-'}</dd></div>
          <div><dt>Destination</dt><dd>{t.destination} · {t.fundingMode.replace(/_/g, ' ')}</dd></div>
          <div><dt>Payer / recipient</dt><dd>{t.payerPhone} / {t.recipientPhone}</dd></div>
          <div><dt>Collection phone</dt><dd>{t.collectionPhone}</dd></div>
          <div><dt>Collection ID / ref</dt><dd className="cbk-mono">{t.collectionId ?? '-'} / {t.collectionReference ?? '-'}</dd></div>
          <div><dt>Provider status / wallet reference</dt><dd className="cbk-mono">{t.providerStatus ?? '-'} / {t.networkReference ?? 'not independently verified'}</dd></div>
          <div><dt>Created</dt><dd>{when(t.createdAt)}</dd></div>
          <div><dt>Paid / confirmed</dt><dd>{when(t.paymentConfirmedAt)} / {when(t.confirmedAt)}</dd></div>
          <div><dt>Last / next check</dt><dd>{when(t.lastCheckedAt)} / {when(t.nextCheckAt)} · {t.checkAttempts} tries</dd></div>
          <div><dt>Order ID</dt><dd className="cbk-mono">{t.orderId}</dd></div>
        </dl>
        <h4>Transfers</h4>
        {t.transfers.length ? <div className="report-table-wrap"><table className="report-table cbk-table"><thead><tr><th>Beneficiary</th><th>Recipient</th><th>Amount</th><th>State</th><th>Transfer / ref / network</th></tr></thead>
          <tbody>{t.transfers.map((x, i) => <tr key={x.transferId ?? i}><td>{x.beneficiary}</td><td>{x.recipient}</td><td>{fmt(x.amount)}</td><td><Pill value={x.state}/></td><td className="cbk-mono">Transfer ID {x.transferId ?? '-'} · Provider ref {x.providerReference ?? '-'} · Wallet ref {x.networkReference ?? 'not independently verified'}</td></tr>)}</tbody></table></div>
          : <div className="report-state">No transfers yet.</div>}
        <h4>Events · {detail.data?.events.length ?? 0}</h4>
        {detail.data?.events.length ? <ol className="cbk-events">{detail.data.events.map(ev => <li key={ev.id}><time>{when(ev.createdAt)}</time><Pill value={ev.paymentStatus}/><Pill value={ev.disbursementStatus}/></li>)}</ol>
          : <div className="report-state">No events recorded.</div>}
      </>}
  </div>;
}

export function AdminMonetixCashback() {
  const qc = useQueryClient();
  const [form, setForm] = useState({ utility: '', status: 'all' as GetMonetixCashbackReportStatus, from: '', to: '', payerPhone: '' });
  const [applied, setApplied] = useState(form);
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState('');
  const [exporting, setExporting] = useState(false);
  const [flash, setFlash] = useFlash();
  const filters = {
    ...(applied.utility ? { utility: applied.utility } : {}), status: applied.status,
    ...(applied.from ? { from: applied.from } : {}), ...(applied.to ? { to: applied.to } : {}),
    ...(applied.payerPhone.trim() ? { payerPhone: applied.payerPhone.trim() } : {}),
  };
  const params: GetMonetixCashbackReportParams = { ...filters, offset };
  const report = useGetMonetixCashbackReport(params, { query: { queryKey: getGetMonetixCashbackReportQueryKey(params), staleTime: 15_000, refetchInterval: 30_000 } });
  const d = report.data;
  const apply = (ev: React.FormEvent) => { ev.preventDefault(); setApplied(form); setOffset(0); setOpen(''); };
  const doExport = async () => {
    setExporting(true);
    try {
      const csv = await exportMonetixCashbackReport(filters);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a'); a.href = url; a.download = `monetise-cashback-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      URL.revokeObjectURL(url);
      setFlash({ text: 'CSV exported for the full filter.' });
    } catch (e) { setFlash({ text: errMsg(e, 'Export failed. Try again.'), bad: true }); }
    finally { setExporting(false); }
  };
  const row = (t: MonetixCashbackTransaction) => <tr key={t.orderId} className={t.alert ? 'cbk-row-alert' : ''} data-testid={`row-cashback-${t.orderId}`}>
    <td><button type="button" className="text-button" onClick={() => setOpen(o => o === t.orderId ? '' : t.orderId)} data-testid={`button-cashback-open-${t.orderId}`}>{short(t.orderId)}</button><small>{when(t.createdAt)}</small></td>
    <td>{t.serviceName}<small>{t.utility} · {pct(t.rateBps)}{t.utility === 'rra' ? ' of shared amount' : ''} v{t.policyVersion}</small></td>
    <td>{t.payerPhone}<small>to {t.recipientPhone}</small></td>
    <td className="cbk-num"><strong>{fmt(t.amount)}</strong><small>coll {fmt(t.collectionAmount)}</small></td>
    <td className="cbk-num"><strong>{fmt(t.cashbackAmount)}</strong><small>{t.destination}</small></td>
    <td><Pill value={t.paymentStatus}/><small className="cbk-mono">Debit ID {t.collectionId ?? 'pending'}</small><small className="cbk-mono">Debit ref {t.collectionReference ?? 'pending'}</small></td>
    <td><Pill value={t.deliveryStatus}/></td>
    <td><Pill value={t.disbursementStatus}/><details><summary>{t.transfers.length} transfer{t.transfers.length === 1 ? '' : 's'}</summary>
      {t.transfers.map((transfer, index) => <small key={`${transfer.transferId ?? 'transfer'}-${index}`}>
        {transfer.beneficiary} · ID {transfer.transferId ?? 'pending'} · provider ref {transfer.providerReference ?? 'pending'} · {transfer.providerDisbursementConfirmed ? 'provider confirmed' : 'not provider-confirmed'} · wallet ref {transfer.networkReference ?? 'not independently verified'}
      </small>)}
    </details></td>
    <td>{t.alert ? <span className="cbk-alert-text"><AlertTriangle size={12}/> {t.alert}</span> : <small>Checked {when(t.lastCheckedAt)}</small>}</td>
  </tr>;

  return <section className="admin-section admin-report-section cbk" id="admin-cashback" data-testid="admin-cashback">
    <div className="admin-section-heading">
      <div><div className="eyebrow">MOBILE MONEY REWARDS</div><h2>Cashback rates & reconciliation</h2>
        <p>Payer debited once. Reward + business credit = collection. Payment, supplier delivery and payout tracked separately.</p></div>
      <div className="cbk-row-tight">
        <button type="button" className="button button-outline small-button" onClick={() => void qc.invalidateQueries({ queryKey: getGetMonetixCashbackReportQueryKey() })} disabled={report.isFetching} data-testid="button-cashback-refresh"><RefreshCw size={14}/> Refresh</button>
        <button type="button" className="button button-gold small-button" onClick={() => void doExport()} disabled={exporting} data-testid="button-cashback-export">{exporting ? <LoaderCircle className="spin" size={14}/> : <Download size={14}/>} CSV</button>
      </div>
    </div>
    <RatePanel/>
    <form className="cbk-filters" onSubmit={apply}>
      <label><span>Utility</span><select value={form.utility} onChange={e => setForm({ ...form, utility: e.target.value })} data-testid="select-cashback-utility"><option value="">All</option>{UTILITIES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <label><span>Status</span><select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as GetMonetixCashbackReportStatus })} data-testid="select-cashback-status">
        {(['all', 'alerts', 'paid', 'pending', 'failed'] as const).map(s => <option key={s} value={s}>{s === 'paid' ? 'wallet verified' : s}</option>)}</select></label>
      <label><span>From</span><input type="date" value={form.from} onChange={e => setForm({ ...form, from: e.target.value })} data-testid="input-cashback-from"/></label>
      <label><span>To</span><input type="date" value={form.to} onChange={e => setForm({ ...form, to: e.target.value })} data-testid="input-cashback-to"/></label>
      <label className="cbk-grow"><span>Payer phone</span><div className="cbk-search"><Search size={14}/><input value={form.payerPhone} maxLength={24} placeholder="2507…" onChange={e => setForm({ ...form, payerPhone: e.target.value })} data-testid="input-cashback-payer"/></div></label>
      <button type="submit" className="button button-gold small-button" data-testid="button-cashback-apply">Apply</button>
    </form>
    {flash && <p className={`cbk-flash${flash.bad ? ' cbk-flash-bad' : ''}`} role="status" data-testid="status-cashback-export">{flash.text}</p>}
    <div className="cbk-kpis" data-testid="kpis-cashback">
       {[['Orders', d?.totalCount], ['Charged RWF', d?.chargedAmount], ['Reward due', d?.cashbackDue], ['Wallet verified', d?.cashbackPaid], ['Not wallet-verified', d?.cashbackOutstanding], ['Alerts', d?.alertCount]].map(([k, v]) =>
        <div key={k as string} className={k === 'Alerts' && (v as number) > 0 ? 'cbk-kpi-alert' : ''}><span>{k}</span><strong>{v == null ? (report.isLoading ? '…' : '-') : fmt(v as number)}</strong></div>)}
    </div>
    {d && d.alertCount > 0 && applied.status !== 'alerts' && <button type="button" className="cbk-alert cbk-alert-btn" onClick={() => { const n = { ...form, status: 'alerts' as const }; setForm(n); setApplied(n); setOffset(0); }} data-testid="button-cashback-show-alerts">
      <AlertTriangle size={14}/> {fmt(d.alertCount)} failed, pending or ambiguous credits. Show alerts</button>}
    {open && <Detail key={open} orderId={open} onClose={() => setOpen('')}/>}
    {report.isLoading ? <div>{Array.from({ length: 5 }, (_, i) => <div key={i} className="cbk-skel"/>)}</div>
      : report.isError || !d ? <div className="report-state report-error" role="alert">Report unavailable. <button className="text-button" onClick={() => void report.refetch()} data-testid="button-retry-cashback-report">Retry</button></div>
      : d.items.length ? <div className="report-table-wrap"><table className="report-table cbk-table"><thead><tr><th>Order</th><th>Service</th><th>Payer</th><th>Charged</th><th>Reward</th><th>Payment</th><th>Delivery</th><th>Payout</th><th>Alert</th></tr></thead>
        <tbody>{d.items.map(row)}</tbody></table></div>
      : <div className="report-state"><ShieldCheck size={19}/><strong>No orders match.</strong><span>Widen dates or clear filters.</span></div>}
    {d && <div className="report-pagination"><span>Rows {d.items.length ? `${d.offset + 1}–${d.offset + d.items.length} of ${fmt(d.totalCount)}` : '0'}</span><div>
      <button type="button" className="button button-outline small-button" disabled={offset === 0 || report.isFetching} onClick={() => setOffset(o => Math.max(0, o - PAGE))} data-testid="button-cashback-newer"><ChevronLeft size={15}/> Newer</button>
      <button type="button" className="button button-outline small-button" disabled={!d.hasMore || report.isFetching} onClick={() => setOffset(o => o + PAGE)} data-testid="button-cashback-older">Older <ChevronRight size={15}/></button>
    </div></div>}
  </section>;
}
