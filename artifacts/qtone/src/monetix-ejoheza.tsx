import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetMonetixEjohezaOptionsQueryKey,
  useGetMonetixAdminEjohezaOptions, getGetMonetixAdminEjohezaOptionsQueryKey,
  useUpdateMonetixEjohezaSettings,
  useGetMonetixEjohezaSettingsHistory, getGetMonetixEjohezaSettingsHistoryQueryKey,
  useGetMonetixAdminEjohezaReport, getGetMonetixAdminEjohezaReportQueryKey,
  useRequestMonetixEjohezaReportCode, useVerifyMonetixEjohezaReportCode,
  useGetMonetixEjohezaReport, getGetMonetixEjohezaReportQueryKey,
} from '@workspace/api-client-react';
import type { MonetixEjohezaReport } from '@workspace/api-client-react';
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3, History, LoaderCircle, PiggyBank, RefreshCw, Search, ShieldCheck, Users } from 'lucide-react';

const fmt = (n: number) => n.toLocaleString('en-US');
const when = (s: string | null | undefined) => (s ? new Date(s).toLocaleString() : '-');
function errMsg(e: unknown, fallback: string): string {
  const x = e as { data?: { error?: unknown; message?: unknown } } | null;
  const m = x?.data?.error ?? x?.data?.message;
  return typeof m === 'string' && m.length < 240 ? m : fallback;
}
function rwPhone(v: string): string | null {
  const d = v.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  const m = d.match(/^(?:250)?(7[89]\d{7})$/) ?? d.match(/^0(7[89]\d{7})$/);
  return m ? `250${m[1]}` : null;
}
const statusLabel: Record<string, string> = { pending: 'Pending', collected: 'Collected', failed: 'Failed', review: 'Needs review' };

const PAGE = 50;
const SAVINGS_NOTE = 'Savings in Ejoheza. Check Ejoheza for your official balance.';

function ReportItems({ report, showPayer }: { report: MonetixEjohezaReport; showPayer?: boolean }) {
  if (!report.items.length) return <div className="ejz-empty"><PiggyBank size={18}/><strong>No Savings in Ejoheza yet.</strong><span>Mobile Money purchases you directed to savings appear here.</span></div>;
  return <ul className="ejz-list" data-testid="list-ejoheza-items">
    {report.items.map(item => <li key={item.orderId} data-testid={`row-ejoheza-${item.orderId}`}>
      <div><strong>{fmt(item.amount)} RWF</strong><span className={`ejz-status ejz-${item.status}`}>{statusLabel[item.status] ?? item.status}</span></div>
      <small>{when(item.createdAt)}{item.confirmedAt ? ` · confirmed ${when(item.confirmedAt)}` : ''}</small>
      <small>{showPayer ? `Payer ${item.payerPhone}${item.customerName ? ` · ${item.customerName}` : ''} · ` : ''}Savings in Ejoheza</small>
      <small>Debit ID {item.collectionId ?? 'pending'} · debit ref {item.collectionReference ?? item.mobileMoneyReference ?? 'pending'}</small>
      {item.transfers.map((transfer, index) => <small key={`${transfer.transferId ?? 'credit'}-${index}`}>
        Credit {transfer.beneficiary} · transfer ID {transfer.transferId ?? 'pending'} · provider ref {transfer.reference ?? 'pending'} · Mobile Money ID {transfer.networkReference ?? 'pending'}
        {showPayer && transfer.recipient ? ` · To ${transfer.recipient}` : ''}
      </small>)}
      <small>Order {item.orderId.slice(0, 8).toUpperCase()}</small>
    </li>)}
  </ul>;
}

