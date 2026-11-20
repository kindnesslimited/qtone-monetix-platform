import { isMonetixBrand } from '@/lib/platform-brand';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetCreatorApiPortal, getGetCreatorApiPortalQueryKey, getGetCreatorApiAdminQueryKey,
  useCreateCreatorApiApp, useCreateCreatorApiKey, useRevokeCreatorApiKey,
  useSimulateCreatorApiPayment, useCreateCreatorApiBilling, useManageCreatorApiBilling,
  createCreatorWebsitePayment, useRefreshCreatorApiPayment,
  useStartPaypalCreatorSubscription, useRefreshPaypalCommerce, useCancelPaypalCreatorSubscription,
} from '@workspace/api-client-react';
import type { CreatorApiPortal, CreatorApiPayment, CreatorApiPaymentInputCurrency, CreatorApiPaymentInputMethod } from '@workspace/api-client-react';
import { ArrowLeft, Download, KeyRound, LogIn, Plus, ShieldAlert, Terminal, UserRoundPlus } from 'lucide-react';
import {
  CodeBlock, CopyButton, EmptyState, ErrorState, Pill, SkeletonRows, downloadCsv, errorStatus, errorText,
  formatDate, formatMoney, redirectToStripe, statusTone,
} from './shared';
import './creator-api.css';
import { redirectToPaypal } from '../paypal';

type Tab = 'websites' | 'billing' | 'sandbox' | 'console' | 'docs';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'websites', label: 'Websites & keys' },
  { id: 'billing', label: 'Subscription' },
  { id: 'sandbox', label: 'Transactions' },
  { id: 'console', label: 'Sandbox console' },
  { id: 'docs', label: 'Integration docs' },
];
type Secret = { title: string; value: string; note: string };

function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 2600); return () => clearTimeout(t); }, [msg]);
  return { msg, show: setMsg };
}

