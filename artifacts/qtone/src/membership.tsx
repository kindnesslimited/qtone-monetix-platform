import { useEffect, useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetQtoneCurrentUserQueryKey,
  getGetQtoneMembershipConfigQueryKey,
  getGetQtoneMembershipOrderQueryKey,
  useConfirmQtoneMembershipOrder,
  useCreateQtoneMembershipOrder,
  useGetQtoneCurrentUser,
  useGetQtoneMembershipConfig,
  useGetQtoneMembershipOrder,
} from "@workspace/api-client-react";
import type { QtoneMembershipOrder } from "@workspace/api-client-react";
import { brandText } from "@/lib/platform-brand";
import "./membership.css";

type MethodId = "besoft" | "playpawa" | "stripe" | "paypal";
const STORE = "qtone.membership.order";
const POLL_MS = [4000, 6000, 8000, 10000, 15000, 20000, 30000];
const MAX_POLLS = 24; // about 8 minutes, then manual check only

function err(e: unknown) {
  const d = (e as { data?: { error?: unknown } })?.data;
  return brandText(typeof d?.error === "string" ? d.error : "Payment could not be checked. Do not pay again; check status below.");
}
const validId = (v: string | null) => (v && /^[A-Za-z0-9_-]{1,80}$/.test(v) ? v : "");
function readStored() { try { return validId(sessionStorage.getItem(STORE)); } catch { return ""; } }
function storeId(id: string) { try { if (id) sessionStorage.setItem(STORE, id); else sessionStorage.removeItem(STORE); } catch { /* storage unavailable */ } }
function goTop(url: string) {
  let t: URL;
  try { t = new URL(url); } catch { return false; }
  if (t.protocol !== "https:") return false;
  try {
    if (window.top && window.top.location.origin === window.location.origin) { window.top.location.assign(t.href); return true; }
  } catch { /* cross-origin parent */ }
  window.location.assign(t.href);
  return true;
}
const money = (minor: number, cur: string) => {
  const format = new Intl.NumberFormat("en-US", { style: "currency", currency: cur });
  return format.format(minor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
};

export function QtoneMembershipPage({ accessActive }: { accessActive: boolean }) {
  const params = new URLSearchParams(useSearch());
  const returnId = validId(params.get("membership"));
  const cancelled = params.get("cancelled") === "1";
  const qc = useQueryClient();
  const user = useGetQtoneCurrentUser();
  const config = useGetQtoneMembershipConfig({ query: { queryKey: getGetQtoneMembershipConfigQueryKey(), staleTime: 30_000 } });
  const create = useCreateQtoneMembershipOrder();
  const confirm = useConfirmQtoneMembershipOrder();
  const [orderId, setOrderId] = useState(() => returnId || readStored());
  const [method, setMethod] = useState<MethodId | "">("");
  const [phone, setPhone] = useState("250");
  const [polls, setPolls] = useState(0);
  const [latest, setLatest] = useState<QtoneMembershipOrder | null>(null);
  const keyRef = useRef<string>("");
  const submitting = useRef(false);
  const notified = useRef(false);
  const signedIn = !!user.data?.signedIn;

  const order = useGetQtoneMembershipOrder(orderId, { query: { queryKey: getGetQtoneMembershipOrderQueryKey(orderId), enabled: !!orderId && signedIn, retry: false } });
  const current = latest && latest.id === orderId ? latest : order.data;
  const status = current?.status;
  const paid = status === "paid" && !!current?.accessExpiresAt && Date.parse(current.accessExpiresAt) > Date.now();
  const timedOut = polls >= MAX_POLLS;

  useEffect(() => { if (orderId) storeId(orderId); }, [orderId]);
  useEffect(() => { if (order.data) setLatest(order.data); }, [order.data]);

  const confirmRef = useRef(confirm.mutate);
  confirmRef.current = confirm.mutate;
  useEffect(() => {
    if (!orderId || !signedIn || status !== "pending" || timedOut || cancelled) return;
    const t = window.setTimeout(() => {
      confirmRef.current({ orderId }, {
        onSuccess: o => { setLatest(o); qc.setQueryData(getGetQtoneMembershipOrderQueryKey(orderId), o); setPolls(p => p + 1); },
        onError: () => setPolls(p => p + 1),
      });
    }, POLL_MS[Math.min(polls, POLL_MS.length - 1)]);
    return () => window.clearTimeout(t);
  }, [orderId, signedIn, status, polls, timedOut, cancelled, qc]);

  useEffect(() => {
    if (!paid || notified.current) return;
    notified.current = true;
    storeId("");
    window.dispatchEvent(new Event("qtone:access-updated"));
    void qc.invalidateQueries({ queryKey: getGetQtoneCurrentUserQueryKey() });
  }, [paid, qc]);

  useEffect(() => { if (status === "failed" || status === "refunded") storeId(""); }, [status]);

  const methods = config.data?.methods ?? [];
  useEffect(() => {
    if (method) return;
    const preferred = methods.find(m => m.id === "playpawa" && m.enabled && m.available)
      ?? methods.find(m => m.enabled && m.available);
    if (preferred) setMethod(preferred.id as MethodId);
  }, [config.data, method]);
  const chosen = methods.find(m => m.id === method);
  const phoneOk = /^2507\d{8}$/.test(phone);
  const busy = create.isPending || submitting.current;
  const canSubmit = !!chosen && chosen.enabled && chosen.available &&
    (!["besoft", "playpawa"].includes(method) || phoneOk) && !busy && !(status === "pending");

  function pay() {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    if (!keyRef.current) keyRef.current = crypto.randomUUID();
    create.mutate({ data: { method: method as MethodId, ...(["besoft", "playpawa"].includes(method) ? { phone } : {}), idempotencyKey: keyRef.current } }, {
      onSuccess: o => {
        setLatest(o); setOrderId(o.id); setPolls(0); storeId(o.id);
        keyRef.current = "";
        if ((o.method === "stripe" || o.method === "paypal") && o.status === "pending" && o.approvalUrl) goTop(o.approvalUrl);
      },
      onSettled: () => { submitting.current = false; },
    });
  }
  function startOver() { storeId(""); setOrderId(""); setLatest(null); setPolls(0); notified.current = false; }

  const amount = config.data?.amountRwf ?? 1500;
  const days = config.data?.accessDays ?? 30;

  return <section className="qm" data-testid="qtone-membership">
    <div className="qm-card">
      <div className="qm-eyebrow">QTONE MEMBERSHIP</div>
      <h1 className="qm-title">{accessActive || paid ? "You are in." : <>30 days of creators.<br/><span>One payment.</span></>}</h1>
      <div className="qm-price" data-testid="text-membership-price">
        <strong>RWF {new Intl.NumberFormat("en-RW").format(amount)}</strong>
        <span>one-time · {days} days · no automatic renewal</span>
      </div>

      {accessActive || paid ? <div className="qm-done" data-testid="status-membership-paid">
        <p>{current?.accessExpiresAt ? `Access valid until ${new Date(current.accessExpiresAt).toLocaleString()}.` : "Your 30-day access is active."}</p>
        <Link href="/" className="button button-gold" data-testid="button-membership-home">Go to Home</Link>
      </div> : user.isLoading ? <div className="qm-skel" aria-busy="true"><span/><span/><span/></div>
      : !signedIn ? <div className="qm-done">
        <p>Sign in so the membership is credited to your account.</p>
        <Link href="/sign-in" className="button button-gold" data-testid="button-membership-sign-in">Sign in to continue</Link>
      </div> : orderId ? <div className="qm-status" data-testid="status-membership-order">
        {cancelled && status !== "paid" && <p>Checkout was cancelled. If you approved a payment, check status before trying again.</p>}
        {order.isLoading && !current && <p>Checking your payment…</p>}
        {order.isError && !current && <p role="alert">{err(order.error)}</p>}
        {current && <dl className="qm-meta">
          <div><dt>Method</dt><dd data-testid="text-membership-method">{methodLabel(current.method)}</dd></div>
          <div><dt>Amount</dt><dd>RWF {current.localAmountRwf}{current.currency !== "RWF" ? ` · charged ${money(current.amountMinor, current.currency)}` : ""}</dd></div>
          <div><dt>Status</dt><dd data-testid="text-membership-status">{status}</dd></div>
        </dl>}
        {status === "pending" && <p>{timedOut ? "Still waiting for confirmation. Do not pay again; check status manually." : ["besoft", "playpawa"].includes(current?.method ?? "") ? `Approve the ${current?.method === "playpawa" ? "M" : "B"} Mobile Money prompt on your phone. Checking automatically; do not pay again.` : "Waiting for payment confirmation. Do not pay again."}</p>}
        {status === "pending" && current?.approvalUrl && <button className="button button-outline" onClick={() => current.approvalUrl && goTop(current.approvalUrl)} data-testid="button-membership-resume">Return to approval page</button>}
        {status === "review" && <p>This payment is under review. Access is granted only once it is confirmed.</p>}
        {status === "failed" && <p role="alert">Payment failed. No access was granted.</p>}
        {status === "refunded" && <p>This payment was refunded. Access has ended.</p>}
        {confirm.isError && <p role="alert">{err(confirm.error)}</p>}
        <div className="qm-row">
          {(status === "pending" || status === "review" || !current) && <button className="button button-outline" disabled={confirm.isPending} onClick={() => confirm.mutate({ orderId }, { onSuccess: o => { setLatest(o); qc.setQueryData(getGetQtoneMembershipOrderQueryKey(orderId), o); } })} data-testid="button-membership-check">{confirm.isPending ? "Checking…" : "Check status"}</button>}
          {(status === "failed" || status === "refunded" || (order.isError && !current)) && <button className="button button-gold" onClick={startOver} data-testid="button-membership-retry">Choose payment again</button>}
        </div>
      </div> : <>
        {cancelled && <p className="qm-note">Checkout cancelled. No access was granted.</p>}
        {config.isLoading ? <div className="qm-skel" aria-busy="true"><span/><span/><span/></div>
        : config.isError ? <p role="alert">Payment methods could not be loaded. <button className="text-button" onClick={() => config.refetch()} data-testid="button-membership-config-retry">Retry</button></p>
        : <div className="qm-methods" role="radiogroup" aria-label="Payment method">
          {methods.map(m => {
            const off = !m.enabled || !m.available;
            return <label key={m.id} className={`qm-method${method === m.id ? " is-on" : ""}${off ? " is-off" : ""}`} data-testid={`option-membership-${m.id}`}>
              <input type="radio" name="qm-method" disabled={off} checked={method === m.id} onChange={() => { setMethod(m.id as MethodId); keyRef.current = ""; }} data-testid={`radio-membership-${m.id}`}/>
              <span><strong>{m.label}</strong><small>{off ? "Currently unavailable" : hint(m.id as MethodId)}</small></span>
            </label>;
          })}
        </div>}
        {["besoft", "playpawa"].includes(method) && <label className="field qm-phone"><span>Your Rwanda mobile money number</span>
          <input inputMode="numeric" value={phone} maxLength={12} onChange={e => setPhone(e.target.value.replace(/\D/g, "").slice(0, 12))} placeholder="2507xxxxxxxx" data-testid="input-membership-phone"/>
          {!phoneOk && phone.length > 3 && <small>Use 12 digits starting 2507.</small>}
        </label>}
        {create.isError && <p role="alert">{err(create.error)}</p>}
        <button className="button button-gold qm-pay" disabled={!canSubmit} onClick={pay} data-testid="button-membership-pay">
          {busy ? "Starting payment…" : `Pay RWF ${amount}${chosen ? ` · ${chosen.label}` : ""}`}
        </button>
        <p className="qm-fine">{method === "paypal" ? "PayPal charges the converted USD amount; the PayPal page shows it before you approve." : method === "stripe" ? "You will enter card details on the secure Stripe page, never here." : "Credited only to your signed-in account. No utilities are purchased."}</p>
      </>}

      <div className="qm-alt">
        <span>Or get 30 days by buying any delivered utility.</span>
        <Link href="/utilities" className="text-button" data-testid="link-membership-utilities">Buy utilities</Link>
      </div>
    </div>
  </section>;
}

function methodLabel(m: string) { return m === "besoft" ? "B Mobile Money" : m === "playpawa" ? "M Mobile Money" : m === "stripe" ? "Card" : m === "paypal" ? "PayPal" : m; }
function hint(m: MethodId) { return ["besoft", "playpawa"].includes(m) ? "Approve the Mobile Money prompt on your phone" : m === "stripe" ? "Secure hosted card checkout" : "Approve with your PayPal account"; }