export function EjohezaCustomerReport() {
  const qc = useQueryClient();
  const requestCode = useRequestMonetixEjohezaReportCode();
  const verifyCode = useVerifyMonetixEjohezaReportCode();
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState<{ challengeId: string; expiresAt: string } | null>(null);
  const [code, setCode] = useState('');
  const [verified, setVerified] = useState(false);
  const [offset, setOffset] = useState(0);
  const [err, setErr] = useState('');
  const params = { offset };
  const report = useGetMonetixEjohezaReport(params, { query: { queryKey: getGetMonetixEjohezaReportQueryKey(params), enabled: verified, retry: false } });
  const normalized = rwPhone(phone);

  const send = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!normalized || requestCode.isPending) return;
    setErr(''); setCode('');
    try { setChallenge(await requestCode.mutateAsync({ data: { payerPhone: normalized } })); }
    catch { setErr('The code could not be sent. Check the number, or open WhatsApp and message Monetise, then try again.'); }
  };
  const verify = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!challenge || !/^\d{6}$/.test(code) || verifyCode.isPending) return;
    setErr('');
    try {
      const r = await verifyCode.mutateAsync({ data: { challengeId: challenge.challengeId, code } });
      // All pages belong to the newly verified payer, not a previous browser visitor.
      qc.removeQueries({ queryKey: getGetMonetixEjohezaReportQueryKey() });
      qc.setQueryData(getGetMonetixEjohezaReportQueryKey({ offset: 0 }), r);
      setOffset(0); setVerified(true);
    } catch { setErr('Code not accepted. Check the code or request a new one.'); }
  };
  const restart = () => { setVerified(false); setChallenge(null); setCode(''); setPhone(''); setOffset(0); setErr(''); qc.removeQueries({ queryKey: getGetMonetixEjohezaReportQueryKey() }); };
  const status = (report.error as { status?: number } | null)?.status;
  useEffect(() => { if (verified && status === 401) { restart(); setErr('Your verification expired. Request a new code to view the report again.'); } }, [verified, status]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = report.data;

  return <section className="ut-card utx-card ejz" aria-label="Ejoheza savings report" data-testid="section-ejoheza-report">
    <div className="ejz-head"><PiggyBank size={16}/><strong>My Ejoheza savings collections</strong></div>
    <p className="utx-note"><ShieldCheck size={13}/> Private. We send a 6-digit code to the paying number on WhatsApp before showing anything.</p>
    {!verified && !challenge && <form onSubmit={send}>
      <label className="ut-field"><span>Paying MoMo phone</span>
        <input type="tel" inputMode="tel" value={phone} maxLength={24} placeholder="078 000 0000" onChange={e => setPhone(e.target.value)} data-testid="input-ejoheza-phone"/>
        {phone && !normalized && <small role="alert">Use an MTN 078/079 number.</small>}
      </label>
      {err && <div className="ut-alert bad" role="alert">{err}</div>}
      <button className="ut-btn" type="submit" disabled={!normalized || requestCode.isPending} data-testid="button-ejoheza-send-code">{requestCode.isPending ? 'Sending…' : 'Send WhatsApp code'}</button>
    </form>}
    {!verified && challenge && <form onSubmit={verify}>
      <div className="ut-alert" role="status">Code sent to WhatsApp for {phone}. Expires {new Date(challenge.expiresAt).toLocaleTimeString()}.
        <small>No message? Open WhatsApp on that number, start a chat with Monetise and send any message, then request a new code.</small></div>
      <label className="ut-field"><span>6-digit code</span>
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} data-testid="input-ejoheza-code"/>
      </label>
      {err && <div className="ut-alert bad" role="alert">{err}</div>}
      <div className="utx-actions">
        <button type="button" className="ut-btn alt" onClick={() => { setChallenge(null); setErr(''); }}>Change number</button>
        <button type="button" className="ut-btn alt" disabled={requestCode.isPending || !normalized} onClick={e => void send(e)}>{requestCode.isPending ? 'Sending…' : 'New code'}</button>
        <button className="ut-btn" type="submit" disabled={code.length !== 6 || verifyCode.isPending} data-testid="button-ejoheza-verify">{verifyCode.isPending ? 'Checking…' : 'View report'}</button>
      </div>
    </form>}
    {verified && <>
      <div className="ut-alert" role="note" data-testid="text-ejoheza-disclaimer">{SAVINGS_NOTE}</div>
      {report.isLoading ? <div aria-label="Loading report"><div className="ut-skel"/><div className="ut-skel"/></div>
        : report.isError || !data ? <div className="ut-alert bad" role="alert">Report unavailable right now. Retry, or verify your number again.
          <div className="utx-actions"><button className="ut-btn alt" onClick={() => void report.refetch()}>Retry</button><button className="ut-btn alt" onClick={restart}>Verify again</button></div></div>
        : <>
          <dl className="ejz-kpis">
            <div><dt>Collected for savings</dt><dd>{fmt(data.collectedAmount)} RWF</dd></div>
            <div><dt>Pending</dt><dd>{fmt(data.pendingAmount)} RWF</dd></div>
            <div><dt>Purchases</dt><dd>{fmt(data.transactionCount)}</dd></div>
          </dl>
          <ReportItems report={data}/>
          <div className="utx-actions">
            <button className="ut-btn alt" disabled={offset === 0 || report.isFetching} onClick={() => setOffset(o => Math.max(0, o - PAGE))}>Newer</button>
            <button className="ut-btn alt" disabled={!data.hasMore || report.isFetching} onClick={() => setOffset(o => o + PAGE)}>Older</button>
            <button className="ut-btn alt" onClick={restart} data-testid="button-ejoheza-close">Close report</button>
          </div>
        </>}
    </>}
  </section>;
}