export function CreatorApiPortalPage() {
  const qc = useQueryClient();
  const portal = useGetCreatorApiPortal({ query: { queryKey: getGetCreatorApiPortalQueryKey(), refetchInterval: q => { const b = (q.state.data as CreatorApiPortal | undefined)?.billing; return b && b.provider === 'paypal' && !b.active && b.paypalPaymentId ? 10000 : false; } } });
  const [tab, setTab] = useState<Tab>('websites');
  const [secret, setSecret] = useState<Secret | null>(null);
  const toast = useToast();

  // Stripe return: the portal GET reconciles billing, so force a fresh read once.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('billing') === 'success') {
      setTab('billing');
      void qc.invalidateQueries({ queryKey: getGetCreatorApiPortalQueryKey() });
      params.delete('billing');
      window.history.replaceState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
      toast.show('Checking your subscription with Stripe');
    }
    const pp = params.get('paypalSubscription');
    if (pp) {
      setTab('billing');
      if (/^[0-9a-f-]{36}$/i.test(pp)) void qc.invalidateQueries({ queryKey: getGetCreatorApiPortalQueryKey() });
      params.delete('paypalSubscription');
      window.history.replaceState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
      toast.show('Checking your PayPal subscription');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: getGetCreatorApiPortalQueryKey() }),
    qc.invalidateQueries({ queryKey: getGetCreatorApiAdminQueryKey() }),
  ]);

  if (portal.isLoading) return <div className="ca-root"><div className="ca-head"><div><span className="ca-kicker">Creator API</span><h1>Loading your workspace</h1></div></div><SkeletonRows rows={5}/></div>;
  if (portal.isError || !portal.data) {
    const s = errorStatus(portal.error);
    return <div className="ca-root">
      {s === 401 ? <div className="ca-state" data-testid="status-sign-in-required"><LogIn size={20}/><div><strong>Sign in to open the Creator API</strong><span>The API workspace is part of your creator account.</span></div><Link href="/sign-in" className="button button-brand" data-testid="link-sign-in">Sign in</Link></div>
        : s === 403 ? <div className="ca-state" data-testid="status-ineligible"><UserRoundPlus size={20}/><div><strong>An active creator profile is required</strong><span>{errorText(portal.error, 'Create your creator profile in Studio. Once it is active, you can register your websites here.')}</span></div><Link href="/studio" className="button button-brand" data-testid="link-create-profile">Open Creator Studio</Link></div>
        : <ErrorState message="We could not load your API workspace." retry={() => portal.refetch()}/>}
    </div>;
  }
  const data = portal.data;
  const activeKeys = data.keys.filter(k => !k.revokedAt);

  return <div className="ca-root" data-testid="page-creator-api">
    <header className="ca-head">
      <div>
        <Link href="/studio" className="ca-kicker" data-testid="link-back-studio"><ArrowLeft size={11} style={{ display: 'inline', verticalAlign: '-1px' }}/> Creator Studio / Developer</Link>
        <h1>Creator API</h1>
        <p>Show your own published work on your other websites. {data.creatorName}, every key and website here belongs only to your creator account.</p>
      </div>
      <div className="ca-head-actions"><Pill tone="brand" testId="text-market">{data.market}</Pill><Pill tone={data.billing.active ? 'ok' : 'muted'} testId="status-subscription">{data.billing.active ? 'Live content feed active' : 'Live content feed off'}</Pill></div>
    </header>

    <div className="ca-truth" role="note" data-testid="status-live-payments">
      <ShieldAlert size={20}/>
      <div><strong>{data.cardPaymentsEnabled ? 'Live card checkout available' : 'Card checkout temporarily unavailable'}</strong>
        <p>Use your live key to request a card checkout link, send your customer to Stripe, then confirm payment by webhook or API. {data.livePaymentsEnabled ? 'BeSoft mobile money is also available' : 'BeSoft mobile money is temporarily unavailable'}: {isMonetixBrand ? 'Tanzania TZS' : 'Rwanda RWF'}. Payment API access is free. The US$50 subscription is only for the live content feed. Sandbox records never move money.</p>
        <p>Payments are collected by the platform merchant, BESOFT IT, for your content. Reports attribute each payment to your website; this does not automatically transfer funds to your bank or create a withdrawable earnings balance.</p></div>
    </div>

    <div className="ca-metrics">
      <div className="ca-metric"><span>Websites</span><strong data-testid="text-website-count">{data.apps.length}</strong></div>
      <div className="ca-metric"><span>Active keys</span><strong data-testid="text-key-count">{activeKeys.length}</strong></div>
      <div className="ca-metric"><span>Recent payments · live &amp; sandbox</span><strong data-testid="text-payment-count">{data.payments.length}</strong></div>
      <div className="ca-metric"><span>Live content</span><strong>{data.billing.active ? `until ${formatDate(data.billing.expiresAt, false)}` : 'Off'}</strong></div>
    </div>

    {secret && <div className="ca-secret" role="alert" data-testid="panel-secret">
      <strong>{secret.title}</strong>
      <p>{secret.note} This is the only time it is shown. Store it on your server only, never in browser code or a public repository.</p>
      <div className="ca-secret-value"><code data-testid="text-secret">{secret.value}</code><CopyButton value={secret.value} testId="button-copy-secret"/></div>
      <div><button className="button button-outline" onClick={() => setSecret(null)} data-testid="button-dismiss-secret">I saved it, hide</button></div>
    </div>}

    <div className="ca-tabs" role="tablist" aria-label="Creator API sections">
      {TABS.map(t => <button key={t.id} role="tab" aria-selected={tab === t.id} className="ca-tab" onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}>{t.label}</button>)}
    </div>

    {tab === 'websites' && <WebsitesTab data={data} onSecret={setSecret} refresh={refresh} toast={toast.show}/>}
    {tab === 'billing' && <BillingTab data={data} refresh={refresh} toast={toast.show}/>}
    {tab === 'sandbox' && <SandboxTab data={data} refresh={refresh} toast={toast.show}/>}
    {tab === 'console' && <ConsoleTab data={data} refresh={refresh}/>}
    {tab === 'docs' && <DocsTab apiBaseUrl={data.apiBaseUrl}/>}
    {toast.msg && <div className="ca-toast" role="status" data-testid="status-toast">{toast.msg}</div>}
  </div>;
}

