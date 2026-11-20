import { brandName, brandText } from '@/lib/platform-brand';
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import "./qtone-cashout-batches.css";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Banknote, CheckCircle2, CircleDollarSign, RefreshCw, ShieldCheck } from "lucide-react";
import {
  getGetQtoneMyCashoutsQueryKey,
  getGetQtoneCreatorDashboardQueryKey,
  getListQtoneAdminCashoutsQueryKey,
  getListQtoneCashoutBatchesQueryKey,
  useListQtoneCashoutBatches,
  useRefreshQtoneCashoutBatch,
  useStartQtoneCashoutBatch,
  useCreateQtoneMyCashout,
  useGetQtoneMyCashouts,
  useListQtoneAdminCashouts,
  useRefreshQtoneAdminCashout,
} from "@workspace/api-client-react";

function errorTextRaw(error: unknown): string {
  if (error && typeof error === "object" && "data" in error) {
    const data = (error as { data?: { error?: unknown } }).data;
    if (typeof data?.error === "string") return data.error;
  }
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function moneyRwf(minor: number): string {
  return `${new Intl.NumberFormat("en-RW", { maximumFractionDigits: 0 }).format(minor)} RWF`;
}

function statusLabel(status: string): string {
  return status.replaceAll("_", " ");
}

export function CreatorCashoutPanel() {
  const queryClient = useQueryClient();
  const dashboard = useGetQtoneMyCashouts({ query: {
    queryKey: getGetQtoneMyCashoutsQueryKey(), refetchInterval: 15_000, refetchOnWindowFocus: true,
  } });
  const create = useCreateQtoneMyCashout();
  const [amount, setAmount] = useState("");
  const [notice, setNotice] = useState("");
  const pendingRequest = useRef<{ amount: number; key: string } | null>(null);
  useEffect(() => {
    if (dashboard.data) void queryClient.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
  }, [dashboard.dataUpdatedAt, queryClient]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amountMinor = Number(amount);
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 1) {
      setNotice("You can request any available amount from 1 RWF. Enter a whole RWF amount.");
      return;
    }
    if (amountMinor > (dashboard.data?.availableMinor ?? 0)) {
      setNotice("The requested amount exceeds your available earnings.");
      return;
    }
    if (pendingRequest.current?.amount !== amountMinor) pendingRequest.current = { amount: amountMinor, key: crypto.randomUUID() };
    create.mutate({ data: { amountMinor, idempotencyKey: pendingRequest.current.key } }, {
      onSuccess: async (result) => {
        setAmount("");
        pendingRequest.current = null;
        const latest = result.requests[0];
        const channels = latest
          ? `Email: ${latest.emailNotificationStatus}; WhatsApp: ${latest.whatsappNotificationStatus}; SMS: ${latest.smsNotificationStatus}.`
          : "The administrator was notified.";
        setNotice(`Your cash-out request is recorded. ${channels}`);
        await queryClient.invalidateQueries({ queryKey: getGetQtoneMyCashoutsQueryKey() });
        await queryClient.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
      },
      onError: error => setNotice(errorText(error)),
    });
  };

  if (dashboard.isLoading) return <section className="cashout-panel"><p>Loading your cash-out balance…</p></section>;
  if (dashboard.isError || !dashboard.data) {
    return <section className="cashout-panel" aria-label="Creator cash-outs">
      <h3><CircleDollarSign size={18}/> Rwanda earnings cash-out</h3>
      <p role="alert">Your cash-out balance could not be loaded. <button className="text-button" onClick={() => dashboard.refetch()}>Retry</button></p>
    </section>;
  }

  const data = dashboard.data;
  const hasOpenRequest = data.requests.some(request => ["requested", "starting", "awaiting_debit", "processing", "review"].includes(request.status));
  return <section className="cashout-panel" aria-label="Creator cash-outs" data-testid="creator-cashout-panel">
    <div className="cashout-heading">
      <div><div className="eyebrow">CREATOR EARNINGS</div><h3><CircleDollarSign size={18}/> Rwanda cash-outs</h3></div>
      <strong>{moneyRwf(data.availableMinor)} available</strong>
      <button type="button" className="button button-outline small-button" onClick={() => dashboard.refetch()} disabled={dashboard.isFetching}><RefreshCw size={14}/> Update status</button>
    </div>
    <p>Your eligible earnings can accrue without payout details. To request any amount from 1 RWF up to your available earnings, verify a Rwanda RWF mobile-money number first. {brandName} sends your request to the administrator; payment is not sent until an administrator confirms it.</p>
    {!data.payoutVerified
      ? <div className="cashout-notice"><ShieldCheck size={17}/> Verify a Rwanda RWF mobile-money payout number in your creator payout settings before requesting a cash-out.</div>
      : <div className="cashout-notice"><ShieldCheck size={17}/> Verified payout number ending {data.payoutNumberMasked?.slice(-4)} · no creator cash-out fee is deducted.</div>}
    <form className="cashout-request-form" onSubmit={submit}>
      <label className="field"><span>Amount in RWF</span><input type="number" min="1" step="1" max={data.availableMinor} value={amount} onChange={event => setAmount(event.target.value)} placeholder="Enter amount" disabled={!data.payoutVerified || hasOpenRequest}/></label>
      <button className="button button-gold" disabled={!data.payoutVerified || hasOpenRequest || create.isPending || data.availableMinor < 1}>
        {create.isPending ? "Sending request…" : hasOpenRequest ? "Request under review" : "Request cash-out"}
      </button>
    </form>
    {notice && <p className="cashout-result" role="status">{notice}</p>}
    <p className="cashout-footnote"><AlertTriangle size={15}/> SMS notifications are unavailable. Email is attempted, and WhatsApp is sent only if the {brandName} admin template is approved. No automatic retry is made for an uncertain payment.</p>
    {data.requests.length > 0 && <div className="cashout-history">
      <h4>Cash-out history · latest 500 requests</h4>
      <button type="button" className="button button-outline small-button" onClick={() => {
        const cell = (value: unknown) => {
          let text = String(value ?? "");
          if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
          return `"${text.replaceAll('"', '""')}"`;
        };
        const rows = [["Request", "Amount RWF", "Status", "Requested", "Paid", "Provider reference", "Credit reference", "Batch"],
          ...data.requests.map(request => [request.id, request.amountMinor, request.status, request.requestedAt, request.paidAt, request.providerTransactionId, request.creditTransactionId, request.batchId])];
        const url = URL.createObjectURL(new Blob(["\ufeff" + rows.map(row => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a"); link.href = url; link.download = `${brandName.toLowerCase()}-cashouts.csv`;
        document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}>Download cash-out report</button>
      {data.requests.map(request => <div className="cashout-history-row" key={request.id}>
        <div><strong>{moneyRwf(request.amountMinor)}</strong><span>{new Date(request.requestedAt).toLocaleString()}</span></div>
        <span className={`status-tag status-${request.status}`}>{statusLabel(request.status)}</span>
        <small>Request {request.id}</small>
        {request.providerTransactionId && <small>Provider ref {request.providerTransactionId}</small>}
        {request.batchId && <small data-testid={`text-creator-batch-${request.id}`}>Batch {shortRef(request.batchId)}</small>}
        {request.creditTransactionId && <small>Credit ref {request.creditTransactionId}</small>}
        {request.status === "paid" && <small>Settled{request.paidAt ? ` ${new Date(request.paidAt).toLocaleString()}` : ""}. This amount is included in paid earnings.</small>}
        {request.batchId && ["starting", "awaiting_debit"].includes(request.status) && <small>Waiting for the funding phone owner to approve the payment.</small>}
        {request.batchId && request.status === "processing" && <small>Funding approved; your individual credit is still pending.</small>}
        {request.status === "review" && <small>Under reconciliation. Funds stay reserved; do not request again.</small>}
        {request.status === "failed" && request.failureCode && <small>{request.failureCode === "provider_rejected_zero_fee_or_route" ? "BeSoft rejected the zero-fee transfer. No payout was recorded." : "Payment was not completed."}</small>}
      </div>)}
    </div>}
  </section>;
}

export function AdminQtoneCashouts() {
  const [provider, setProvider] = useState<'playpawa' | 'besoft'>('besoft');
  const queryClient = useQueryClient();
  const cashouts = useListQtoneAdminCashouts();
  const start = useStartQtoneCashoutBatch();
  const refresh = useRefreshQtoneAdminCashout();
  const [lastFour, setLastFour] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: getListQtoneCashoutBatchesQueryKey() });
    await queryClient.invalidateQueries({ queryKey: getListQtoneAdminCashoutsQueryKey() });
    await queryClient.invalidateQueries({ queryKey: getGetQtoneMyCashoutsQueryKey() });
    await queryClient.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() });
  };
  const begin = (item: NonNullable<typeof cashouts.data>["requests"][number]) => {
    const confirmation = lastFour[item.id] ?? "";
    if (!/^\d{4}$/.test(confirmation)) {
      setNotice("Enter the last four digits of the configured funding number first.");
      return;
    }
    if (!window.confirm(
      `Send one ${provider === 'playpawa' ? 'PlayPawa' : 'BeSoft'} debit of ${moneyRwf(item.amountMinor)} to the ${brandName} Creator Fund phone, then credit ${item.creatorName}'s verified number ending ${item.payoutNumber.slice(-4)}? The fund phone owner must approve the prompt.`,
    )) return;
    setNotice("");
    start.mutate({ data: { provider, requestIds: [item.id], confirmPayerLast4: confirmation, idempotencyKey: `creator-payout-${item.id}` } }, {
      onSuccess: async result => {
        setNotice(`Request ${result.id}: ${statusLabel(result.status)}.`);
        await invalidate();
      },
      onError: error => setNotice(errorText(error)),
    });
  };
  const checkStatus = (cashoutId: string) => {
    refresh.mutate({ cashoutId }, {
      onSuccess: async result => {
        setNotice(`Request ${result.id}: ${statusLabel(result.status)}.`);
        await invalidate();
      },
      onError: error => setNotice(errorText(error)),
    });
  };

  if (cashouts.isLoading) return <section className="admin-cashouts"><p>Loading cash-out requests…</p></section>;
  if (cashouts.isError || !cashouts.data) return <section className="admin-cashouts">
    <h3><Banknote size={18}/> Creator cash-outs</h3>
    <p role="alert">Cash-out report could not be loaded. <button className="text-button" onClick={() => cashouts.refetch()}>Retry</button></p>
  </section>;

  const data = cashouts.data;
  return <section className="admin-cashouts" id="cashouts" aria-label="Creator cash-out management" data-testid="admin-cashouts">
    <div className="cashout-heading">
      <div><div className="eyebrow">PAYMENT CONTROL</div><h3><Banknote size={18}/> Creator cash-outs</h3></div>
      <button className="button button-outline small-button" onClick={() => cashouts.refetch()}><RefreshCw size={14}/> Refresh list</button>
    </div>
    <div className="cashout-admin-summary">
      <span><strong>Creator Fund phone</strong>{data.payerNumber ?? "Not configured in Payment Settings"}</span>
      <span><strong>Markets</strong>Rwanda only · RWF</span>
      <span><strong>Fee rule</strong>Zero fee only · 1 RWF minimum</span>
      <span><strong>SMS</strong>{data.smsAvailable ? "Available" : "Unavailable (provider is outbound HTTP only)"}</span>
    </div>
    <label className="field"><span>Debit and credit provider</span><select aria-label="Creator payout payment provider" value={provider} onChange={event => setProvider(event.target.value as 'playpawa' | 'besoft')}>
      <option value="besoft">BeSoft Mobile Money</option><option value="playpawa">PlayPawa Mobile Money</option>
    </select></label>
    <p className="cashout-footnote"><AlertTriangle size={15}/> Choose the provider before approving. One debit from the configured Creator Fund phone funds the selected creator credits. The owner must approve on that phone. Each credit is verified before it is marked paid. Uncertain or fee-bearing payments stay reserved for review. Existing payments always remain with their recorded provider.</p>
    {notice && <p className="cashout-result" role="status">{notice}</p>}
    <BatchCashouts requests={data.requests} payerNumber={data.payerNumber} provider={provider} invalidate={invalidate}/>
    {data.requests.length === 0 ? <p className="muted-label">No creator cash-out requests yet.</p> : <div className="cashout-admin-list">
      {data.requests.map(item => <article className="cashout-admin-row" key={item.id}>
        <div className="cashout-admin-identity">
          <strong>{item.creatorName} <span>@{item.creatorHandle}</span></strong>
          <span>Requested {new Date(item.requestedAt).toLocaleString()}</span>
          <span>Creator payout: {item.payoutNumber}</span>
          <span>Funding number: {item.payerNumber ?? "Not configured"}</span>
        </div>
        <div className="cashout-admin-amount">
          <strong>{moneyRwf(item.amountMinor)}</strong>
          <span className={`status-tag status-${item.status}`}>{statusLabel(item.status)}</span>
          {item.providerTransactionId && <small>Payment reference: {item.providerTransactionId}</small>}
          <small>Email {item.emailNotificationStatus} · WhatsApp {item.whatsappNotificationStatus} · SMS {item.smsNotificationStatus}</small>
        </div>
        <div className="cashout-admin-actions">
          {item.batchId && <small className="batch-ref">In batch {shortRef(item.batchId)}{item.creditTransactionId ? ` · credit ${item.creditTransactionId}` : ""}</small>}
          {item.status === "requested" && !item.batchId && <label className="field"><span>Confirm payer last 4</span><input inputMode="numeric" maxLength={4} value={lastFour[item.id] ?? ""} onChange={event => setLastFour(current => ({ ...current, [item.id]: event.target.value.replace(/\D/g, "").slice(0, 4) }))}/></label>}
          {item.status === "requested" && !item.batchId && <button className="button button-gold small-button" disabled={!data.payerNumber || start.isPending} onClick={() => begin(item)}>
            {start.isPending ? "Starting…" : "Confirm & send collection"}
          </button>}
          {!item.batchId && ["awaiting_debit", "processing", "review"].includes(item.status) && <button className="button button-outline small-button" disabled={refresh.isPending} onClick={() => checkStatus(item.id)}>
            <RefreshCw size={14}/> Check BeSoft status
          </button>}
          {item.status === "paid" && <span className="cashout-paid"><CheckCircle2 size={15}/> Settled and credited</span>}
          {item.status === "failed" && <span className="cashout-failed"><AlertTriangle size={15}/> No payout completed</span>}
        </div>
      </article>)}
    </div>}
  </section>;
}

