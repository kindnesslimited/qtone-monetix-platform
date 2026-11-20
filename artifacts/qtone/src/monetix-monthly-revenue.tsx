import { useMemo, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetMonetixMonthlyRevenue, getGetMonetixMonthlyRevenueQueryKey,
  useApproveMonetixMonthlyRevenue, useRecordMonetixMonthlyPayment, useRecordMonetixOtherIncome,
  useGetMonetixCreatorMonthlyRevenue, getGetMonetixCreatorMonthlyRevenueQueryKey,
  useGetQtoneCurrentUser,
} from '@workspace/api-client-react';
import type {
  MonetixMonthlyReport, MonetixRevenueGroup, MonetixRevenueRecipient,
  MonetixOtherIncomeInputCurrency, MonetixOtherIncomeInputCategory, MonetixOtherIncomeInputPaymentMethod,
} from '@workspace/api-client-react';
import { AlertCircle, CalendarDays, Check, ChevronLeft, ChevronRight, Download, Lock, ReceiptText, RefreshCw, ShieldCheck } from 'lucide-react';
import './monetix-monthly-revenue.css';

function currentMonth(offset = 0) {
  const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + offset);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function shiftMonth(m: string, by: number) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(m: string) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
export function fmtMinor(minor: number, currency: string, exponent: number) {
  const v = minor / 10 ** exponent;
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: exponent, maximumFractionDigits: exponent }).format(v); }
  catch { return `${currency} ${v.toFixed(exponent)}`; }
}
function errText(e: unknown, fb: string) {
  const d = (e as { data?: { error?: unknown } } | null)?.data;
  return typeof d?.error === 'string' && d.error.trim() ? d.error : fb;
}
function fmtDate(s?: string | null) { return s ? new Date(s).toLocaleString() : '-'; }
function paymentMoney(r: MonetixMonthlyReport, key: string, amount: number) {
  const group = r.groups.find(g => g.recipients.some(p => p.key === key));
  return group ? fmtMinor(amount, group.currency, group.exponent) : String(amount);
}
const roleLabel: Record<string, string> = { creator: 'Creator', besoft: 'BESOFT', dm: 'DM', unallocated: 'Unallocated' };
const methodLabel: Record<string, string> = { besoft: 'BESOFT mobile money', stripe: 'Card (Stripe)', paypal: 'PayPal', bank: 'Bank transfer' };