function WebsitesTab({ data, onSecret, refresh, toast }: { data: CreatorApiPortal; onSecret: (s: Secret) => void; refresh: () => Promise<unknown>; toast: (m: string) => void }) {
  const createApp = useCreateCreatorApiApp();
  const createKey = useCreateCreatorApiKey();
  const revokeKey = useRevokeCreatorApiKey();
  const [form, setForm] = useState({ name: '', websiteUrl: '', webhookUrl: '' });
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    createApp.mutate({ data: { name: form.name.trim(), websiteUrl: form.websiteUrl.trim(), webhookUrl: form.webhookUrl.trim() || null } }, {
      onSuccess: res => {
        onSecret({ title: `Webhook signing secret for ${res.app.name}`, value: res.webhookSecret, note: 'Use it to verify X-Creator-API-Signature on your webhook endpoint.' });
        setForm({ name: '', websiteUrl: '', webhookUrl: '' });
        void refresh(); toast('Website registered');
      },
    });
  };

  return <div className="ca-grid2">
    <section className="ca-panel">
      <h2>Register a website</h2>
      <p>Each website you own gets its own keys and webhook secret.</p>
      <form className="ca-form" onSubmit={submit}>
        <label className="ca-field">Website name<input required minLength={2} maxLength={80} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="My music site" data-testid="input-app-name"/></label>
        <label className="ca-field">Website URL<input required type="url" maxLength={500} value={form.websiteUrl} onChange={e => setForm({ ...form, websiteUrl: e.target.value })} placeholder="https://example.com" data-testid="input-app-url"/></label>
        <label className="ca-field">Webhook URL <small>optional, HTTPS endpoint on your server</small><input type="url" maxLength={500} value={form.webhookUrl} onChange={e => setForm({ ...form, webhookUrl: e.target.value })} placeholder="https://example.com/hooks/creator-api" data-testid="input-app-webhook"/></label>
        {createApp.isError && <p className="ca-inline-error" role="alert">{errorText(createApp.error, 'Could not register this website.')}</p>}
        <button className="button button-brand" disabled={createApp.isPending} data-testid="button-create-app"><Plus size={14}/>{createApp.isPending ? 'Registering…' : 'Register website'}</button>
      </form>
    </section>
    <section className="ca-panel">
      <h2>Your websites</h2>
      <p>Sandbox and live keys are free. Use a live key for card checkout or supported mobile money. Only live content-feed requests require the US$50/month subscription.</p>
      {(createKey.isError || revokeKey.isError) && <p className="ca-inline-error" role="alert">{errorText(createKey.error ?? revokeKey.error, 'That key action failed. Try again.')}</p>}
      {!data.apps.length ? <EmptyState title="No websites yet" body="Register the first website where you want to show your published work."/> : data.apps.map(app => {
        const keys = data.keys.filter(k => k.appId === app.id);
        return <article className="ca-app" key={app.id} data-testid={`card-app-${app.id}`}>
          <div className="ca-app-head">
            <div><strong>{app.name}</strong><br/><a href={app.websiteUrl} target="_blank" rel="noreferrer noopener">{app.websiteUrl}</a>{app.webhookUrl && <div className="ca-mono">webhook: {app.webhookUrl}</div>}</div>
            <Pill tone={app.enabled ? 'ok' : 'bad'} testId={`status-app-${app.id}`}>{app.enabled ? 'Enabled' : 'Suspended'}</Pill>
          </div>
          <div className="ca-keys">
            {!keys.length && <span className="ca-sub" style={{ margin: 0 }}>No keys yet.</span>}
            {keys.map(k => <div className={`ca-key${k.revokedAt ? ' is-revoked' : ''}`} key={k.id} data-testid={`row-key-${k.id}`}>
              <Pill tone={k.environment === 'live' ? 'brand' : 'muted'}>{k.environment}</Pill>
              <div><span className="ca-mono">{k.prefix}…</span><br/><small>{k.revokedAt ? `Revoked ${formatDate(k.revokedAt)}` : `Last used ${k.lastUsedAt ? formatDate(k.lastUsedAt) : 'never'}`}</small></div>
              {!k.revokedAt && (confirmRevoke === k.id
                ? <span className="ca-row-actions"><button className="button button-outline" disabled={revokeKey.isPending} onClick={() => revokeKey.mutate({ keyId: k.id }, { onSuccess: () => { setConfirmRevoke(null); void refresh(); toast('Key revoked'); } })} data-testid={`button-confirm-revoke-${k.id}`}>Revoke now</button><button className="ca-copy" onClick={() => setConfirmRevoke(null)} data-testid={`button-cancel-revoke-${k.id}`}>Keep</button></span>
                : <button className="ca-copy" onClick={() => setConfirmRevoke(k.id)} data-testid={`button-revoke-${k.id}`}>Revoke</button>)}
            </div>)}
          </div>
          <div className="ca-row-actions">
            <button className="button button-outline" disabled={!app.enabled || createKey.isPending} onClick={() => createKey.mutate({ appId: app.id, data: { environment: 'sandbox' } }, { onSuccess: r => { onSecret({ title: `Sandbox key for ${app.name}`, value: r.secret, note: 'Sandbox key: free, test data only.' }); void refresh(); } })} data-testid={`button-create-sandbox-key-${app.id}`}><KeyRound size={14}/>New sandbox key</button>
            <button className="button button-outline" disabled={!app.enabled || createKey.isPending} onClick={() => createKey.mutate({ appId: app.id, data: { environment: 'live' } }, { onSuccess: r => { onSecret({ title: `Live API key for ${app.name}`, value: r.secret, note: 'Use this server-side key for live card checkout and supported mobile money, without a Payment API subscription. Live content-feed requests separately require the US$50/month plan.' }); void refresh(); } })} data-testid={`button-create-live-key-${app.id}`}><KeyRound size={14}/>New live key</button>
          </div>
          {!data.billing.active && <span className="ca-sub" style={{ margin: 0 }}>Live keys are free. Live content feed calls need the subscription (402 without it).</span>}
        </article>;
      })}
    </section>
  </div>;
}