function shortRef(id: string): string {
  return id.length > 10 ? `${id.slice(0, 8).toUpperCase()}` : id.toUpperCase();
}

const NONTERMINAL = ["starting", "awaiting_debit", "processing", "review"];
const BATCH_LIMIT = 20;

function batchStatusNote(status: string, failureCode?: string | null): string {
  switch (status) {
    case "starting": return "Debit prompt being prepared.";
    case "awaiting_debit": return "Waiting for the funding phone owner to approve the single debit.";
    case "processing": return "Debit approved. Individual creator credits are being settled.";
    case "paid": return "Debit settled and every included credit confirmed.";
    case "review": return "Outcome uncertain. Funds stay reserved; reconcile before any new payout. Do not create another batch for these creators.";
    case "failed": return `No payout completed${failureCode ? ` (${failureCode})` : ""}. Requests return to the eligible queue only when the server releases them.`;
    default: return "";
  }
}

type AdminCashoutItem = { id: string; status: string; batchId?: string | null; amountMinor: number; creatorName: string; creatorHandle: string; payoutNumber: string };

function BatchCashouts({ requests, payerNumber, provider, invalidate }: { requests: AdminCashoutItem[]; payerNumber: string | null; provider: 'playpawa' | 'besoft'; invalidate: () => Promise<void> }) {
  const batches = useListQtoneCashoutBatches({ query: { queryKey: ["/api/qtone/admin/cashout-batches"], refetchInterval: 15_000 } });
  const startBatch = useStartQtoneCashoutBatch();
  const refreshBatch = useRefreshQtoneCashoutBatch();
  const [selected, setSelected] = useState<string[]>([]);
  const [last4, setLast4] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [nonce, setNonce] = useState(() => crypto.randomUUID());
  const [notice, setNotice] = useState("");
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  useEffect(() => { setAcknowledged(false); }, [provider]);

  const eligible = useMemo(() => requests.filter(r => r.status === "requested" && !r.batchId), [requests]);
  const chosen = eligible.filter(r => selected.includes(r.id));
  const total = chosen.reduce((sum, r) => sum + r.amountMinor, 0);
  const full = selected.length >= BATCH_LIMIT;

  const toggle = (id: string) => {
    setSelected(cur => cur.includes(id) ? cur.filter(x => x !== id) : cur.length >= BATCH_LIMIT ? cur : [...cur, id]);
    setAcknowledged(false);
  };

  const submit = () => {
    if (chosen.length < 1 || chosen.length > BATCH_LIMIT) return setNotice(`Select between 1 and ${BATCH_LIMIT} requests.`);
    if (!/^\d{4}$/.test(last4)) return setNotice("Enter the last four digits of the funding number.");
    if (!acknowledged) return setNotice("Confirm the single-debit acknowledgement first.");
    if (!window.confirm(`Send ONE ${provider === 'playpawa' ? 'PlayPawa' : 'BeSoft'} Mobile Money debit prompt of ${moneyRwf(total)} to the Creator Fund number ending ${last4}? It funds ${chosen.length} separate creator credits, released only after the phone owner approves.`)) return;
    setNotice("");
    startBatch.mutate({ data: { provider, requestIds: chosen.map(r => r.id), idempotencyKey: nonce, confirmPayerLast4: last4 } }, {
      onSuccess: async batch => {
        setSelected([]); setLast4(""); setAcknowledged(false); setNonce(crypto.randomUUID());
        setNotice(`Batch ${shortRef(batch.id)} created: ${statusLabel(batch.status)}. ${batchStatusNote(batch.status)}`);
        await invalidate();
      },
      onError: error => setNotice(`${errorText(error)} Selection and submission key were kept. Check the batch list before submitting again; resubmitting uses the same key and will not create a second debit.`),
    });
  };

  const check = (batchId: string) => {
    setRefreshingId(batchId);
    refreshBatch.mutate({ batchId }, {
      onSuccess: async b => { setNotice(`Batch ${shortRef(b.id)}: ${statusLabel(b.status)} · ${b.paidCount}/${b.requestCount} credited.`); await invalidate(); },
      onError: error => setNotice(errorText(error)),
      onSettled: () => setRefreshingId(null),
    });
  };

  return <div className="batch-cashouts" data-testid="batch-cashouts">
    <div className="batch-head">
      <div><div className="eyebrow">{provider === 'playpawa' ? 'PLAYPAWA' : 'BESOFT'} · ONE DEBIT · MANY CREDITS</div><h4><Banknote size={16}/> Batch cash-out</h4></div>
      <span className="batch-count" data-testid="text-batch-selected">{selected.length}/{BATCH_LIMIT} selected</span>
    </div>
    <p className="cashout-footnote"><AlertTriangle size={15}/> Select up to {BATCH_LIMIT} creator credits per approval. Extra requests are never split into additional debit prompts; approve another batch deliberately afterwards.</p>
    {eligible.length > BATCH_LIMIT && <p className="batch-limit" data-testid="text-batch-limit">{eligible.length} requests are eligible. Only {BATCH_LIMIT} can be included in one debit.</p>}
    {eligible.length === 0 ? <p className="muted-label">No unbatched requests are waiting.</p> : <ul className="batch-pick">
      {eligible.map(r => {
        const on = selected.includes(r.id);
        return <li key={r.id}><label className={on ? "is-on" : ""}>
          <input type="checkbox" checked={on} disabled={!on && full} onChange={() => toggle(r.id)} data-testid={`checkbox-batch-${r.id}`}/>
          <span className="batch-who"><strong>{r.creatorName}</strong><small>@{r.creatorHandle} · ends {r.payoutNumber.slice(-4)}</small></span>
          <span className="batch-amt">{moneyRwf(r.amountMinor)}</span>
        </label></li>;
      })}
    </ul>}
    {chosen.length > 0 && <div className="batch-confirm">
      <div className="batch-total"><span>Single debit total</span><strong data-testid="text-batch-total">{moneyRwf(total)}</strong><small>{chosen.length} separate creator credit{chosen.length === 1 ? "" : "s"}</small></div>
      <label className="field"><span>Funding number last 4</span><input inputMode="numeric" maxLength={4} value={last4} onChange={e => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))} data-testid="input-batch-last4"/></label>
      <label className="batch-ack"><input type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} data-testid="checkbox-batch-ack"/>
        <span>I understand ONE payer debit of {moneyRwf(total)} funds these {chosen.length} credits, and nothing is paid until the phone owner approves the prompt.</span></label>
      <button className="button button-gold" disabled={!payerNumber || startBatch.isPending || !acknowledged || last4.length !== 4} onClick={submit} data-testid="button-start-batch">
        {startBatch.isPending ? "Sending debit prompt…" : "Send one debit prompt"}
      </button>
    </div>}
    {notice && <p className="cashout-result" role="status">{notice}</p>}
    <h4 className="batch-sub">Batches</h4>
    {batches.isLoading ? <p className="muted-label">Loading batches…</p>
      : batches.isError ? <p role="alert">Batches could not be loaded. <button className="text-button" onClick={() => batches.refetch()}>Retry</button></p>
      : !batches.data?.length ? <p className="muted-label">No batches yet.</p>
      : <div className="batch-list">{batches.data.map(b => <article className="batch-row" key={b.id} data-testid={`row-batch-${b.id}`}>
        <div><strong>{b.provider === 'playpawa' ? 'PlayPawa' : 'BeSoft'} · Batch {shortRef(b.id)}</strong><small>{new Date(b.requestedAt).toLocaleString()} · funding ends {b.payerLast4}</small>
          <small>Debit reference: {b.providerTransactionId ?? "not yet issued"}</small></div>
        <div className="batch-row-num"><strong>{moneyRwf(b.amountMinor)}</strong><small>{b.paidCount}/{b.requestCount} credited</small>
          <span className={`status-tag status-${b.status}`}>{statusLabel(b.status)}</span></div>
        <p className="batch-note">{batchStatusNote(b.status, b.failureCode)}</p>
        {NONTERMINAL.includes(b.status) && <button className="button button-outline small-button" disabled={refreshBatch.isPending} onClick={() => check(b.id)} data-testid={`button-refresh-batch-${b.id}`}>
          <RefreshCw size={14}/> {refreshingId === b.id ? "Checking…" : "Check status"}</button>}
      </article>)}</div>}
  </div>;
}

const errorText = (...args: Parameters<typeof errorTextRaw>): string => brandText(errorTextRaw(...args));