function csvCell(v: unknown) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
function downloadStatement(r: MonetixMonthlyReport, scope: 'admin' | 'creator') {
  const adminRows: unknown[][] = [
    ['Monetix monthly statement', r.month], ['Status', r.status], ['Statement hash', r.statementHash],
    ['Approved by', r.approvedBy ?? ''], ['Approved at', r.approvedAt ?? ''], [],
    ['Country', 'Currency', 'Total', 'Video', 'Other', 'Creator Fund', 'BESOFT', 'DM'],
    ...r.groups.map(g => { const f = (n: number) => (n / 10 ** g.exponent).toFixed(g.exponent); return [g.countryCode, g.currency, f(g.totalMinor), f(g.videoMinor), f(g.otherMinor), f(g.creatorFundMinor), f(g.besoftMinor), f(g.dmMinor)]; }),
    [], ['Recipient', 'Role', 'Country', 'Currency', 'Qualified visits', 'Earned', 'Paid', 'Outstanding'],
    ...r.groups.flatMap(g => g.recipients.map(p => { const f = (n: number) => (n / 10 ** g.exponent).toFixed(g.exponent); return [p.name, p.role, g.countryCode, g.currency, p.qualifiedViews, f(p.amountMinor), f(p.paidMinor), f(p.outstandingMinor)]; })),
    [], ['Payment id', 'Recipient', 'Amount with currency', 'Reference', 'Evidence', 'Recorded at', 'Recorded by'],
    ...r.payments.map(p => [p.id, p.recipientKey, paymentMoney(r,p.recipientKey,p.amountMinor), p.reference, p.evidenceNote, p.recordedAt, p.recordedBy]),
  ];
  adminRows.push([], ['Transaction id', 'Country', 'Currency', 'Method', 'Category', 'Amount minor', 'Reference', 'Status', 'Received at'],
    ...r.transactions.map(t => [t.id, t.countryCode, t.currency, t.paymentMethod, t.category, t.amountMinor, t.reference, t.status, t.receivedAt]));
  const creatorRows: unknown[][] = [
    ['Monetix creator statement', r.month], ['Status', r.status], ['Eligible after', r.eligibleAt], ['Approved at', r.approvedAt ?? ''], [],
    ['Country', 'Currency', 'Reported visits', 'Earned', 'Paid', 'Outstanding'],
    ...r.groups.flatMap(g => g.recipients.filter(p => p.role === 'creator').map(p => {
      const f = (n: number) => (n / 10 ** g.exponent).toFixed(g.exponent);
      return [g.countryCode, g.currency, p.qualifiedViews, f(p.amountMinor), f(p.paidMinor), f(p.outstandingMinor)];
    })),
    [], ['Payment amount', 'Reference', 'Recorded at'],
    ...r.payments.map(p => [paymentMoney(r, p.recipientKey, p.amountMinor), p.reference, p.recordedAt]),
  ];
  const rows = scope === 'admin' ? adminRows : creatorRows;
  const blob = new Blob([rows.map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `Monetix_${scope}_statement_${r.month}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function MonthPicker({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  return <div className="mmr-month" data-testid="control-month">
    <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month" data-testid="button-month-prev"><ChevronLeft size={16}/></button>
    <label><CalendarDays size={14}/><input type="month" value={month} max={currentMonth()} onChange={e => e.target.value && setMonth(e.target.value)} data-testid="input-month"/></label>
    <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= currentMonth()} aria-label="Next month" data-testid="button-month-next"><ChevronRight size={16}/></button>
  </div>;
}
function StatusPill({ status }: { status: string }) {
  return <span className={`mmr-pill mmr-pill-${status.replace(/[^a-z_]/gi, '')}`} data-testid="status-month">{status.replace(/_/g, ' ')}</span>;
}
function Skeleton() { return <div className="mmr-skel" aria-busy="true"><span/><span/><span/></div>; }
function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="mmr-fail" role="alert"><AlertCircle size={18}/><p>{errText(error, 'The monthly statement could not be loaded.')}</p><button className="button button-outline small-button" onClick={retry} data-testid="button-retry">Retry</button></div>;
}
function SplitBar({ g }: { g: MonetixRevenueGroup }) {
  const f = (n: number) => fmtMinor(n, g.currency, g.exponent);
  const percent = (n: number) => g.totalMinor > 0 ? `${(n / g.totalMinor * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%` : '0%';
  return <div className="mmr-split">
    <div className="mmr-bar"><i style={{ flex: g.creatorFundMinor }}/><i style={{ flex: g.besoftMinor }}/><i style={{ flex: g.dmMinor }}/></div>
    <dl><div><dt>Creator Fund · {percent(g.creatorFundMinor)}</dt><dd>{f(g.creatorFundMinor)}</dd></div><div><dt>BESOFT · {percent(g.besoftMinor)}</dt><dd>{f(g.besoftMinor)}</dd></div><div><dt>DM · {percent(g.dmMinor)}</dt><dd>{f(g.dmMinor)}</dd></div></dl>
  </div>;
}
function RecipientTable({ g, onPay }: { g: MonetixRevenueGroup; onPay?: (r: MonetixRevenueRecipient) => void }) {
  const f = (n: number) => fmtMinor(n, g.currency, g.exponent);
  if (!g.recipients.length) return <p className="mmr-muted">No recipients this month.</p>;
  return <div className="mmr-table-wrap"><table className="mmr-table">
    <thead><tr><th>Recipient</th><th>Visits</th><th>Earned</th><th>Paid</th><th>Outstanding</th>{onPay && <th/>}</tr></thead>
    <tbody>{g.recipients.map(r => <tr key={r.key} data-testid={`row-recipient-${r.key}`}>
      <td><strong>{r.name}</strong><small>{roleLabel[r.role] ?? r.role}</small></td>
      <td>{r.role === 'creator' ? r.qualifiedViews.toLocaleString() : '-'}</td>
      <td>{f(r.amountMinor)}</td><td className="mmr-paid">{f(r.paidMinor)}</td>
      <td className={r.outstandingMinor > 0 ? 'mmr-owed' : 'mmr-paid'}>{f(r.outstandingMinor)}</td>
      {onPay && <td><button className="button button-outline small-button" disabled={r.outstandingMinor <= 0 || r.role === 'unallocated'} onClick={() => onPay(r)} data-testid={`button-pay-${r.key}`}>Record payment</button></td>}
    </tr>)}</tbody>
  </table></div>;
}

function PaymentForm({ month, g, r, onDone }: { month: string; g: MonetixRevenueGroup; r: MonetixRevenueRecipient; onDone: () => void }) {
  const qc = useQueryClient();
  const pay = useRecordMonetixMonthlyPayment();
  const [amount, setAmount] = useState((r.outstandingMinor / 10 ** g.exponent).toFixed(g.exponent));
  const [reference, setReference] = useState('');
  const [evidence, setEvidence] = useState('');
  const amountMinor = Math.round(Number(amount) * 10 ** g.exponent);
  const valid = amountMinor >= 1 && amountMinor <= r.outstandingMinor && reference.trim().length >= 3 && evidence.trim().length >= 10;
  const submit = (e: FormEvent) => {
    e.preventDefault(); if (!valid) return;
    pay.mutate({ data: { month, recipientKey: r.key, amountMinor, reference: reference.trim(), evidenceNote: evidence.trim() } }, {
      onSettled: () => { void qc.invalidateQueries({ queryKey: getGetMonetixMonthlyRevenueQueryKey({ month }) }); },
      onSuccess: onDone,
    });
  };
  return <form className="mmr-form" onSubmit={submit} data-testid="form-record-payment">
    <h4>Record completed transfer to {r.name}</h4>
    <p className="mmr-note">Send the money outside Monetix first (bank, mobile money or PayPal). This form only records that finished transfer with its reference. It never moves money or calls a payment provider.</p>
    <label>Amount ({g.currency}) <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} data-testid="input-pay-amount"/></label>
    <label>Transfer reference <input value={reference} maxLength={160} onChange={e => setReference(e.target.value)} placeholder="Bank or provider reference" data-testid="input-pay-reference"/></label>
    <label className="mmr-wide">Evidence note <textarea value={evidence} maxLength={2000} onChange={e => setEvidence(e.target.value)} placeholder="Who sent it, from which account, date, receipt location" data-testid="input-pay-evidence"/></label>
    {amountMinor > r.outstandingMinor && <p className="mmr-err">Amount exceeds outstanding {fmtMinor(r.outstandingMinor, g.currency, g.exponent)}.</p>}
    {pay.isError && <p className="mmr-err" role="alert">{errText(pay.error, 'Payment could not be recorded.')}</p>}
    <div className="mmr-actions"><button type="button" className="button button-outline small-button" onClick={onDone}>Cancel</button><button className="button button-gold small-button" disabled={!valid || pay.isPending} data-testid="button-pay-submit">{pay.isPending ? 'Recording...' : 'Record completed payment'}</button></div>
  </form>;
}

function IncomeForm({ month }: { month: string }) {
  const qc = useQueryClient();
  const income = useRecordMonetixOtherIncome();
  const [f, setF] = useState({ countryCode: '', currency: 'EUR' as MonetixOtherIncomeInputCurrency, category: 'video' as MonetixOtherIncomeInputCategory, paymentMethod: 'bank' as MonetixOtherIncomeInputPaymentMethod, amount: '', reference: '', receivedAt: `${month}-01`, evidence: '' });
  const [ok, setOk] = useState(false);
  const exp = f.currency === 'RWF' || f.currency === 'TZS' ? 0 : 2;
  const amountMinor = Math.round(Number(f.amount) * 10 ** exp);
  const valid = /^[A-Z]{2}$/.test(f.countryCode) && amountMinor >= 1 && f.reference.trim().length >= 3 && f.evidence.trim().length >= 10 && !!f.receivedAt;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setOk(false); setF(p => ({ ...p, [k]: k === 'countryCode' ? e.target.value.toUpperCase().slice(0, 2) : e.target.value })); };
  const submit = (e: FormEvent) => {
    e.preventDefault(); if (!valid) return;
    income.mutate({ data: { countryCode: f.countryCode, currency: f.currency, category: f.category, paymentMethod: f.paymentMethod, amountMinor, reference: f.reference.trim(), receivedAt: new Date(`${f.receivedAt}T12:00:00Z`).toISOString(), evidenceNote: f.evidence.trim() } }, {
      onSettled: () => { void qc.invalidateQueries({ queryKey: getGetMonetixMonthlyRevenueQueryKey({ month }) }); },
      onSuccess: () => { setOk(true); setF(p => ({ ...p, amount: '', reference: '', evidence: '' })); },
    });
  };
  return <details className="mmr-card mmr-details"><summary><ReceiptText size={16}/> Record received video or other income</summary>
    <form className="mmr-form" onSubmit={submit} data-testid="form-other-income">
      <p className="mmr-note">Only record money already received and shown on a bank or provider statement. Entries are immutable and audited; corrections need a new, referenced entry reviewed by finance. Never enter forecasts or simulated earnings.</p>
      <label>Country code <input value={f.countryCode} onChange={set('countryCode')} placeholder="DE" data-testid="input-income-country"/></label>
      <label>Currency <select value={f.currency} onChange={set('currency')} data-testid="select-income-currency">{['EUR', 'USD', 'RWF', 'TZS'].map(c => <option key={c}>{c}</option>)}</select></label>
      <label>Category <select value={f.category} onChange={set('category')} data-testid="select-income-category"><option value="video">Video income</option><option value="other">Other income</option></select></label>
      <label>Received via <select value={f.paymentMethod} onChange={set('paymentMethod')} data-testid="select-income-method">{Object.entries(methodLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Amount <input inputMode="decimal" value={f.amount} onChange={set('amount')} data-testid="input-income-amount"/></label>
      <label>Received on <input type="date" value={f.receivedAt} onChange={set('receivedAt')} data-testid="input-income-date"/></label>
      <label className="mmr-wide">Statement reference <input value={f.reference} maxLength={160} onChange={set('reference')} data-testid="input-income-reference"/></label>
      <label className="mmr-wide">Evidence note <textarea value={f.evidence} maxLength={2000} onChange={set('evidence')} placeholder="Statement line, payer, account" data-testid="input-income-evidence"/></label>
      {income.isError && <p className="mmr-err" role="alert">{errText(income.error, 'Income could not be recorded.')}</p>}
      {ok && <p className="mmr-ok" role="status"><Check size={14}/> Recorded and added to the audit trail.</p>}
      <div className="mmr-actions"><button className="button button-gold small-button" disabled={!valid || income.isPending} data-testid="button-income-submit">{income.isPending ? 'Recording...' : 'Record received income'}</button></div>
    </form>
  </details>;
}

function Totals({ r }: { r: MonetixMonthlyReport }) {
  return <div className="mmr-groups">{r.groups.map(g => {
    const f = (n: number) => fmtMinor(n, g.currency, g.exponent);
    return <article className="mmr-card mmr-group" key={`${g.countryCode}-${g.currency}`} data-testid={`card-group-${g.countryCode}-${g.currency}`}>
      <header><span className="mmr-cc">{g.countryCode}</span><span className="mmr-cur">{g.currency}</span></header>
      <strong className="mmr-total">{f(g.totalMinor)}</strong>
      <div className="mmr-sub"><span>Video {f(g.videoMinor)}</span><span>Other {f(g.otherMinor)}</span></div>
      <SplitBar g={g}/>
    </article>;
  })}</div>;
}

export function AdminMonetixMonthlyRevenue() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(currentMonth(-1));
  const report = useGetMonetixMonthlyRevenue({ month }, { query: { queryKey: getGetMonetixMonthlyRevenueQueryKey({ month }), refetchInterval: 30000 } });
  const approve = useApproveMonetixMonthlyRevenue();
  const [paying, setPaying] = useState<{ g: MonetixRevenueGroup; r: MonetixRevenueRecipient } | null>(null);
  const r = report.data;
  const methods = useMemo(() => {
    const m = new Map<string, { method: string; currency: string; country: string; settled: number; pending: number; count: number }>();
    for (const t of r?.transactions ?? []) {
      const k = `${t.countryCode}|${t.currency}|${t.paymentMethod}`;
      const e = m.get(k) ?? { method: t.paymentMethod, currency: t.currency, country: t.countryCode, settled: 0, pending: 0, count: 0 };
      if (t.status === 'pending') e.pending += t.amountMinor;
      else if (t.status === 'paid' || t.status === 'received') e.settled += t.amountMinor;
      e.count++;
      m.set(k, e);
    }
    return [...m.values()];
  }, [r]);
  const expOf = (c: string, cur: string) => r?.groups.find(g => g.countryCode === c && g.currency === cur)?.exponent ?? (cur === 'RWF' ? 0 : 2);
  const approved = r?.status === 'approved';
  const doApprove = () => {
    if (!r || !window.confirm(`Freeze ${monthLabel(month)}? Shares become final and cannot be recalculated.`)) return;
    approve.mutate({ data: { month, statementHash: r.statementHash } }, {
      onSettled: () => { void qc.invalidateQueries({ queryKey: getGetMonetixMonthlyRevenueQueryKey({ month }) }); },
    });
  };
  return <section className="mmr" data-testid="section-admin-monthly-revenue">
    <header className="mmr-head">
      <div><div className="eyebrow">MONETIX FINANCE</div><h1>Monthly revenue</h1><p>Each country and currency is reported separately. Review available after the monthly holding period.</p></div>
      <div className="mmr-head-tools"><MonthPicker month={month} setMonth={m => { setMonth(m); setPaying(null); }}/>
        <button className="icon-button" onClick={() => report.refetch()} aria-label="Refresh" data-testid="button-refresh"><RefreshCw size={16} className={report.isFetching ? 'mmr-spin' : ''}/></button>
        {r && <button className="button button-outline small-button" onClick={() => downloadStatement(r, 'admin')} data-testid="button-download-csv"><Download size={14}/> Statement CSV</button>}</div>
    </header>
    {report.isLoading ? <Skeleton/> : report.isError ? <Failure error={report.error} retry={() => report.refetch()}/> : r && <>
      <div className="mmr-card mmr-review">
        <div><StatusPill status={r.status}/><span className="mmr-muted">Eligible for review {fmtDate(r.eligibleAt)}</span>{approved && <span className="mmr-muted"><Lock size={12}/> Frozen by {r.approvedBy ?? 'admin'} {fmtDate(r.approvedAt)}</span>}</div>
        <code title="Statement hash" data-testid="text-statement-hash">{r.statementHash.slice(0, 16)}...</code>
        {r.reconciliationRequired && <p className="mmr-err"><AlertCircle size={14}/> Reconciliation required: provider totals and recorded transactions differ. Resolve before approval.</p>}
        {!approved && <button className="button button-gold small-button" disabled={!r.canApprove || r.reconciliationRequired || approve.isPending} onClick={doApprove} data-testid="button-approve-month"><ShieldCheck size={14}/> {approve.isPending ? 'Approving...' : r.canApprove ? 'Approve and freeze month' : 'Not yet eligible'}</button>}
        {approve.isError && <p className="mmr-err" role="alert">{errText(approve.error, 'Approval failed.')}</p>}
      </div>
      {r.groups.length ? <Totals r={r}/> : <div className="mmr-empty"><ReceiptText size={22}/><p>No settled revenue recorded for {monthLabel(month)}.</p></div>}
      {methods.length > 0 && <div className="mmr-card"><h3>By payment method</h3><div className="mmr-table-wrap"><table className="mmr-table"><thead><tr><th>Country</th><th>Method</th><th>Transactions</th><th>Settled</th><th>Pending (excluded)</th></tr></thead><tbody>
        {methods.map(m => <tr key={`${m.country}${m.currency}${m.method}`}><td>{m.country} · {m.currency}</td><td>{methodLabel[m.method] ?? m.method}</td><td>{m.count}</td><td>{fmtMinor(m.settled, m.currency, expOf(m.country, m.currency))}</td><td className="mmr-muted">{fmtMinor(m.pending, m.currency, expOf(m.country, m.currency))}</td></tr>)}
      </tbody></table></div></div>}
      {r.groups.map(g => <div className="mmr-card" key={`rec-${g.countryCode}-${g.currency}`}>
        <h3>Earnings and balances · {g.countryCode} {g.currency}</h3>
        <RecipientTable g={g} onPay={approved && !r.reconciliationRequired ? (rec => setPaying({ g, r: rec })) : undefined}/>
        {!approved && <p className="mmr-muted">Payments can be recorded after the month is approved.</p>}
        {paying && paying.g === g && <PaymentForm key={paying.r.key} month={month} g={g} r={paying.r} onDone={() => setPaying(null)}/>}
      </div>)}
      <IncomeForm month={month}/>
      <div className="mmr-card"><h3>Transactions</h3>{r.transactions.length ? <div className="mmr-table-wrap"><table className="mmr-table"><thead><tr><th>Received</th><th>Country</th><th>Method</th><th>Category</th><th>Amount</th><th>Reference</th><th>Status</th></tr></thead><tbody>
        {r.transactions.map(t => <tr key={t.id} className={t.status === 'pending' ? 'mmr-pending' : ''}><td>{fmtDate(t.receivedAt)}</td><td>{t.countryCode}</td><td>{methodLabel[t.paymentMethod] ?? t.paymentMethod}</td><td>{t.category}</td><td>{fmtMinor(t.amountMinor, t.currency, expOf(t.countryCode, t.currency))}</td><td><code>{t.reference}</code></td><td><StatusPill status={t.status}/></td></tr>)}
      </tbody></table></div> : <p className="mmr-muted">No transactions.</p>}<p className="mmr-muted">Pending transactions are shown for visibility and are excluded from shares until settled.</p></div>
    <div className="mmr-card"><h3>Recorded payments</h3>{r.payments.length ? <ul className="mmr-pay-list">{r.payments.map(p => <li key={p.id}><strong>{p.recipientKey}</strong><span>{paymentMoney(r,p.recipientKey,p.amountMinor)}</span><code>{p.reference}</code><small>{p.evidenceNote} · {p.recordedBy} · {fmtDate(p.recordedAt)}</small></li>)}</ul> : <p className="mmr-muted">No payments recorded for this month.</p>}</div>
    </>}
  </section>;
}

export function CreatorMonetixMonthlyRevenue() {
  const [month, setMonth] = useState(currentMonth());
  const currentUser = useGetQtoneCurrentUser();
  const creatorId = currentUser.data?.creatorProfile?.id;
  const report = useGetMonetixCreatorMonthlyRevenue({ month }, { query: {
    queryKey: [...getGetMonetixCreatorMonthlyRevenueQueryKey({ month }), creatorId],
    enabled: Boolean(creatorId), gcTime: 0, refetchInterval: 30000,
  } });
  const r = report.data;
  const mine = (r?.groups ?? []).flatMap(g => g.recipients.filter(p => p.role === 'creator').map(p => ({ g, p })));
  return <section className="mmr mmr-creator" data-testid="section-creator-monthly-revenue">
    <header className="mmr-head">
      <div><div className="eyebrow">MONTHLY EARNINGS</div><h2>Your Monetix statement</h2><p>Your statement shows reported visits, estimated earnings, confirmed amounts and payment status. Estimates can change and are not guaranteed.</p></div>
      <div className="mmr-head-tools"><MonthPicker month={month} setMonth={setMonth}/>{r && <button className="button button-outline small-button" onClick={() => downloadStatement({ ...r, transactions: [] }, 'creator')} data-testid="button-creator-csv"><Download size={14}/> CSV</button>}</div>
    </header>
    {report.isLoading ? <Skeleton/> : report.isError ? <Failure error={report.error} retry={() => report.refetch()}/> : r && <>
      <div className="mmr-review mmr-card"><div><StatusPill status={r.status}/><span className="mmr-muted">{r.status === 'approved' ? `Final since ${fmtDate(r.approvedAt)}` : `Provisional. Reviewed after ${fmtDate(r.eligibleAt)}`}</span></div></div>
      {mine.length ? <div className="mmr-groups">{mine.map(({ g, p }) => { const f = (n: number) => fmtMinor(n, g.currency, g.exponent); return <article className="mmr-card mmr-group" key={`${g.countryCode}${g.currency}`} data-testid={`card-creator-${g.countryCode}-${g.currency}`}>
        <header><span className="mmr-cc">{g.countryCode}</span><span className="mmr-cur">{g.currency}</span></header>
        <strong className="mmr-total">{f(p.amountMinor)}</strong>
         <div className="mmr-sub"><span>{p.qualifiedViews.toLocaleString()} recorded visits</span></div>
        <dl className="mmr-kv"><div><dt>Paid</dt><dd className="mmr-paid">{f(p.paidMinor)}</dd></div><div><dt>Outstanding</dt><dd className={p.outstandingMinor > 0 ? 'mmr-owed' : ''}>{f(p.outstandingMinor)}</dd></div></dl>
      </article>; })}</div> : <div className="mmr-empty"><ReceiptText size={22}/><p>No earnings statement is available for {monthLabel(month)} yet.</p></div>}
      {r.payments.length > 0 && <div className="mmr-card"><h3>Payments received</h3><ul className="mmr-pay-list">{r.payments.map(p => <li key={p.id}><strong>{fmtDate(p.recordedAt)}</strong><code>{p.reference}</code><span>{paymentMoney(r,p.recipientKey,p.amountMinor)}</span></li>)}</ul></div>}
    </>}
    <MonetixMonthlyGuide/>
  </section>;
}

export function MonetixMonthlyGuide() {
  return <ol className="mmr-guide" data-testid="guide-monthly-payout">
    <li><strong>Month closes</strong><span>Settled membership revenue is grouped by country and currency.</span></li>
    <li><strong>30-day review</strong><span>Finance reconciles provider statements before approval.</span></li>
    <li><strong>Approved and frozen</strong><span>Shares become final and appear on your statement.</span></li>
    <li><strong>Paid with reference</strong><span>Transfers are sent manually and recorded with a reference. There is no instant cash-out.</span></li>
  </ol>;
}
