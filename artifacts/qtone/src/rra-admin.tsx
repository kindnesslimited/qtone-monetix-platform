import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getQtoneRraSettings, getMonetixRraSettings, proposeQtoneRraPolicy, proposeMonetixRraPolicy,
  confirmQtoneRraPolicy, confirmMonetixRraPolicy, getQtoneRraReport, getMonetixRraReport,
  reconcileQtoneRraOrder, reconcileMonetixRraOrder,
  getGetQtoneRraSettingsQueryKey, getGetMonetixRraSettingsQueryKey,
  getGetQtoneRraReportQueryKey, getGetMonetixRraReportQueryKey,
} from '@workspace/api-client-react';
import type { RraPolicy, GetQtoneRraReportParams, RraReportItem, CompanyPolicyChallenge } from '@workspace/api-client-react';
import { ChevronLeft, ChevronRight, Download, LoaderCircle, RefreshCw, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import './rra-admin.css';

const PAGE = 50;
const fmt = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('en-US'));
const when = (s: string | null | undefined) => (s ? new Date(s).toLocaleString() : '—');
const label = (s: string | null | undefined) => (s ? s.replace(/_/g, ' ') : '—');
function errMsg(e: unknown, fallback: string) {
  const m = (e as { data?: { error?: unknown } } | null)?.data?.error;
  return typeof m === 'string' && m.length < 240 ? m : fallback;
}
function rwPhone(v: string): string | null {
  const d = v.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  const m = d.match(/^(?:250)?(7\d{8})$/) ?? d.match(/^0(7\d{8})$/);
  return m ? `250${m[1]}` : null;
}
function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
type Status = NonNullable<GetQtoneRraReportParams['status']>;
const STATUSES: Status[] = ['all', 'alerts', 'paid', 'pending', 'failed', 'review'];

