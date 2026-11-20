import { useMemo, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, Download, FileCheck2, KeyRound, RefreshCw, ShieldAlert } from "lucide-react";
import {
  getGetAdminFundExchangesQueryKey, getGetMyFundExchangesQueryKey, getGetMyFundExchangesUrl,
  getGetQtoneCreatorDashboardQueryKey,
  useConfirmFundExchangeApproval, useGetAdminFundExchanges, useGetMyFundExchanges,
  useProposeFundExchangeApproval, useRequestFundExchangeProofUpload,
  useRequestMyFundExchange, useRequestPoolFundExchange,
} from "@workspace/api-client-react";
import type {
  FundExchange, FundExchangeApprovalAction, FundExchangeBalance, FundExchangeInput, FundExchangeReport,
} from "@workspace/api-client-react";
import "./fund-exchange.css";

const MAX_PROOF = 10 * 1024 * 1024;
const PROOF_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
type ProofType = typeof PROOF_TYPES[number];

function money(minor: number | null | undefined, cur: string, d: number) {
  if (minor == null) return "—";
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }).format(minor / 10 ** d); }
  catch { return `${(minor / 10 ** d).toFixed(d)} ${cur}`; }
}
function toMinor(major: string, d: number): number | null {
  const t = major.trim().replace(/,/g, "");
  const re = d === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${d}})?$`);
  if (!re.test(t)) return null;
  const [w, f = ""] = t.split(".");
  const n = Number(w) * 10 ** d + Number((f + "0".repeat(d)).slice(0, d) || 0);
  return Number.isSafeInteger(n) ? n : null;
}
const when = (s?: string | null) => (s ? new Date(s).toLocaleString() : "—");
function errText(e: unknown, fallback: string) {
  const m = (e as { data?: { error?: string } })?.data?.error;
  return typeof m === "string" && m ? m : fallback;
}
function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function safeHttpUrl(s: string) {
  try { const u = new URL(s); return u.protocol === "https:" || u.protocol === "http:" ? u.href : null; } catch { return null; }
}
const apiBase = getGetMyFundExchangesUrl().replace(/\/qtone\/me\/exchanges$/, "");

function csvCell(v: unknown) {
  const s = v == null ? "" : String(v);
  const g = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // neutralise spreadsheet formula injection
  return `"${g.replace(/"/g, '""')}"`;
}
function exportCsv(rows: FundExchange[], admin: boolean) {
  const head = ["id","kind","country","source_currency","source_amount","fee","target_currency","quoted_target","actual_target","difference","rate","rate_date","rate_source","rate_fetched_at","expires_at","status","recipient","transfer_reference","approved_by","approved_at","completed_by","completed_at","note","created_at","proofs"];
  const lines = rows.map(r => {
    const diff = r.actualTargetMinor != null ? r.actualTargetMinor - r.targetMinor : null;
    const td = r.targetExponent, sd = r.sourceExponent;
    return [r.id, r.kind, r.countryCode, r.sourceCurrency, (r.sourceMinor / 10 ** sd).toFixed(sd), (r.feeMinor / 10 ** sd).toFixed(sd), r.targetCurrency,
      (r.targetMinor / 10 ** td).toFixed(td), r.actualTargetMinor != null ? (r.actualTargetMinor / 10 ** td).toFixed(td) : "", diff != null ? (diff / 10 ** td).toFixed(td) : "",
      r.rate, r.rateDate, r.rateSource, r.rateFetchedAt, r.expiresAt, r.status, r.recipient, r.transferReference, r.approvedBy, r.approvedAt, r.completedBy, r.completedAt, r.note, r.createdAt,
      r.proofs.map(p => `${p.fileName}:${p.sha256 ?? "pending"}:${p.verified ? "verified" : "unverified"}`).join(" | ")].map(csvCell).join(",");
  });
  const blob = new Blob([[head.join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${admin ? "pool" : "my"}-exchanges-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function FundExchangePanel({ admin = false }: { admin?: boolean }) {
  const qc = useQueryClient();
  const opts = { refetchOnMount: "always" as const, staleTime: 15_000, refetchInterval: 30_000 };
  const mine = useGetMyFundExchanges({ query: { queryKey: getGetMyFundExchangesQueryKey(), enabled: !admin, ...opts } });
  const pool = useGetAdminFundExchanges({ query: { queryKey: getGetAdminFundExchangesQueryKey(), enabled: admin, ...opts } });
  const report = admin ? pool : mine;
  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: getGetMyFundExchangesQueryKey() });
    qc.invalidateQueries({ queryKey: getGetAdminFundExchangesQueryKey() });
    qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
    qc.invalidateQueries({ queryKey: ["/api/qtone/me/cashouts"] });
  };
  return <section className="fx" aria-label="Currency exchange" data-testid={`fx-panel-${admin ? "admin" : "creator"}`}>
    <header className="fx-head">
      <div><div className="eyebrow">{admin ? "CREATOR FUND POOLS" : "YOUR BALANCES"}</div><h3><ArrowRightLeft size={18}/> Currency exchange</h3></div>
      <div className="fx-actions">
        {report.data && <button className="button button-outline small-button" disabled={!report.data.exchanges.length} onClick={() => exportCsv(report.data!.exchanges, admin)} data-testid="button-fx-csv"><Download size={14}/> CSV</button>}
        <button className="button button-outline small-button" onClick={() => report.refetch()} disabled={report.isFetching} data-testid="button-fx-refresh"><RefreshCw size={14}/> Refresh</button>
      </div>
    </header>
    <p className="fx-warn"><ShieldAlert size={16}/> No money moves when you request an exchange. The rate is an online indicative quote held 15 minutes. Local funds are credited only after a manual transfer is made and an admin verifies the evidence.</p>
    {report.isLoading ? <div className="fx-skel" aria-busy="true"><span/><span/><span/><span/></div>
      : report.isError || !report.data
        ? <p role="alert" className="fx-alert">Exchange data could not be loaded. <button className="text-button" onClick={() => report.refetch()} data-testid="button-fx-retry">Retry</button></p>
        : <Body report={report.data} admin={admin} onDone={refreshAll}/>}
  </section>;
}

function Body({ report, admin, onDone }: { report: FundExchangeReport; admin: boolean; onDone: () => void }) {
  return <>
    {report.rateNotice && <p className="fx-muted" data-testid="text-fx-rate-notice">{report.rateNotice}</p>}
    {admin && <p className="fx-muted">Company settlement currency: <strong data-testid="text-fx-company-currency">{report.companyCurrency}</strong> (unchanged by pool exchanges).</p>}
    <RequestForm balances={report.balances} admin={admin} onDone={onDone}/>
    <History rows={report.exchanges} admin={admin} onDone={onDone}/>
  </>;
}

function RequestForm({ balances, admin, onDone }: { balances: FundExchangeBalance[]; admin: boolean; onDone: () => void }) {
  const mine = useRequestMyFundExchange();
  const pool = useRequestPoolFundExchange();
  const m = admin ? pool : mine;
  const [src, setSrc] = useState(0);
  const [target, setTarget] = useState("");
  const [amount, setAmount] = useState("");
  const [fee, setFee] = useState("0");
  const [recipient, setRecipient] = useState("");
  const [msg, setMsg] = useState("");
  const keyRef = useRef<{ intent: string; key: string } | null>(null);
  const bal = balances[src];
  const sourceMinor = bal ? toMinor(amount, bal.currencyExponent) : null;
  const feeMinor = bal ? (admin ? toMinor(fee, bal.currencyExponent) : 0) : null;
  const tgt = target.trim().toUpperCase();
  const valid = !!bal && sourceMinor != null && sourceMinor >= 1 && feeMinor != null && feeMinor >= 0 && feeMinor < sourceMinor && sourceMinor <= bal.availableMinor
    && /^[A-Z]{3}$/.test(tgt) && tgt !== bal.currencyCode && recipient.trim().length >= 5 && recipient.trim().length <= 160;

  if (!balances.length) return <div className="fx-block fx-empty" data-testid="text-fx-no-balance">
    <strong>No released balance to exchange.</strong>
    <span>{admin ? "No country Creator Fund pool currently holds an available balance." : "Exchanges use your own released earnings. Nothing is available yet."}</span>
  </div>;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || !bal || sourceMinor == null || feeMinor == null) return;
    const intent = JSON.stringify([bal.countryCode, bal.currencyCode, tgt, sourceMinor, feeMinor, recipient.trim()]);
    if (!keyRef.current || keyRef.current.intent !== intent) keyRef.current = { intent, key: newKey() };
    const data: FundExchangeInput = { countryCode: bal.countryCode, sourceCurrency: bal.currencyCode, targetCurrency: tgt, sourceMinor, feeMinor, recipient: recipient.trim(), idempotencyKey: keyRef.current.key };
    setMsg("");
    m.mutate({ data }, {
      onSuccess: x => { keyRef.current = null; setAmount(""); setMsg(`Quote reserved: ${money(x.targetMinor, x.targetCurrency, x.targetExponent)} at ${x.rate}. Expires ${when(x.expiresAt)}.`); onDone(); },
      onError: err => setMsg(errText(err, "Request failed. Retrying is safe; it will not create a duplicate.")),
    });
  }
  return <form className="fx-block" onSubmit={submit} data-testid="form-fx-request">
    <h4>New exchange request</h4>
    <div className="fx-grid">
      <label className="fx-field"><span>From balance</span>
        <select value={src} onChange={e => setSrc(Number(e.target.value))} data-testid="select-fx-source">
          {balances.map((b, i) => <option key={`${b.countryCode}-${b.currencyCode}`} value={i}>{b.countryCode} · {money(b.availableMinor, b.currencyCode, b.currencyExponent)}</option>)}
        </select></label>
      <label className="fx-field"><span>Amount incl. fee ({bal?.currencyCode})</span>
        <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" data-testid="input-fx-amount"/></label>
      <label className="fx-field"><span>Fee ({bal?.currencyCode}) {!admin && <small>fixed</small>}</span>
        <input inputMode="decimal" value={admin ? fee : "0"} disabled={!admin} onChange={e => setFee(e.target.value)} data-testid="input-fx-fee"/></label>
      <label className="fx-field"><span>To currency</span>
        <input maxLength={3} value={target} onChange={e => setTarget(e.target.value.toUpperCase())} placeholder="e.g. KES" data-testid="input-fx-target"/></label>
      <label className="fx-field fx-wide"><span>Recipient account</span>
        <input maxLength={160} value={recipient} onChange={e => setRecipient(e.target.value)} placeholder="Bank or mobile account and name" data-testid="input-fx-recipient"/></label>
    </div>
    {bal && sourceMinor != null && feeMinor != null && <p className="fx-muted" data-testid="text-fx-total">Reserved: <strong>{money(sourceMinor, bal.currencyCode, bal.currencyExponent)}</strong> of {money(bal.availableMinor, bal.currencyCode, bal.currencyExponent)} · fee {money(feeMinor, bal.currencyCode, bal.currencyExponent)} · converted {money(Math.max(0, sourceMinor - feeMinor), bal.currencyCode, bal.currencyExponent)}{sourceMinor > bal.availableMinor && <em className="fx-bad"> — exceeds available</em>}{feeMinor >= sourceMinor && <em className="fx-bad"> — fee must be below amount</em>}</p>}
    <div className="fx-row">
      <button className="button button-gold small-button" disabled={!valid || m.isPending} data-testid="button-fx-request">{m.isPending ? "Requesting…" : "Get quote & reserve"}</button>
      {msg && <span role="status" className="fx-msg" data-testid="status-fx-request">{msg}</span>}
    </div>
  </form>;
}