export function AdminMonetixEjoheza() {
  const qc = useQueryClient();
  const options = useGetMonetixAdminEjohezaOptions({ query: { queryKey: getGetMonetixAdminEjohezaOptionsQueryKey() } });
  const history = useGetMonetixEjohezaSettingsHistory({ query: { queryKey: getGetMonetixEjohezaSettingsHistoryQueryKey() } });
  const update = useUpdateMonetixEjohezaSettings();
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [payer, setPayer] = useState('');
  const [offset, setOffset] = useState(0);
  const params = { ...(payer ? { payerPhone: payer } : {}), offset };
  const report = useGetMonetixAdminEjohezaReport(params, { query: { queryKey: getGetMonetixAdminEjohezaReportQueryKey(params), staleTime: 15_000 } });
  const current = options.data;
  const nextPhone = rwPhone(draft);
  const refreshAll = () => Promise.all([
    qc.invalidateQueries({ queryKey: getGetMonetixAdminEjohezaOptionsQueryKey() }),
    qc.invalidateQueries({ queryKey: getGetMonetixEjohezaOptionsQueryKey() }),
    qc.invalidateQueries({ queryKey: getGetMonetixEjohezaSettingsHistoryQueryKey() }),
    qc.invalidateQueries({ queryKey: getGetMonetixAdminEjohezaReportQueryKey() }),
  ]);
  const save = async () => {
    if (!current || !nextPhone || update.isPending) return;
    setNotice('');
    try {
      await update.mutateAsync({ data: { receiverPhone: nextPhone, version: current.version } });
      setNotice(`Savings receiver changed from ${current.receiverPhone} to ${nextPhone}. New orders now require customers to reconfirm.`);
      setDraft(''); setConfirming(false);
    } catch (e) {
      setNotice(errMsg(e, 'Not saved. The setting may have changed elsewhere; review the refreshed number and try again.'));
      setConfirming(false);
    } finally { await refreshAll(); }
  };
  const applySearch = (ev: React.FormEvent) => { ev.preventDefault(); const t = search.trim(); setPayer(t ? (rwPhone(t) ?? t) : ''); setOffset(0); };
  const data = report.data;

  return <section className="admin-section admin-report-section" id="admin-ejoheza" data-testid="admin-ejoheza">
    <div className="admin-section-heading">
      <div><div className="eyebrow">SAVINGS IN EJOHEZA</div><h2>Savings receiver & payer report</h2><p>Customers can direct utility rewards to Savings in Ejoheza. Each transfer is listed with its payment and credit references.</p></div>
      <button type="button" className="button button-outline small-button" onClick={() => void refreshAll()} disabled={options.isFetching || report.isFetching}><RefreshCw size={14}/> Refresh</button>
    </div>
    <div className="report-kpis">
        <div className="report-kpi"><span><PiggyBank size={15}/> Savings receiver</span><strong>{current?.receiverPhone ?? '—'}</strong></div>
      <div className="report-kpi"><span><History size={15}/> Settings version</span><strong>{current?.version ?? '—'}</strong></div>
      <div className="report-kpi"><span><CheckCircle2 size={15}/> Collected (RWF)</span><strong>{data?.collectedAmount.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><Clock3 size={15}/> Pending (RWF)</span><strong>{data?.pendingAmount.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><CalendarDays size={15}/> Transactions</span><strong>{data?.transactionCount.toLocaleString() ?? '—'}</strong></div>
    </div>
    {options.isError && <div className="report-state report-error" role="alert">Savings settings could not load. <button className="text-button" onClick={() => void options.refetch()}>Retry</button></div>}
    {current && <div className="ejz-admin-edit">
      {!confirming ? <form className="report-filters" onSubmit={e => { e.preventDefault(); if (nextPhone && nextPhone !== current.receiverPhone) setConfirming(true); }}>
        <label className="field"><span>New savings receiver phone</span><input type="tel" value={draft} maxLength={24} onChange={e => setDraft(e.target.value)} placeholder="078 000 0000" data-testid="input-ejoheza-receiver"/></label>
        <button type="submit" className="button button-gold report-apply" disabled={!nextPhone || nextPhone === current.receiverPhone}>Review change</button>
        {draft && !nextPhone && <small role="alert">Use an MTN 078/079 number.</small>}
      </form> : <div className="ejz-confirm" role="alertdialog" aria-label="Confirm receiver change">
        <p>Confirm the Ejoheza savings receiver change. Only new orders use the new number.</p>
        <dl><div><dt>Old number</dt><dd>{current.receiverPhone}</dd></div><div><dt>New number</dt><dd><strong>{nextPhone}</strong></dd></div></dl>
        <div className="ejz-row">
          <button className="button button-outline small-button" onClick={() => setConfirming(false)} disabled={update.isPending}>Back</button>
          <button className="button button-gold small-button" onClick={() => void save()} disabled={update.isPending} data-testid="button-ejoheza-confirm-receiver">{update.isPending ? <LoaderCircle className="spin" size={14}/> : null} Confirm new number</button>
        </div>
      </div>}
    </div>}
    {notice && <p className="report-footnote" role="status">{notice}</p>}
    <details className="ejz-history">
      <summary>Receiver audit history · {history.data?.length ?? 0}</summary>
      {history.isLoading ? <div className="report-state"><LoaderCircle className="spin"/> Loading history…</div>
        : history.isError ? <div className="report-state report-error" role="alert">History unavailable. <button className="text-button" onClick={() => void history.refetch()}>Retry</button></div>
        : history.data?.length ? <div className="report-table-wrap"><table className="report-table"><thead><tr><th>Version</th><th>Receiver</th><th>Changed by</th><th>When</th></tr></thead>
          <tbody>{history.data.map(h => <tr key={h.version}><td>{h.version}</td><td>{h.receiverPhone}</td><td><small>{h.actorId}</small></td><td>{when(h.createdAt)}</td></tr>)}</tbody></table></div>
        : <div className="report-state">No changes recorded yet.</div>}
    </details>
    <form className="report-filters" onSubmit={applySearch}>
      <label className="report-search"><span>Search payer phone</span><div><Search size={15}/><input value={search} maxLength={24} onChange={e => setSearch(e.target.value)} placeholder="All payers, or 078…" data-testid="input-ejoheza-payer-search"/></div></label>
      <button type="submit" className="button button-gold report-apply">Apply search</button>
    </form>
    {report.isLoading ? <div className="report-state"><LoaderCircle className="spin"/> Loading savings collections…</div>
      : report.isError ? <div className="report-state report-error" role="alert">The savings report could not be loaded. <button className="text-button" onClick={() => void report.refetch()}>Retry</button></div>
        : data ? <>
        {data.customers.length > 0 && <div className="report-table-wrap"><table className="report-table"><thead><tr><th><Users size={13}/> Payer (all time)</th><th>Collected</th><th>Pending</th><th>Purchases</th></tr></thead>
          <tbody>{data.customers.map(c => <tr key={c.payerPhone}><td><button type="button" className="text-button" onClick={() => { setSearch(c.payerPhone); setPayer(c.payerPhone); setOffset(0); }}>{c.payerPhone}</button></td><td><strong>{fmt(c.collectedAmount)} RWF</strong></td><td>{fmt(c.pendingAmount)} RWF</td><td>{fmt(c.transactionCount)}</td></tr>)}</tbody></table></div>}
        {data.items.length ? <div className="report-table-wrap"><table className="report-table"><thead><tr><th>Date</th><th>Payer / service account name</th><th>Amount</th><th>Status</th><th>Savings and references</th></tr></thead>
          <tbody>{data.items.map(i => <tr key={i.orderId}><td><strong>{when(i.createdAt)}</strong>{i.confirmedAt && <small>Confirmed {when(i.confirmedAt)}</small>}</td>
            <td>{i.payerPhone}<small>{i.customerName ? `Service account name: ${i.customerName}` : 'No service account name'}</small></td><td><strong>{fmt(i.amount)} RWF</strong></td>
            <td><span className={`report-status report-status-${i.status}`}>{statusLabel[i.status] ?? i.status}</span></td>
             <td>Savings in Ejoheza · {i.receiverPhone}<small>Debit ID {i.collectionId ?? 'pending'} · ref {i.collectionReference ?? i.mobileMoneyReference ?? 'pending'}</small>
               {i.transfers.map((transfer, index) => <small key={`${transfer.transferId ?? 'credit'}-${index}`}>
                 Credit {transfer.beneficiary} · transfer ID {transfer.transferId ?? 'pending'} · provider ref {transfer.reference ?? 'pending'} · Mobile Money ID {transfer.networkReference ?? 'pending'}{transfer.recipient ? ` · ${transfer.recipient}` : ''}
               </small>)}
             </td></tr>)}</tbody></table></div>
          : <div className="report-state"><PiggyBank size={19}/><strong>No savings collections match.</strong><span>Try another payer phone or clear the search.</span></div>}
        <div className="report-pagination"><span>Rows {data.items.length ? `${data.offset + 1}–${data.offset + data.items.length}` : '0'}</span><div>
          <button type="button" className="button button-outline small-button" disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - PAGE))}><ChevronLeft size={15}/> Newer</button>
          <button type="button" className="button button-outline small-button" disabled={!data.hasMore} onClick={() => setOffset(o => o + PAGE)}>Older <ChevronRight size={15}/></button>
        </div></div>
      </> : null}
    <p className="report-footnote"><ShieldCheck size={14}/> officialEjohezaCreditConfirmed is always false: these are Monetise collections, not confirmed Ejoheza account credits.</p>
  </section>;
}