export function AdminRraPanel({ monetix }: { monetix: boolean }) {
  const qc = useQueryClient();
  const api = monetix
    ? { settings: getMonetixRraSettings, propose: proposeMonetixRraPolicy, confirm: confirmMonetixRraPolicy, report: getMonetixRraReport, reconcile: reconcileMonetixRraOrder, sKey: getGetMonetixRraSettingsQueryKey, rKey: getGetMonetixRraReportQueryKey }
    : { settings: getQtoneRraSettings, propose: proposeQtoneRraPolicy, confirm: confirmQtoneRraPolicy, report: getQtoneRraReport, reconcile: reconcileQtoneRraOrder, sKey: getGetQtoneRraSettingsQueryKey, rKey: getGetQtoneRraReportQueryKey };
  const settings = useQuery({ queryKey: api.sKey(), queryFn: () => api.settings() });
  const [draft, setDraft] = useState<RraPolicy | null>(null);
  const [challenge, setChallenge] = useState<CompanyPolicyChallenge | null>(null);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => { if (settings.data && !draft) setDraft(structuredClone(settings.data.config)); }, [settings.data, draft]);

  const propose = useMutation({ mutationFn: (v: { version: number; config: RraPolicy }) => api.propose(v) });
  const confirm = useMutation({ mutationFn: (v: { proposalId: string; code: string }) => api.confirm(v) });

  const [filters, setFilters] = useState({ from: '', to: '', payerPhone: '', status: 'all' as Status });
  const [applied, setApplied] = useState(filters);
  const [offset, setOffset] = useState(0);
  const baseParams: GetQtoneRraReportParams = {
    ...(applied.from ? { from: applied.from } : {}),
    ...(applied.to ? { to: applied.to } : {}),
    ...(applied.payerPhone ? { payerPhone: applied.payerPhone } : {}),
    status: applied.status,
  };
  const params = { ...baseParams, offset };
  const report = useQuery({ queryKey: api.rKey(params), queryFn: () => api.report(params) });
  const reconcile = useMutation({ mutationFn: (id: string) => api.reconcile(id) });
  const [rechecking, setRechecking] = useState('');
  const [exporting, setExporting] = useState(false);

  const bps = draft ? draft.allocationBps.customerCashback + draft.allocationBps.besoft + draft.allocationBps.admin : 0;
  const recipientsOk = draft ? [draft.recipients.besoft, draft.recipients.admin, draft.recipients.main].every(p => /^2507\d{8}$/.test(p)) : false;
  const bandsOk = draft ? draft.bands.length > 0 && draft.bands.every(b => b.min >= 1 && (b.max == null || b.max >= b.min) && b.sharedAmount <= b.serviceCharge) : false;
  const valid = !!draft && bps === 10000 && recipientsOk && bandsOk;

  const setBand = (i: number, k: 'min' | 'max' | 'serviceCharge' | 'sharedAmount', v: string) => setDraft(d => {
    if (!d) return d;
    const bands = d.bands.map((b, n) => n !== i ? b : { ...b, [k]: k === 'max' && v.trim() === '' ? null : Math.max(0, Math.floor(Number(v) || 0)) });
    return { ...d, bands };
  });
  const submitProposal = async () => {
    if (!draft || !settings.data || !valid) return;
    setNotice('');
    try { setChallenge(await propose.mutateAsync({ version: settings.data.version, config: draft })); setCode(''); }
    catch (e) { setNotice(errMsg(e, 'Proposal not created. Settings may have changed; refresh and try again.')); }
  };
  const submitCode = async () => {
    if (!challenge || !/^\d{6}$/.test(code)) return;
    try {
      const next = await confirm.mutateAsync({ proposalId: challenge.proposalId, code });
      qc.setQueryData(api.sKey(), next);
      setDraft(structuredClone(next.config)); setChallenge(null); setCode('');
      setNotice(`RRA policy version ${next.version} approved.`);
    } catch (e) { setNotice(errMsg(e, 'Code not accepted. Check the code or propose again.')); }
  };
  const recheck = async (id: string) => {
    setRechecking(id);
    try { await reconcile.mutateAsync(id); await qc.invalidateQueries({ queryKey: api.rKey() }); }
    catch (e) { setNotice(errMsg(e, 'Recheck failed. No payment was started.')); }
    finally { setRechecking(''); }
  };
  const exportCsv = async () => {
    setExporting(true); setNotice('');
    try {
      const all: RraReportItem[] = [];
      let off = 0;
      for (let i = 0; i < 400; i++) {
        const page = await api.report({ ...baseParams, offset: off });
        all.push(...page.items);
        if (!page.hasMore || !page.items.length) break;
        if (i === 399) throw new Error('More than 20,000 rows. Narrow the date range before exporting.');
        off += page.items.length;
      }
      const head = ['orderId', 'createdAt', 'serviceName', 'payerPhone', 'policyVersion', 'serviceAmount', 'serviceCharge', 'totalAmount', 'customerCashback', 'besoftShare', 'adminShare', 'collectionRemainder', 'paymentStatus', 'deliveryStatus', 'disbursementStatus', 'collectionReference', 'settlementReference', 'paymentConfirmedAt', 'alert', 'transfers'];
      const rows = all.map(r => [r.orderId, r.createdAt, r.serviceName, r.payerPhone, r.policyVersion, r.serviceAmount, r.serviceCharge, r.totalAmount, r.customerCashback, r.besoftShare, r.adminShare, r.collectionRemainder, r.paymentStatus, r.deliveryStatus, r.disbursementStatus, r.collectionReference, r.settlementReference, r.paymentConfirmedAt, r.alert,
        r.transfers.map(t => `${t.beneficiary}:${t.recipientPhone}:${t.amount}:${t.status}:${t.reference ?? ''}:${t.recordedAt ?? ''}:${t.confirmedAt ?? ''}`).join(' | ')]);
      const csv = [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = `${monetix ? 'monetix' : 'qtone'}-rra-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setNotice(`Exported ${all.length} rows.`);
    } catch (e) { setNotice(errMsg(e, 'Export failed. Try again.')); }
    finally { setExporting(false); }
  };
  const s = settings.data;
  const data = report.data;

  return <section className="admin-section admin-report-section rra-admin" id="admin-rra" data-testid="admin-rra">
    <div className="admin-section-heading">
      <div><div className="eyebrow">RRA TAX PAYMENTS · {monetix ? 'MONETIX' : 'QTONE'}</div><h2>RRA service charge & split</h2>
        <p>Bands set the exact service charge and shared amount. Shares go to customer cashback, BeSoft and admin. Changes require an email code.</p></div>
      <button type="button" className="button button-outline small-button" onClick={() => { void settings.refetch(); void report.refetch(); }} data-testid="button-rra-refresh"><RefreshCw size={14}/> Refresh</button>
    </div>
    {settings.isLoading ? <div className="report-state"><LoaderCircle className="spin"/> Loading RRA policy…</div>
      : settings.isError || !s ? <div className="report-state report-error" role="alert">RRA policy could not load. <button className="text-button" onClick={() => void settings.refetch()} data-testid="button-rra-retry-settings">Retry</button></div>
      : <>
        <div className="report-kpis">
          <div className="report-kpi"><span>Version</span><strong className="rra-num" data-testid="text-rra-version">{s.version}</strong></div>
          <div className="report-kpi"><span>Status</span><strong>{s.active ? 'Active' : 'Inactive'}</strong></div>
          <div className="report-kpi"><span>Approved</span><strong style={{ fontSize: 13 }}>{when(s.approvedAt)}</strong></div>
        </div>
        {!s.auditProtectionReady && <div className="rra-warn" role="alert" data-testid="text-rra-audit-warning"><ShieldAlert size={14}/> Audit protection is not ready. Policy changes may be blocked or unrecorded until it is configured.</div>}
        {draft && <>
          <table className="rra-bands" data-testid="table-rra-bands"><thead><tr><th>Min RWF</th><th>Max RWF (blank = no limit)</th><th>Service charge</th><th>Shared amount</th><th/></tr></thead>
            <tbody>{draft.bands.map((b, i) => <tr key={i}>
              <td><input type="number" min={1} value={b.min} onChange={e => setBand(i, 'min', e.target.value)} data-testid={`input-rra-band-min-${i}`}/></td>
              <td><input type="number" min={1} value={b.max ?? ''} onChange={e => setBand(i, 'max', e.target.value)} data-testid={`input-rra-band-max-${i}`}/></td>
              <td><input type="number" min={0} value={b.serviceCharge} onChange={e => setBand(i, 'serviceCharge', e.target.value)} data-testid={`input-rra-band-charge-${i}`}/></td>
              <td><input type="number" min={0} value={b.sharedAmount} onChange={e => setBand(i, 'sharedAmount', e.target.value)} data-testid={`input-rra-band-shared-${i}`}/></td>
              <td><button type="button" className="text-button" disabled={draft.bands.length <= 1} onClick={() => setDraft({ ...draft, bands: draft.bands.filter((_, n) => n !== i) })} data-testid={`button-rra-band-remove-${i}`}>Remove</button></td>
            </tr>)}</tbody></table>
          <button type="button" className="button button-outline small-button" disabled={draft.bands.length >= 30} onClick={() => { const last = draft.bands[draft.bands.length - 1]; setDraft({ ...draft, bands: [...draft.bands, { min: (last?.max ?? last?.min ?? 0) + 1, max: null, serviceCharge: 0, sharedAmount: 0 }] }); }} data-testid="button-rra-band-add">Add band</button>
          <div className="rra-grid">
            {(['customerCashback', 'besoft', 'admin'] as const).map(k => <label key={k}>{k === 'customerCashback' ? 'Cashback bps' : `${k === 'besoft' ? 'BeSoft' : 'Admin'} bps`}
              <input type="number" min={0} max={10000} value={draft.allocationBps[k]} onChange={e => setDraft({ ...draft, allocationBps: { ...draft.allocationBps, [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) } })} data-testid={`input-rra-bps-${k}`}/></label>)}
            <label>Rounding
              <select value={draft.rounding} onChange={e => setDraft({ ...draft, rounding: e.target.value as RraPolicy['rounding'] })} data-testid="select-rra-rounding">
                <option value="admin_extra">Admin gets extra</option><option value="besoft_extra">BeSoft gets extra</option><option value="collection_remainder">Keep as collection remainder</option>
              </select></label>
            {(['besoft', 'admin', 'main'] as const).map(k => <label key={k}>{k === 'main' ? 'Main' : k === 'besoft' ? 'BeSoft' : 'Admin'} recipient
              <input type="tel" value={draft.recipients[k]} onChange={e => setDraft({ ...draft, recipients: { ...draft.recipients, [k]: rwPhone(e.target.value) ?? e.target.value.trim() } })} placeholder="2507…" data-testid={`input-rra-recipient-${k}`}/></label>)}
          </div>
          {bps !== 10000 && <div className="rra-warn rra-bad" role="alert">Shares total {fmt(bps)} bps. They must total 10,000.</div>}
          {!recipientsOk && <div className="rra-warn rra-bad" role="alert">Recipients must be 2507 followed by 8 digits.</div>}
          {!bandsOk && <div className="rra-warn rra-bad" role="alert">Each band needs max at least min, and shared amount no more than the service charge.</div>}
          {!challenge ? <div className="rra-row-actions">
            <button type="button" className="button button-outline small-button" onClick={() => setDraft(structuredClone(s.config))} data-testid="button-rra-reset">Reset</button>
            <button type="button" className="button button-gold small-button" disabled={!valid || propose.isPending} onClick={() => void submitProposal()} data-testid="button-rra-propose">{propose.isPending ? 'Sending code…' : 'Propose & send code'}</button>
          </div> : <div className="rra-ok" role="status">Code sent to {challenge.maskedEmail}. Expires {new Date(challenge.expiresAt).toLocaleTimeString()}.
            <div className="rra-row-actions" style={{ marginTop: 8 }}>
              <input className="rra-ref" inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="6-digit code" style={{ minHeight: 36, padding: '0 8px' }} data-testid="input-rra-code"/>
              <button type="button" className="button button-gold small-button" disabled={code.length !== 6 || confirm.isPending} onClick={() => void submitCode()} data-testid="button-rra-confirm">{confirm.isPending ? 'Checking…' : 'Confirm policy'}</button>
              <button type="button" className="button button-outline small-button" onClick={() => setChallenge(null)} data-testid="button-rra-cancel-proposal">Cancel</button>
            </div></div>}
        </>}
        <details><summary>Policy history · {s.history.length}</summary>
          {s.history.length ? <div className="report-table-wrap"><table className="report-table"><thead><tr><th>When</th><th>Action</th><th>By</th><th>Details</th></tr></thead>
            <tbody>{s.history.map(h => <tr key={h.id}><td>{when(h.createdAt)}</td><td>{label(h.action)}</td><td className="rra-ref">{h.actorId}</td><td className="rra-ref">{JSON.stringify(h.details).slice(0, 240)}</td></tr>)}</tbody></table></div>
            : <div className="report-state">No changes recorded yet.</div>}
        </details>
      </>}
    {notice && <p className="report-footnote" role="status" data-testid="text-rra-notice">{notice}</p>}

    <form className="report-filters" onSubmit={e => { e.preventDefault(); const p = filters.payerPhone.trim(); setApplied({ ...filters, payerPhone: p ? (rwPhone(p) ?? p) : '' }); setOffset(0); }}>
      <label className="field"><span>From</span><input type="date" value={filters.from} onChange={e => setFilters({ ...filters, from: e.target.value })} data-testid="input-rra-from"/></label>
      <label className="field"><span>To</span><input type="date" value={filters.to} onChange={e => setFilters({ ...filters, to: e.target.value })} data-testid="input-rra-to"/></label>
      <label className="report-search"><span>Payer phone</span><div><Search size={15}/><input value={filters.payerPhone} maxLength={24} onChange={e => setFilters({ ...filters, payerPhone: e.target.value })} placeholder="078…" data-testid="input-rra-payer"/></div></label>
      <label className="field"><span>Status</span><select value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value as Status })} data-testid="select-rra-status">{STATUSES.map(st => <option key={st} value={st}>{label(st)}</option>)}</select></label>
      <button type="submit" className="button button-gold report-apply" data-testid="button-rra-apply">Apply</button>
      <button type="button" className="button button-outline report-apply" disabled={exporting} onClick={() => void exportCsv()} data-testid="button-rra-export"><Download size={14}/> {exporting ? 'Exporting…' : 'CSV (all pages)'}</button>
    </form>
    {report.isLoading ? <div className="report-state"><LoaderCircle className="spin"/> Loading RRA payments…</div>
      : report.isError || !data ? <div className="report-state report-error" role="alert">RRA report could not load. <button className="text-button" onClick={() => void report.refetch()} data-testid="button-rra-retry-report">Retry</button></div>
      : <>
        {data.items.length ? <div className="report-table-wrap"><table className="report-table"><thead><tr><th>Date / order</th><th>Payer</th><th>Amounts RWF</th><th>Split RWF</th><th>Status</th><th>References & transfers</th><th/></tr></thead>
          <tbody>{data.items.map(r => <tr key={r.orderId} data-testid={`row-rra-${r.orderId}`}>
            <td><strong>{when(r.createdAt)}</strong><small className="rra-ref">{r.orderId}</small><small>{r.serviceName} · v{r.policyVersion}</small>{r.alert && <div className="rra-alert-cell">{r.alert}</div>}</td>
            <td className="rra-ref">{r.payerPhone}</td>
            <td><strong>{fmt(r.totalAmount)}</strong><small>tax {fmt(r.serviceAmount)} + charge {fmt(r.serviceCharge)}</small></td>
            <td><small>Cashback {fmt(r.customerCashback)}</small><small>BeSoft {fmt(r.besoftShare)}</small><small>Admin {fmt(r.adminShare)}</small><small>Remainder {fmt(r.collectionRemainder)}</small></td>
            <td><span className="rra-pill">Pay: {label(r.paymentStatus)}</span><small>Delivery: {label(r.deliveryStatus)}</small><small>Disbursement: {label(r.disbursementStatus)}</small><small>Confirmed {when(r.paymentConfirmedAt)}</small></td>
            <td><small className="rra-ref">Collection {r.collectionReference ?? '—'}</small><small className="rra-ref">Settlement {r.settlementReference ?? '—'}</small>
              {r.transfers.length > 0 && <ul className="rra-transfers">{r.transfers.map((t, i) => <li key={i}><strong>{t.beneficiary}</strong><span className="rra-ref">{t.recipientPhone}</span><span>{fmt(t.amount)}</span><span className="rra-pill">{label(t.status)}</span><span className="rra-ref">{t.reference ?? 'no ref'}</span><span>{when(t.recordedAt)} / {when(t.confirmedAt)}</span></li>)}</ul>}</td>
            <td><button type="button" className="button button-outline small-button" disabled={!!rechecking} onClick={() => void recheck(r.orderId)} title="Looks up the existing payment only; never starts a new charge" data-testid={`button-rra-recheck-${r.orderId}`}>{rechecking === r.orderId ? <LoaderCircle className="spin" size={13}/> : <RefreshCw size={13}/>} Recheck</button></td>
          </tr>)}</tbody></table></div>
          : <div className="report-state"><ShieldCheck size={19}/><strong>No RRA payments match.</strong><span>Change the dates, phone or status.</span></div>}
        <div className="report-pagination"><span>Rows {data.items.length ? `${data.offset + 1}–${data.offset + data.items.length}` : '0'} of {fmt(data.totalCount)}</span><div>
          <button type="button" className="button button-outline small-button" disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - PAGE))} data-testid="button-rra-newer"><ChevronLeft size={15}/> Newer</button>
          <button type="button" className="button button-outline small-button" disabled={!data.hasMore} onClick={() => setOffset(o => o + data.items.length)} data-testid="button-rra-older">Older <ChevronRight size={15}/></button>
        </div></div>
      </>}
  </section>;
}