function History({ rows, admin, onDone }: { rows: FundExchange[]; admin: boolean; onDone: () => void }) {
  const sorted = useMemo(() => [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [rows]);
  const [open, setOpen] = useState<string | null>(null);
  if (!sorted.length) return <div className="fx-block fx-empty" data-testid="text-fx-empty"><strong>No exchanges yet.</strong><span>Requests appear here with their quote, status and evidence.</span></div>;
  return <div className="fx-block">
    <h4>History <small>({sorted.length})</small></h4>
    <div className="fx-scroll"><table className="fx-table">
      <thead><tr><th>Created</th>{admin && <th>Kind</th>}<th>Source</th><th>Fee</th><th>Quoted</th><th>Actual</th><th>Status</th><th/></tr></thead>
      <tbody>{sorted.map(r => <Row key={r.id} r={r} admin={admin} open={open === r.id} toggle={() => setOpen(open === r.id ? null : r.id)} onDone={onDone}/>)}</tbody>
    </table></div>
  </div>;
}

function Row({ r, admin, open, toggle, onDone }: { r: FundExchange; admin: boolean; open: boolean; toggle: () => void; onDone: () => void }) {
  const diff = r.actualTargetMinor != null ? r.actualTargetMinor - r.targetMinor : null;
  const link = safeHttpUrl(r.rateSource);
  const cols = admin ? 8 : 7;
  return <>
    <tr data-testid={`row-fx-${r.id}`}>
      <td>{new Date(r.createdAt).toLocaleDateString()}</td>
      {admin && <td>{r.kind} · {r.countryCode}</td>}
      <td className="num">{money(r.sourceMinor, r.sourceCurrency, r.sourceExponent)}</td>
      <td className="num">{money(r.feeMinor, r.sourceCurrency, r.sourceExponent)}</td>
      <td className="num">{money(r.targetMinor, r.targetCurrency, r.targetExponent)}</td>
      <td className="num">{money(r.actualTargetMinor, r.targetCurrency, r.targetExponent)}</td>
      <td><span className={`fx-status is-${r.status}`} data-testid={`status-fx-${r.id}`}>{r.status}</span></td>
      <td><button className="text-button" onClick={toggle} aria-expanded={open} data-testid={`button-fx-details-${r.id}`}>{open ? "Hide" : "Details"}</button></td>
    </tr>
    {open && <tr className="fx-detail"><td colSpan={cols}>
      <dl className="fx-dl">
        <div><dt>Rate</dt><dd>1 {r.sourceCurrency} = {r.rate} {r.targetCurrency}</dd></div>
        <div><dt>Rate date</dt><dd>{r.rateDate} · fetched {when(r.rateFetchedAt)}</dd></div>
        <div><dt>Provider</dt><dd>{link ? <a href={link} target="_blank" rel="noopener noreferrer">{new URL(link).hostname}</a> : r.rateSource}</dd></div>
        <div><dt>Quote expires</dt><dd>{when(r.expiresAt)}</dd></div>
        <div><dt>Difference</dt><dd className={diff != null && diff < 0 ? "fx-bad" : ""}>{diff == null ? "—" : `${diff > 0 ? "+" : ""}${money(diff, r.targetCurrency, r.targetExponent)}`}</dd></div>
        <div><dt>Recipient</dt><dd>{r.recipient}</dd></div>
        <div><dt>Approved</dt><dd>{when(r.approvedAt)}{r.approvedBy ? ` · ${r.approvedBy}` : ""}</dd></div>
        <div><dt>Completed</dt><dd>{when(r.completedAt)}{r.completedBy ? ` · ${r.completedBy}` : ""}</dd></div>
        <div><dt>Transfer ref</dt><dd>{r.transferReference ?? "—"}</dd></div>
        {r.note && <div className="fx-wide"><dt>Note</dt><dd>{r.note}</dd></div>}
        <div className="fx-wide"><dt>Proof</dt><dd>{r.proofs.length ? r.proofs.map(p => <ProofLine key={p.id} exchangeId={r.id} p={p}/>) : "None"}</dd></div>
      </dl>
      {admin && (r.status === "requested" || r.status === "approved") && <AdminActions r={r} onDone={onDone}/>}
    </td></tr>}
  </>;
}

function ProofLine({ exchangeId, p }: { exchangeId: string; p: FundExchange["proofs"][number] }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function dl() {
    setBusy(true); setErr("");
    try {
      const res = await fetch(`${apiBase}/qtone/exchanges/${encodeURIComponent(exchangeId)}/proofs/${encodeURIComponent(p.id)}`, { credentials: "include" });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a"); a.href = url; a.download = p.fileName; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { setErr("Download failed"); } finally { setBusy(false); }
  }
  return <div className="fx-proof" data-testid={`proof-fx-${p.id}`}>
    <FileCheck2 size={14}/> <span>{p.fileName}</span> <em>{p.verified ? "verified" : "unverified"}</em>
    <code title="SHA-256">{p.sha256 ?? "hash pending"}</code>
    <button type="button" className="text-button" disabled={busy} onClick={dl} data-testid={`button-fx-proof-${p.id}`}>{busy ? "…" : "Download"}</button>
    {err && <span role="alert" className="fx-bad">{err}</span>}
  </div>;
}

function AdminActions({ r, onDone }: { r: FundExchange; onDone: () => void }) {
  const propose = useProposeFundExchangeApproval();
  const confirm = useConfirmFundExchangeApproval();
  const upload = useRequestFundExchangeProofUpload();
  const expired = Date.parse(r.expiresAt) <= Date.now();
  const canApprove = r.status === "requested" && !expired;
  const [action, setAction] = useState<FundExchangeApprovalAction>(r.status === "approved" ? "complete" : canApprove ? "approve" : "reject");
  const [note, setNote] = useState("");
  const [ref, setRef] = useState("");
  const [actual, setActual] = useState(() => (r.targetMinor / 10 ** r.targetExponent).toFixed(r.targetExponent));
  const [file, setFile] = useState<File | null>(null);
  const [proofId, setProofId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [otp, setOtp] = useState(false);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const actualMinor = toMinor(actual, r.targetExponent);
  const creatorFloor = r.kind === "creator" && actualMinor != null && actualMinor < r.targetMinor;
  const differs = actualMinor != null && actualMinor !== r.targetMinor;
  const completeOk = action !== "complete" || (!!proofId && ref.trim().length >= 3 && actualMinor != null && actualMinor >= 1 && !creatorFloor && (!differs || note.trim().length >= 10));
  const ok = note.trim().length >= 3 && completeOk && !(action === "approve" && !canApprove);

  async function doUpload() {
    if (!file) return;
    if (!(PROOF_TYPES as readonly string[]).includes(file.type)) { setMsg("Proof must be PDF, JPG or PNG."); return; }
    if (file.size > MAX_PROOF) { setMsg("Proof must be 10 MiB or less."); return; }
    setUploading(true); setMsg("");
    upload.mutate({ exchangeId: r.id, data: { fileName: file.name.slice(0, 180), contentType: file.type as ProofType, fileSize: file.size } }, {
      onSuccess: async ({ proofId: id, uploadUrl }) => {
        try {
          const put = await fetch(uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
          if (!put.ok) throw new Error();
          setProofId(id); setMsg("Proof uploaded.");
        } catch { setMsg("Upload to storage failed. Try again."); } finally { setUploading(false); }
      },
      onError: e => { setUploading(false); setMsg(errText(e, "Could not start upload.")); },
    });
  }
  function send(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setMsg("");
    propose.mutate({ exchangeId: r.id, data: { action, note: note.trim(), ...(action === "complete" ? { actualTargetMinor: actualMinor!, transferReference: ref.trim(), proofId: proofId! } : {}) } }, {
      onSuccess: () => { setOtp(true); setMsg("A 6-digit code was emailed to you."); },
      onError: err => setMsg(errText(err, "Could not send code.")),
    });
  }
  function apply(e: FormEvent) {
    e.preventDefault();
    confirm.mutate({ exchangeId: r.id, data: { code } }, {
      onSuccess: x => { setOtp(false); setCode(""); setMsg(`Done: ${x.status}.`); onDone(); },
      onError: err => setMsg(errText(err, "Code rejected.")),
    });
  }
  return <div className="fx-admin" data-testid={`fx-admin-${r.id}`}>
    {otp ? <form className="fx-row" onSubmit={apply}>
      <label className="fx-field"><span><KeyRound size={13}/> Email code</span>
        <input inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} data-testid={`input-fx-otp-${r.id}`}/></label>
      <button className="button button-gold small-button" disabled={code.length !== 6 || confirm.isPending} data-testid={`button-fx-confirm-${r.id}`}>{confirm.isPending ? "Applying…" : `Confirm ${action}`}</button>
      <button type="button" className="text-button" onClick={() => setOtp(false)}>Back</button>
    </form> : <form onSubmit={send} className="fx-admin-form">
      <div className="fx-seg" role="radiogroup">
        {(["approve", "complete", "reject"] as const).map(a => {
          const dis = (a === "approve" && !canApprove) || (a === "complete" && r.status !== "approved");
          return <button type="button" key={a} role="radio" aria-checked={action === a} disabled={dis} className={action === a ? "is-on" : ""} onClick={() => setAction(a)} data-testid={`button-fx-action-${a}-${r.id}`}>{a}</button>;
        })}
      </div>
      {expired && r.status === "requested" && <p className="fx-bad">Quote expired. It can only be rejected.</p>}
      {action === "complete" && <div className="fx-grid">
        <label className="fx-field"><span>Actual sent ({r.targetCurrency}) {r.kind === "creator" && <small>min {money(r.targetMinor, r.targetCurrency, r.targetExponent)}</small>}</span>
          <input inputMode="decimal" value={actual} onChange={e => setActual(e.target.value)} data-testid={`input-fx-actual-${r.id}`}/></label>
        <label className="fx-field"><span>Transfer reference</span>
          <input maxLength={120} value={ref} onChange={e => setRef(e.target.value)} data-testid={`input-fx-ref-${r.id}`}/></label>
        <label className="fx-field fx-wide"><span>Proof (PDF/JPG/PNG, max 10 MiB)</span>
          <span className="fx-row"><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e => { setFile(e.target.files?.[0] ?? null); setProofId(null); }} data-testid={`input-fx-proof-${r.id}`}/>
          <button type="button" className="button button-outline small-button" disabled={!file || uploading} onClick={doUpload} data-testid={`button-fx-upload-${r.id}`}>{uploading ? "Uploading…" : proofId ? "Uploaded" : "Upload"}</button></span></label>
        {creatorFloor && <p className="fx-bad fx-wide">Creator payouts cannot be less than the quoted amount.</p>}
        {differs && !creatorFloor && <p className="fx-muted fx-wide">Amount differs from quote — explain why in the note (10+ characters).</p>}
      </div>}
      <label className="fx-field"><span>Note</span>
        <textarea rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} data-testid={`input-fx-note-${r.id}`}/></label>
      <button className="button button-gold small-button" disabled={!ok || propose.isPending} data-testid={`button-fx-propose-${r.id}`}>{propose.isPending ? "Sending…" : "Email me a code"}</button>
    </form>}
    {msg && <p role="status" className="fx-msg">{msg}</p>}
  </div>;
}