function BillingTab({ data, refresh, toast }: { data: CreatorApiPortal; refresh: () => Promise<unknown>; toast: (m: string) => void }) {
  const create = useCreateCreatorApiBilling();
  const manage = useManageCreatorApiBilling();
  const ppStart = useStartPaypalCreatorSubscription();
  const ppRefresh = useRefreshPaypalCommerce();
  const ppCancel = useCancelPaypalCreatorSubscription();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const ppBusy = ppStart.isPending || ppRefresh.isPending || ppCancel.isPending;
  const [err, setErr] = useState<string | null>(null);
  const go = (url: string | null | undefined) => { if (!redirectToStripe(url)) setErr('Billing link was not a valid Stripe page. Nothing was charged.'); };
  const b = data.billing;
  const isPp = b.provider === 'paypal';
  const ppPending = !b.active && !!b.paypalPaymentId;
  const startPp = () => { setErr(null); ppStart.mutate(undefined, {
    onSuccess: r => { void refresh(); if (r.status === 'active') { toast('PayPal subscription active'); return; } if (!redirectToPaypal(r.approvalUrl)) setErr('PayPal link was not valid. Nothing was charged.'); },
    onError: e => { void refresh(); setErr(errorText(e, 'Could not open PayPal.')); } }); };
  const refreshPp = () => { if (!b.paypalPaymentId) return; setErr(null); ppRefresh.mutate({ paymentId: b.paypalPaymentId }, {
    onSuccess: r => { void refresh(); toast(`PayPal status: ${r.status}`); }, onError: e => setErr(errorText(e, 'Could not check PayPal.')) }); };
  const cancelPp = () => { setErr(null); ppCancel.mutate(undefined, {
    onSuccess: () => { setConfirmCancel(false); void refresh(); toast('Renewal cancelled. Access stays until the paid period ends.'); },
    onError: e => setErr(errorText(e, 'Cancel not confirmed. Try again.')) }); };
  return <section className="ca-panel">
    <div className="ca-billing">
      <div className="ca-price" data-testid="text-price">{formatMoney(b.amountMinor, b.currency)}<small> / {b.interval}</small></div>
      <div>
        <h2>Live content API subscription</h2>
        <p className="ca-sub" style={{ margin: 0 }}>The only paid item here. It allows live GET /content requests so your websites can read your published feed. Recurring monthly until you cancel. Keys, sandbox and the Payment API carry no separate fee. BeSoft mobile money does not require this subscription.</p>
        <div style={{ marginTop: 8 }}>{b.active
          ? <Pill tone="ok" testId="status-billing">Active{isPp ? ' via PayPal' : b.provider === 'stripe' ? ' via Stripe' : ''} · renews or ends {formatDate(b.expiresAt, false)}</Pill>
          : ppPending ? <Pill tone="muted" testId="status-billing">PayPal approval pending</Pill>
          : <Pill tone="muted" testId="status-billing">Not subscribed</Pill>}</div>
      </div>
      <div className="ca-row-actions">
        {isPp ? <>
          {(b.active || ppPending) && <button className="button button-outline" disabled={ppBusy || !b.paypalPaymentId} onClick={refreshPp} data-testid="button-refresh-paypal">{ppRefresh.isPending ? 'Checking…' : 'Refresh'}</button>}
          {ppPending && <button className="button button-brand" disabled={ppBusy} onClick={startPp} data-testid="button-resume-paypal">{ppStart.isPending ? 'Opening…' : 'Resume PayPal'}</button>}
          {b.active && (confirmCancel
            ? <><button className="button button-brand" disabled={ppBusy} onClick={cancelPp} data-testid="button-confirm-cancel-paypal">{ppCancel.isPending ? 'Cancelling…' : 'Confirm cancel renewal'}</button><button className="ca-copy" onClick={() => setConfirmCancel(false)} data-testid="button-keep-paypal">Keep</button></>
            : <button className="button button-outline" disabled={ppBusy} onClick={() => setConfirmCancel(true)} data-testid="button-cancel-paypal">Cancel renewal</button>)}
        </> : b.active
          ? <button className="button button-brand" disabled={manage.isPending} onClick={() => { setErr(null); manage.mutate(undefined, { onSuccess: r => go(r.url), onError: e => setErr(errorText(e, 'Could not open billing management.')) }); }} data-testid="button-manage-billing">{manage.isPending ? 'Opening…' : 'Manage or cancel'}</button>
          : <button className="button button-brand" disabled={!b.available || create.isPending} onClick={() => { setErr(null); create.mutate(undefined, { onSuccess: r => go(r.url), onError: e => setErr(errorText(e, 'Could not start checkout.')) }); }} data-testid="button-subscribe">{create.isPending ? 'Opening Stripe…' : b.available ? 'Subscribe with Stripe' : 'Not available yet'}</button>}
        {!b.active && !isPp && b.paypalAvailable && <button className="button button-outline" disabled={ppBusy} onClick={startPp} data-testid="button-subscribe-paypal">{ppStart.isPending ? 'Opening PayPal…' : 'PayPal · US$50/month'}</button>}
      </div>
    </div>
    {err && <p className="ca-inline-error" role="alert" style={{ marginTop: 12 }} data-testid="text-billing-error">{err}</p>}
    <p className="ca-sub" style={{ marginTop: 14 }}>US$50/month, auto-renewing. Cancel renewal here; access lasts until your paid period ends.</p>
  </section>;
}

function paymentsCsv(payments: CreatorApiPayment[], apps: CreatorApiPortal['apps']) {
  const name = (id: string) => apps.find(a => a.id === id)?.name ?? id;
  downloadCsv(`creator-api-sandbox-${new Date().toISOString().slice(0, 10)}.csv`,
    ['id', 'website', 'environment', 'amount', 'currency', 'method', 'reference', 'status', 'webhook', 'created'],
    payments.map(p => [p.id, name(p.appId), p.environment, formatMoney(p.amountMinor, p.currency), p.currency, p.method, p.reference, p.status, p.webhookStatus, p.createdAt]));
}

function SandboxTab({ data, refresh, toast }: { data: CreatorApiPortal; refresh: () => Promise<unknown>; toast: (m: string) => void }) {
  const simulate = useSimulateCreatorApiPayment();
  const checkPayment = useRefreshCreatorApiPayment();
  const [busy, setBusy] = useState<string | null>(null);
  const name = (id: string) => data.apps.find(a => a.id === id)?.name ?? '—';
  const sorted = useMemo(() => [...data.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [data.payments]);
  const run = (paymentId: string, status: 'succeeded' | 'failed', retry = false) => {
    setBusy(paymentId);
    simulate.mutate({ paymentId, data: { status } }, { onSuccess: () => { void refresh(); toast(retry ? 'Webhook resent with the same event id' : `Marked ${status} (sandbox)`); }, onSettled: () => setBusy(null) });
  };
  return <section className="ca-panel">
    <div className="ca-app-head"><div><h2>Transactions</h2><p className="ca-sub">Your most recent 200 payments. Live mobile-money status is verified with BeSoft. Simulate only sandbox records, which never move real money. Webhook receivers must deduplicate event IDs.</p></div>
      <button className="button button-outline" disabled={!sorted.length} onClick={() => paymentsCsv(sorted, data.apps)} data-testid="button-export-payments"><Download size={14}/>CSV (recent 200)</button></div>
    {simulate.isError && <p className="ca-inline-error" role="alert">{errorText(simulate.error, 'Simulation failed.')}</p>}
    {checkPayment.isError && <p className="ca-inline-error" role="alert">{errorText(checkPayment.error, 'Could not refresh the existing payment. Do not pay again.')}</p>}
    {!sorted.length ? <EmptyState title="No sandbox payments yet" body="Create one from the Sandbox console or with your sandbox key via POST /payments."/> :
      <div className="ca-table-wrap"><table className="ca-table">
        <thead><tr><th>Created</th><th>Website</th><th>Reference</th><th>Method</th><th>Amount</th><th>Status</th><th>Webhook</th><th>Actions</th></tr></thead>
        <tbody>{sorted.map(p => <tr key={p.id} data-testid={`row-payment-${p.id}`}>
          <td>{formatDate(p.createdAt)}</td><td>{name(p.appId)}</td><td className="ca-mono">{p.reference}</td>
          <td>{p.method === 'card' ? 'Card' : 'Mobile money'}<br/><Pill tone={p.environment === 'live' ? 'ok' : 'muted'}>{p.environment}{p.provider ? ` · ${p.provider}` : ''}</Pill></td><td>{formatMoney(p.amountMinor, p.currency)}</td>
          <td><Pill tone={statusTone(p.status)}>{p.status}</Pill></td><td><Pill tone={statusTone(p.webhookStatus)}>{p.webhookStatus}</Pill></td>
          <td>{p.environment === 'live' ? <button className="ca-copy" disabled={checkPayment.isPending}
            onClick={() => checkPayment.mutate({ paymentId: p.id }, { onSuccess: () => { void refresh(); toast('Existing payment checked; no new debit requested'); } })}>Check payment</button> : p.status === 'pending' ? <span className="ca-row-actions">
            <button className="ca-copy" disabled={busy === p.id} onClick={() => run(p.id, 'succeeded')} data-testid={`button-simulate-success-${p.id}`}>Succeed</button>
            <button className="ca-copy" disabled={busy === p.id} onClick={() => run(p.id, 'failed')} data-testid={`button-simulate-fail-${p.id}`}>Fail</button>
          </span> : p.webhookStatus === 'failed' ? <button className="ca-copy" disabled={busy === p.id} onClick={() => run(p.id, p.status as 'succeeded' | 'failed', true)} data-testid={`button-retry-webhook-${p.id}`}>Retry webhook</button> : <span className="ca-sub">Final</span>}</td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}

function ConsoleTab({ data, refresh }: { data: CreatorApiPortal; refresh: () => Promise<unknown> }) {
  const createKey = useCreateCreatorApiKey();
  const enabledApps = data.apps.filter(a => a.enabled);
  const [appId, setAppId] = useState(enabledApps[0]?.id ?? '');
  // Ephemeral: lives only in component memory, never persisted or logged.
  const [key, setKey] = useState('');
  const [form, setForm] = useState({ amount: '12.50', currency: 'USD' as CreatorApiPaymentInputCurrency, method: 'mobile_money' as CreatorApiPaymentInputMethod, reference: `order-${Math.floor(Math.random() * 90000 + 10000)}` });
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  if (!enabledApps.length) return <section className="ca-panel"><h2>Sandbox console</h2><EmptyState title="Register a website first" body="The console sends sandbox requests on behalf of one of your enabled websites."/></section>;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return;
    const exp = form.currency === 'RWF' ? 0 : 2;
    const amountMinor = Math.round(Number(form.amount) * 10 ** exp);
    if (!Number.isFinite(amountMinor) || amountMinor < 1) { setResult({ ok: false, text: 'Enter an amount above zero.' }); return; }
    setPending(true); setResult(null);
    try {
      const payment = await createCreatorWebsitePayment({ amountMinor, currency: form.currency, method: form.method, reference: form.reference.trim() },
        { headers: { Authorization: `Bearer ${key.trim()}`, 'Idempotency-Key': crypto.randomUUID() } });
      setResult({ ok: true, text: JSON.stringify(payment, null, 2) });
      void refresh();
    } catch (err) {
      const s = errorStatus(err);
      setResult({ ok: false, text: `HTTP ${s ?? 'error'}: ${errorText(err, s === 401 ? 'Key missing, invalid or revoked.' : s === 403 ? 'Website suspended or key not allowed.' : s === 409 ? 'Idempotency conflict.' : s === 429 ? 'Rate limited, slow down.' : 'Request failed.')}` });
    } finally { setPending(false); }
  };

  return <div className="ca-grid2">
    <section className="ca-panel">
      <h2>Sandbox console</h2>
      <p>Sends a real sandbox request to POST /payments. Sandbox only; live payment requests are not possible here.</p>
      <div className="ca-form">
        <label className="ca-field">Website<select value={appId} onChange={e => { setAppId(e.target.value); setKey(''); }} data-testid="select-console-app">{enabledApps.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <div className="ca-row-actions">
          <button type="button" className="button button-outline" disabled={createKey.isPending || !appId} onClick={() => createKey.mutate({ appId, data: { environment: 'sandbox' } }, { onSuccess: r => { setKey(r.secret); void refresh(); } })} data-testid="button-console-key"><KeyRound size={14}/>{key ? 'Key ready · make another' : 'Create one-time sandbox key'}</button>
          {key && <Pill tone="ok" testId="status-console-key">Key held in memory</Pill>}
        </div>
        {createKey.isError && <p className="ca-inline-error">{errorText(createKey.error, 'Could not create a sandbox key.')}</p>}
        <p className="ca-sub" style={{ margin: 0 }}>The key is kept only until you leave this page. Revoke unused console keys under Websites & keys.</p>
      </div>
    </section>
    <section className="ca-panel">
      <form className="ca-form" onSubmit={send}>
        <div className="ca-grid2">
          <label className="ca-field">Amount<input inputMode="decimal" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} data-testid="input-console-amount"/></label>
          <label className="ca-field">Currency<select value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value as CreatorApiPaymentInputCurrency })} data-testid="select-console-currency">{['USD', 'EUR', 'RWF', 'TZS'].map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        <label className="ca-field">Method<select value={form.method} onChange={e => setForm({ ...form, method: e.target.value as CreatorApiPaymentInputMethod })} data-testid="select-console-method"><option value="mobile_money">Mobile money</option><option value="card">Card</option></select></label>
        <label className="ca-field">Reference<input required maxLength={120} value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} data-testid="input-console-reference"/></label>
        <button className="button button-brand" disabled={!key || pending} data-testid="button-console-send"><Terminal size={14}/>{pending ? 'Sending…' : 'Send sandbox payment'}</button>
        {result && <div className="ca-code" data-testid="text-console-result"><pre style={{ color: result.ok ? undefined : '#f2b8b8' }}>{result.text}</pre></div>}
      </form>
    </section>
  </div>;
}

function DocsTab({ apiBaseUrl }: { apiBaseUrl: string }) {
  const base = apiBaseUrl.replace(/\/$/, '');
  return <section className="ca-panel ca-docs">
    <div><h2>Integration docs</h2><p>Call the API from your server. Keys and webhook secrets never belong in browser code.</p></div>
    <div><h3>1. Read your content feed</h3><p>Returns your published items with metadata, permalink and official embeds only. Raw protected uploads are never exposed. API reads are not counted as qualified reward views.</p>
      <CodeBlock testId="content" code={`curl "${base}/content?page=1" \\\n  -H "Authorization: Bearer $CREATOR_API_KEY"`}/></div>
    <div><h3>2. Create a sandbox payment</h3><p>Methods: mobile_money or card. Currencies: USD, EUR, RWF, TZS. amountMinor uses ISO currency minor units: USD, EUR and TZS use two decimal places; RWF uses whole francs. For example, 100 TZS is amountMinor 10000 and 100 RWF is amountMinor 100. Always reuse the same Idempotency-Key when retrying the same order.</p>
      <CodeBlock testId="payment" code={`curl -X POST "${base}/payments" \\\n  -H "Authorization: Bearer $CREATOR_API_SANDBOX_KEY" \\\n  -H "Idempotency-Key: order-1042-attempt-1" \\\n  -H "Content-Type: application/json" \\\n  -d '{"amountMinor":1250,"currency":"USD","method":"mobile_money","reference":"order-1042"}'`}/></div>
    <div><h3>3. Check a payment</h3><CodeBlock testId="payment-get" code={`curl "${base}/payments/{id}" \\\n  -H "Authorization: Bearer $CREATOR_API_SANDBOX_KEY"`}/>
      <p>Set sandbox results from Transactions. For live BeSoft mobile money, send a live key, method mobile_money, countryCode {isMonetixBrand ? 'TZ, currency TZS' : 'RW, currency RWF'}, and payerPhone with country code. Minimum is 100 whole currency units; TZS amountMinor must be divisible by 100. Poll the returned payment ID until succeeded or failed before fulfilling your order. A pending request is not a payment confirmation. Never create another payment merely because confirmation is delayed.</p>
      <CodeBlock testId="live-mobile-money" code={`curl -X POST "${base}/payments" \\\n  -H "Authorization: Bearer $CREATOR_API_LIVE_KEY" \\\n  -H "Idempotency-Key: order-rw-1042-attempt-1" \\\n  -H "Content-Type: application/json" \\\n  -d '{"amountMinor":1000,"currency":"RWF","method":"mobile_money","countryCode":"RW","payerPhone":"25078XXXXXXX","reference":"order-1042"}'`}/>
      {isMonetixBrand && <p>For Tanzania use countryCode TZ, currency TZS, a 255 phone number and amountMinor 100000 for 1,000 TZS. PlayPawa is excluded from the API.</p>}</div>
    <div><h3>Live card payments — three steps</h3>
      <ol><li>From your server, request a payment using your live API key and a unique Idempotency-Key.</li>
        <li>Redirect the customer to the returned <span className="ca-mono">checkoutUrl</span>. Stripe securely handles their card.</li>
        <li>Fulfil only when your signed webhook or authenticated GET /payments/:id reports succeeded. A browser return is not proof of payment.</li></ol>
      <CodeBlock testId="live-card" code={`curl -X POST "${base}/payments" \\\n  -H "Authorization: Bearer $CREATOR_API_LIVE_KEY" \\\n  -H "Idempotency-Key: order-1043-attempt-1" \\\n  -H "Content-Type: application/json" \\\n  -d '{"amountMinor":100,"currency":"EUR","method":"card","reference":"order-1043"}'`}/>
      <p>Minimum: €1, US$1, 1,000 RWF or 3,000 TZS. Amounts use currency minor units (100 = €1; 1000 = 1,000 RWF; 300000 = 3,000 TZS). Customers return to your registered website with qtone_payment and checkout query parameters. Reuse the same request and Idempotency-Key to recover the same checkout, not create another payment.</p>
      <p>Keep API keys on your server. Never collect card numbers yourself. Refunds are reported as refunded; payment records remain available in Transactions. BESOFT IT is the collection merchant; cash-outs remain a separate process.</p></div>
    <div><h3>4. Verify webhooks</h3>
      <ul><li>POST with a JSON body to your webhook URL on the same origin as your registered HTTPS website.</li><li>Headers: X-Creator-API-Signature, X-Creator-API-Timestamp and X-Creator-API-Event-Id. The event id also appears as <span className="ca-mono">id</span> in the JSON body.</li><li>Signature = HMAC SHA256 with your webhook secret over <span className="ca-mono">timestamp + "." + exact raw body</span>.</li><li>Reject timestamps older than five minutes and ignore event ids you have already processed. Retries reuse the same event id.</li></ul>
      <CodeBlock testId="webhook" code={`import crypto from "node:crypto";\n\nfunction verify(rawBody, headers, secret) {\n  const ts = headers["x-creator-api-timestamp"];\n  const sig = headers["x-creator-api-signature"];\n  if (typeof ts !== "string" || !/^\\d+$/.test(ts)) return false;\n  if (typeof sig !== "string" || !/^[a-f0-9]{64}$/.test(sig)) return false;\n  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;\n  const expected = crypto.createHmac("sha256", secret)\n    .update(\`\${ts}.\${rawBody}\`).digest();\n  return crypto.timingSafeEqual(Buffer.from(sig, "hex"), expected);\n}\n// Then dedupe on the JSON event id before acting.`}/></div>
    <div><h3>Errors</h3><div className="ca-codes">
      <div><b>400</b>Invalid country, number, currency or amount</div><div><b>401</b>Missing, invalid or revoked key</div><div><b>402</b>Live content feed needs the subscription</div><div><b>403</b>Website suspended or live method unsupported</div><div><b>409</b>Idempotency-Key reused with a different body</div><div><b>429</b>Too many requests, back off and retry</div>
    </div></div>
  </section>;
}
