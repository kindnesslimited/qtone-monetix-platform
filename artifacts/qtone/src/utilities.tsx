import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  useGetQtoneUtilityCatalog, useValidateQtoneUtility, useStartQtoneUtilityOrder,
  useGetQtoneUtilityOrder, getGetQtoneUtilityOrderQueryKey,
  useGetQtoneUtilityPaymentChecks, getGetQtoneUtilityPaymentChecksQueryKey,
  useGetQtoneUtilityChargeQuote, getGetQtoneUtilityChargeQuoteQueryKey,
  useGetQtoneCurrentUser, useCancelQtoneUtilityOrder,
  useClaimQtoneUtilityPayment,
  useQuotePaypalUtility, useRefreshPaypalCommerce,
} from '@workspace/api-client-react';
import type { QtoneUtilityQuoteResponse, QtoneUtilityOrderResponse, PaypalUtilityQuote } from '@workspace/api-client-react';
import { redirectToPaypal, usd } from './paypal';
import './utilities.css';
import { UtilityBundles } from './utility-bundles';
import { UtilityOrderActions } from './utility-order-actions';
import { UtilityPurchaseHistory } from './utility-purchase-history';
import { UtilityElectricityInvoice } from './utility-electricity-invoice';
import { UtilityAccountSetup } from './phone-account';

const ORDER_KEY = 'qtone-utility-order';
const CLAIMS_KEY = 'qtone-utility-claims';
const PAYMENT_PROVIDERS_KEY = 'qtone-utility-payment-providers';
const TERMINAL = ['delivered', 'payment_failed', 'delivery_failed', 'cancelled'];
type Step = 'service' | 'amount' | 'method' | 'pay';
type PaymentProvider = 'mobile_money' | 'besoft' | 'paypal';

function errMsg(e: unknown, fallback: string): string {
  const x = e as { data?: { error?: unknown; message?: unknown }; message?: string } | null;
  const m = x?.data?.error ?? x?.data?.message;
  return typeof m === 'string' && m.length < 240 ? m : fallback;
}
function rwPhone(v: string): string | null {
  const d = v.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  const m = d.match(/^(?:250)?(7[89]\d{7})$/) ?? d.match(/^0(7[89]\d{7})$/);
  return m ? `250${m[1]}` : null;
}
const fmt = (n: number) => n.toLocaleString('en-US');
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : '-');
const label = (s: string) => s.replace(/_/g, ' ');
const store = (v: string | null) => { try { if (v) sessionStorage.setItem(ORDER_KEY, v); else sessionStorage.removeItem(ORDER_KEY); } catch { /* optional */ } };
function savedClaimIds(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(CLAIMS_KEY) || '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id)).slice(0, 12) : [];
  } catch { return []; }
}
function rememberClaimId(id: string) {
  try {
    const ids = [id, ...savedClaimIds().filter(existing => existing !== id)].slice(0, 12);
    localStorage.setItem(CLAIMS_KEY, JSON.stringify(ids));
  } catch { /* optional local recovery list */ }
}
function forgetClaimId(id: string) {
  try { localStorage.setItem(CLAIMS_KEY, JSON.stringify(savedClaimIds().filter(existing => existing !== id))); }
  catch { /* optional local recovery list */ }
  const providers = savedPaymentProviders();
  delete providers[id];
  try { localStorage.setItem(PAYMENT_PROVIDERS_KEY, JSON.stringify(providers)); } catch { /* optional local recovery data */ }
}
function savedPaymentProviders(): Record<string, PaymentProvider> {
  try {
    const value = JSON.parse(localStorage.getItem(PAYMENT_PROVIDERS_KEY) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, PaymentProvider] =>
      /^[a-f0-9-]{36}$/i.test(entry[0]) && ['mobile_money', 'besoft', 'paypal'].includes(String(entry[1]))));
  } catch { return {}; }
}
function savePaymentProvider(id: string, provider: PaymentProvider) {
  try {
    const current = savedPaymentProviders();
    current[id] = provider;
    const recent = Object.entries(current).slice(-12);
    localStorage.setItem(PAYMENT_PROVIDERS_KEY, JSON.stringify(Object.fromEntries(recent)));
  } catch { /* optional recovery data */ }
}
function storedPaymentProvider(id: string): PaymentProvider | null {
  return savedPaymentProviders()[id] ?? null;
}
const clearUrlOrder = () => {
  const url = new URL(window.location.href);
  url.searchParams.delete('orderId');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
};

function accountHint(name: string) {
  const n = name.toLowerCase();
  if (/elec|cash power|power/.test(n)) return 'Meter number';
  if (/tv|decoder|canal|startimes|dstv/.test(n)) return 'Decoder / smartcard number';
  if (/airtime|data|mtn|airtel|bundle/.test(n)) return 'Recipient phone';
  return 'Account number';
}

function Steps({ step }: { step: Step }) {
  const i = ['service', 'amount', 'method', 'pay'].indexOf(step);
  return <ol className="utx-steps" aria-label={`Step ${i + 1} of 4`} data-testid="utility-steps">
    {['Account', 'Amount', 'Method', 'Approve'].map((s, n) => <li key={s} data-on={n === i} data-done={n < i} data-testid={`step-${s.toLowerCase()}`}>{s}</li>)}
  </ol>;
}

export function UtilitiesPage() {
  const [, navigate] = useLocation();
  const member = useGetQtoneCurrentUser();
  const catalog = useGetQtoneUtilityCatalog();
  const paymentChecks = useGetQtoneUtilityPaymentChecks({ query: { queryKey: getGetQtoneUtilityPaymentChecksQueryKey(), enabled: member.data?.signedIn === true } });
  const validate = useValidateQtoneUtility();
  const start = useStartQtoneUtilityOrder();
  const cancel = useCancelQtoneUtilityOrder();
  const [vid, setVid] = useState(() => new URLSearchParams(window.location.search).get('service') ?? '');
  const [step, setStep] = useState<Step>('service');
  const [account, setAccount] = useState('');
  const [quote, setQuote] = useState<QtoneUtilityQuoteResponse | null>(null);
  const [quoteAccount, setQuoteAccount] = useState('');
  const validationRevision = useRef(0);
  const submitting = useRef(false);
  const [amount, setAmount] = useState('');
  const [bundleId, setBundleId] = useState('');
  const [payer, setPayer] = useState('');
  const payerEdited = useRef(false);
  const payerMember = useRef<string | null>(null);
  const loginPhone = member.data?.signedIn && member.data.phoneVerified
    ? ((member.data as { verifiedLoginPhone?: string | null }).verifiedLoginPhone ?? '') : '';
  const memberKey = member.data?.signedIn ? String(member.data.memberId ?? '') : '';
  useEffect(() => {
    if (payerMember.current !== memberKey) { payerMember.current = memberKey; payerEdited.current = false; setPayer(''); }
    if (!payerEdited.current && loginPhone) setPayer(current => current || loginPhone);
  }, [memberKey, loginPhone]);
  const [paymentProvider, setPaymentProvider] = useState<PaymentProvider>('mobile_money');
  const paypalAllowed = (catalog.data as { paypalAvailable?: boolean } | undefined)?.paypalAvailable === true;
  const isAirtime = vid === 'airtime';
  const paypalMethodAllowed = paypalAllowed && !isAirtime;
  const paymentProviderAvailable = paymentProvider === 'paypal' ? paypalMethodAllowed
    : paymentProvider === 'besoft' ? catalog.data?.besoftAvailable === true
      : catalog.data?.playpawaAvailable === true;
  const ppQuote = useQuotePaypalUtility();
  const [fx, setFx] = useState<PaypalUtilityQuote | null>(null);
  const [fxFor, setFxFor] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [mtnRecipientConfirmed, setMtnRecipientConfirmed] = useState(false);
  const [err, setErr] = useState('');
  const [orderId, setOrderId] = useState<string>(() => {
    const linkedOrder = new URLSearchParams(window.location.search).get('orderId');
    if (linkedOrder && /^[a-f0-9-]{36}$/i.test(linkedOrder)) return linkedOrder;
    try { return sessionStorage.getItem(ORDER_KEY) ?? ''; } catch { return ''; }
  });
  const [uncertain, setUncertain] = useState(false);
  useEffect(() => {
    document.querySelector<HTMLElement>('[data-workspace-outlet]')?.scrollTo({ top: 0, behavior: 'auto' });
  }, [step, orderId]);

  const services = catalog.data?.services ?? [];
  const svc = services.find(s => s.verticalId === vid);
  const fieldLabel = accountHint(svc?.name ?? '');
  const isStarTimesService = /star[\s_-]?times/i.test(`${vid} ${svc?.name ?? ''}`);
  const isBundleService = vid === 'ers' || isStarTimesService;
  const isPhoneService = vid === 'airtime' || isBundleService;
  const needsMtnRecipientConfirmation = quote?.mtnRecipientVerified === true;
  useEffect(() => {
    if (isAirtime && paymentProvider === 'paypal') {
      setPaymentProvider('mobile_money');
      setFx(null);
      setConfirm(false);
    }
  }, [isAirtime, paymentProvider]);

  const chooseService = (id: string) => {
    validationRevision.current++; setVid(id); setQuote(null); setBundleId(''); setConfirm(false); setMtnRecipientConfirmed(false); setErr(''); setStep('service');
  };

  const doValidate = (ev: React.FormEvent) => {
    ev.preventDefault(); setErr(''); setQuote(null); setConfirm(false); setMtnRecipientConfirmed(false); setBundleId('');
    const revision = ++validationRevision.current;
    const submittedAccount = account.trim();
    validate.mutate({ data: { verticalId: vid, customerAccountNumber: submittedAccount } }, {
      onSuccess: q => {
        if (revision !== validationRevision.current) return;
        setQuote(q); setQuoteAccount(submittedAccount);
        setAmount(q.amountOptions.length === 1 ? String(q.amountOptions[0].amount) : '');
        setBundleId(q.amountOptions.length === 1 && !isStarTimesService ? q.amountOptions[0].bundleId || '' : '');
        setStep('amount');
      },
      onError: e => { if (revision === validationRevision.current) setErr(errMsg(e, 'Account not validated. Not charged.')); },
    });
  };
  const amt = Number(amount);
  const amtOk = !!quote && Number.isInteger(amt) && amt > 0 && (
    isBundleService ? quote.amountOptions.some(o => o.bundleId === bundleId && o.amount === amt)
      : quote.pricingType === 'fixed' ? quote.amountOptions.some(o => o.amount === amt)
      : amt >= quote.minAmount && amt <= quote.maxAmount
  );
  const phone = rwPhone(payer);
  const expired = quote ? Date.parse(quote.expiresAt) < Date.now() : false;
  const previewId = quote?.quoteId ?? '';
  const previewEnabled = !!quote && !expired && amtOk;
  const charge = useGetQtoneUtilityChargeQuote(previewId, { amount: amt }, { query: {
    enabled: previewEnabled, queryKey: getGetQtoneUtilityChargeQuoteQueryKey(previewId, { amount: amt }), retry: false,
  } });
  const preview = previewEnabled && charge.isSuccess && !charge.isFetching && charge.data && charge.data.serviceAmount === amt ? charge.data : null;
  useEffect(() => { setConfirm(false); }, [preview?.totalAmount, preview?.policyVersion]);
  const fxKey = quote ? `${quote.quoteId}:${amt}` : '';
  const fxValid = !!fx && fxFor === fxKey && Date.parse(fx.expiresAt) > Date.now() && !!preview && fx.localAmount === preview.totalAmount;
  useEffect(() => { setFx(null); setConfirm(false); }, [fxKey]);
  const requestFx = () => {
    if (!quote || !amtOk || expired || !preview || ppQuote.isPending) return;
    const key = fxKey; setErr(''); setConfirm(false);
    ppQuote.mutate({ data: { quoteId: quote.quoteId, amount: amt } }, {
      onSuccess: f => { setFx(f); setFxFor(key); },
      onError: e => setErr(errMsg(e, 'PayPal price unavailable. Not charged.')),
    });
  };
  const isPaypal = paymentProvider === 'paypal';
  const selectedBundle = quote?.amountOptions.find(o => o.bundleId === bundleId);
  const bundleLabel = isBundleService && bundleId
    ? `${isStarTimesService && selectedBundle?.duration ? `${selectedBundle.duration} · ` : ''}${(selectedBundle?.label || 'bundle').replace(/_/g, ' ')}`
    : '';
  const busy = start.isPending || cancel.isPending || ppQuote.isPending;

  const pay = async () => {
    if (submitting.current) return;
    if (!quote || !amtOk || !phone || !confirm || (needsMtnRecipientConfirmation && !mtnRecipientConfirmed) || expired || busy || uncertain || !preview || !paymentProviderAvailable) return;
    if (isPaypal && (!fxValid || !fx)) { setConfirm(false); setErr('PayPal price expired. Get a new price.'); return; }
    submitting.current = true;
    setErr('');
    const quoteId = quote.quoteId;
    store(quoteId); // persist before submission so a reload/unmount can still track it
    savePaymentProvider(quoteId, paymentProvider);
    const body = {
      quoteId, amount: amt, payerPhone: phone, paymentProvider, policyVersion: preview.policyVersion,
      ...(bundleId ? { bundleId } : {}),
      ...(isPaypal && fx ? { paypalQuoteId: fx.id } : {}),
      ...(needsMtnRecipientConfirmation ? { recipientConfirmed: mtnRecipientConfirmed } : {}),
    };
    try {
      const o = await start.mutateAsync({ data: body });
      store(o.id);
      savePaymentProvider(o.id, paymentProvider);
      if (isPaypal) {
        if (o.checkoutUrl && redirectToPaypal(o.checkoutUrl)) return;
        if (o.checkoutUrl) setErr('PayPal link was not valid. Not redirected.');
      }
      setOrderId(o.id);
    } catch (e) {
      const notStarted = (e as { data?: { paymentStarted?: boolean } })?.data?.paymentStarted === false;
      if (notStarted) {
        store(null);
        forgetClaimId(quoteId);
        setConfirm(false);
        void charge.refetch();
        setErr(errMsg(e, 'Payment refused. Not charged.'));
      } else {
        setUncertain(true);
        setOrderId(quoteId);
        setErr('We could not confirm the payment. You can try another payment option; the first request may still complete.');
      }
    } finally {
      submitting.current = false;
    }
  };
  const reset = () => {
    validationRevision.current++;
    store(null); clearUrlOrder();
    setOrderId(''); setQuote(null); setAccount(''); setPayer(loginPhone); payerEdited.current = false; setAmount(''); setBundleId('');
    setConfirm(false); setMtnRecipientConfirmed(false); setUncertain(false); setErr(''); setStep('service'); setFx(null);
  };
  const startAnotherPayment = (nextProvider?: PaymentProvider) => {
    if (orderId) rememberClaimId(orderId);
    store(null); clearUrlOrder();
    setOrderId('');
    setQuote(null); setAccount(''); setPayer(loginPhone); payerEdited.current = false; setAmount(''); setBundleId('');
    setConfirm(false); setMtnRecipientConfirmed(false); setUncertain(false); setErr(''); setStep('service'); setFx(null);
    const alternateProvider = nextProvider ?? 'mobile_money';
    setPaymentProvider(alternateProvider);
  };
  const goHome = () => navigate('/');
  const cancelPurchase = async () => {
    if (submitting.current || busy || uncertain) return;
    if (!quote) { reset(); setVid(''); goHome(); return; }
    try {
      await cancel.mutateAsync({ orderId: quote.quoteId });
      reset(); setVid(''); goHome();
    } catch (e) {
      setErr(errMsg(e, 'Cancel not confirmed. Check before paying again.'));
      if ((e as { status?: number })?.status === 409) { store(quote.quoteId); setOrderId(quote.quoteId); }
    }
  };

  if (!orderId && !member.data?.signedIn) return <div className="ut utx" data-testid="page-utilities">
    <section className="ut-card">
      <h1 className="utx-h">Sign in to pay</h1>
      {member.isLoading ? <div className="ut-skel"/> : member.isError
        ? <div role="alert"><p>Account check failed.</p><button className="ut-btn" data-testid="button-retry-member" onClick={() => member.refetch()}>Retry</button></div>
        : <div className="utx-actions"><Link className="ut-btn utx-link" href="/sign-in" data-testid="link-sign-in">Sign in</Link><Link className="ut-btn alt utx-link" href="/" data-testid="link-home">Home</Link></div>}
    </section>
  </div>;

  if (orderId) return <div className="ut utx" data-testid="page-utilities">
    <UtilityPurchaseHistory onSelect={id => { setOrderId(id); store(id); }}/>
    <OrderStatus key={orderId} orderId={orderId} uncertainNote={uncertain ? err : ''} onReset={reset} onHome={goHome} onTryAnother={startAnotherPayment}/>
  </div>;

  return <div className="ut utx" data-testid="page-utilities">
    <div className="utx-top">
      <h1 className="utx-h">Pay a bill</h1>
      <Steps step={step}/>
    </div>

    {step === 'service' && <>
    <form className="ut-card utx-card" onSubmit={doValidate} aria-busy={validate.isPending}>
      {catalog.isLoading && <div aria-label="Loading services"><div className="ut-skel"/><div className="ut-skel"/></div>}
      {catalog.isError && <div className="ut-alert bad" role="alert">Services unavailable. <button type="button" className="ut-btn alt" onClick={() => catalog.refetch()} data-testid="button-retry-catalog">Retry</button></div>}
      {catalog.data && services.length === 0 && <div className="ut-alert">No services right now.</div>}
      <div className="ut-services utx-services" role="group" aria-label="Services">
        {services.map(s => <button type="button" key={s.verticalId} className="ut-service" aria-pressed={vid === s.verticalId} data-testid={`button-service-${s.verticalId}`} onClick={() => chooseService(s.verticalId)}>{s.name}</button>)}
      </div>
      {vid && <label className="ut-field"><span>{fieldLabel}</span>
        <input value={account} data-testid="input-account" onChange={e => { validationRevision.current++; setAccount(e.target.value); setQuote(null); setBundleId(''); setConfirm(false); setMtnRecipientConfirmed(false); }} minLength={3} maxLength={80} required autoComplete="off" inputMode={isPhoneService ? 'tel' : 'text'} placeholder={isPhoneService ? '0788 000 000' : undefined}/>
      </label>}
      {err && <div className="ut-alert bad" role="alert">{err}</div>}
      <div className="utx-actions">
        <button type="button" className="ut-btn alt" onClick={() => void cancelPurchase()} disabled={busy} data-testid="button-cancel">Cancel</button>
        <button className="ut-btn" type="submit" disabled={!vid || busy || validate.isPending || account.trim().length < 3} data-testid="button-validate">{validate.isPending ? 'Checking…' : 'Next'}</button>
      </div>
    </form>
    <details className="utx-more utx-details" data-testid="details-utility-more">
      <summary data-testid="summary-utility-details">Details · history and saved checks</summary>
      <p className="utx-note">Account check is free. You are charged only after you approve and press Pay on the last step.</p>
      <UtilityPurchaseHistory onSelect={id => { setOrderId(id); store(id); }}/>
      {(paymentChecks.data?.length || savedClaimIds().length) > 0 && <section className="ut-card utx-card ut-claim-history" aria-label="Saved payment checks">
        <strong>Saved payment checks</strong>
        <p>Open an unresolved payment to check it or update your claim.</p>
        {paymentChecks.isError && <p role="alert">Could not load account payment checks. Locally saved references remain available.</p>}
        {(paymentChecks.data ?? []).map(order => <button type="button" key={order.id} className="ut-claim-ref" onClick={() => { setOrderId(order.id); store(order.id); }}>
          {order.serviceName} · {fmt(order.amount)} {order.currencyCode} <span>{label(order.status)} · Open</span>
        </button>)}
        {savedClaimIds().filter(id => !paymentChecks.data?.some(order => order.id === id)).map(id => <button type="button" key={id} className="ut-claim-ref" onClick={() => { setOrderId(id); store(id); }}>
          Payment {id.slice(0, 8).toUpperCase()} <span>Open claim</span>
        </button>)}
      </section>}
      {paymentChecks.isError && savedClaimIds().length === 0 && <div className="ut-alert" role="status">
        Saved payment checks are unavailable right now. Keep this browser order reference and try again later.
      </div>}
    </details>
    </>}

    {step === 'amount' && quote && <section className="ut-card utx-card" aria-live="polite">
      <div className="utx-summary"><strong>{quote.serviceName}</strong><span>{quoteAccount}{quote.recipientName ? ` · ${quote.recipientName}` : ''}</span></div>
      {expired && <div className="ut-alert bad" role="alert">Quote expired. Go back and validate again.</div>}
      {isPhoneService && !quote.recipientName && <div className="ut-alert" role="note">No owner name returned. Check <strong>{quoteAccount}</strong>.</div>}
      {isBundleService ? (quote.amountOptions.some(o => o.bundleId)
        ? <details className="utx-more" open={!bundleId}>
            <summary>{bundleId ? `${bundleLabel} · ${fmt(amt)} RWF` : 'Choose a bundle'}</summary>
            <UtilityBundles key={quote.quoteId} options={quote.amountOptions} selectedId={bundleId}
              typeLabel={isStarTimesService ? 'bouquet' : 'bundle'}
              onFilterChange={() => { setBundleId(''); setAmount(''); setConfirm(false); }}
              onSelect={o => { setBundleId(o.bundleId || ''); setAmount(String(o.amount)); setConfirm(false); }}/>
          </details>
        : <div className="ut-alert">{isStarTimesService ? 'No selectable daily, weekly or monthly bouquet was returned for this decoder. No payment is available.' : 'No bundles for this number.'}</div>)
        : quote.pricingType === 'fixed'
        ? <div className="ut-bundle-options" role="group" aria-label="Available amounts">
            {quote.amountOptions.map(o => <button type="button" key={`${o.amount}-${o.currencyCode}`} className="ut-bundle-option" aria-pressed={amt === o.amount} data-testid={`button-amount-${o.amount}`} onClick={() => { setAmount(String(o.amount)); setConfirm(false); }}>
              <strong>{o.label || 'Amount'}</strong><span>{fmt(o.amount)} {o.currencyCode}</span>
            </button>)}
          </div>
        : <label className="ut-field"><span>Amount (RWF) · {fmt(quote.minAmount)}–{fmt(quote.maxAmount)}</span><input type="number" inputMode="numeric" step={1} min={quote.minAmount} max={quote.maxAmount} value={amount} data-testid="input-amount" onChange={e => { setAmount(e.target.value); setConfirm(false); }}/></label>}
      {err && <div className="ut-alert bad" role="alert">{err}</div>}
      <div className="utx-actions">
        <button type="button" className="ut-btn alt" onClick={() => { setStep('service'); setErr(''); }} disabled={busy} data-testid="button-back">Back</button>
        <button type="button" className="ut-btn alt" onClick={() => void cancelPurchase()} disabled={busy} data-testid="button-cancel">{cancel.isPending ? 'Cancelling…' : 'Cancel'}</button>
        <button type="button" className="ut-btn" disabled={!amtOk || expired || busy} onClick={() => { setErr(''); setStep('method'); }} data-testid="button-next">Next</button>
      </div>
    </section>}

    {step === 'method' && quote && <section className="ut-card utx-card" aria-live="polite" data-testid="section-method">
      <div className="utx-summary"><strong>{quote.serviceName}{bundleLabel ? ` · ${bundleLabel}` : ''}</strong><span>{quoteAccount}{preview ? ` · ${fmt(preview.totalAmount)} RWF` : ''}</span></div>
      {!preview && charge.isError && <div className="ut-alert bad" role="alert">Total unavailable. Not charged. <button type="button" className="ut-btn alt" onClick={() => charge.refetch()} data-testid="button-retry-total-method">Retry</button></div>}
      {expired && <div className="ut-alert bad" role="alert">Quote expired. Go back.</div>}
      <div className="utx-two">
        <label className="ut-field"><span>Pay with</span>
          <select aria-label="Payment method" value={paymentProvider} data-testid="select-provider"
            onChange={e => { setPaymentProvider(e.target.value as PaymentProvider); setConfirm(false); setErr(''); }}>
            <option value="mobile_money" disabled={catalog.data?.playpawaAvailable !== true}>Mopay Mobile Money{catalog.data?.playpawaAvailable !== true ? ' (temporarily unavailable)' : ''}</option>
            {paypalMethodAllowed && <option value="paypal">Card / PayPal (USD)</option>}
          </select>
        </label>
        <label className="ut-field"><span>{isPaypal ? 'Contact phone (receipt)' : 'Paying MoMo phone'}</span>
          <input type="tel" inputMode="tel" autoComplete="tel" value={payer} data-testid="input-payer" onChange={e => { payerEdited.current = true; setPayer(e.target.value); setConfirm(false); }} placeholder="078 000 0000" maxLength={24}/>
          {payer && !phone && <small role="alert">Use an MTN 078/079 number.</small>}
        </label>
      </div>
      {!paymentProviderAvailable && catalog.data && <div className="ut-alert bad" role="alert">This payment method is temporarily unavailable.</div>}
      {isPaypal && paymentProviderAvailable && <div className="ut-alert" data-testid="paypal-fx">
        {fxValid && fx ? <>
          <strong data-testid="text-paypal-usd">{usd(fx.amountMinor)} · {fmt(fx.localAmount)} RWF</strong>
          <details><summary>Exchange rate</summary><small>1 USD = {fmt(Math.round(fx.rate * 100) / 100)} RWF · {new Date(fx.rateDate).toLocaleDateString()}. Price expires {new Date(fx.expiresAt).toLocaleTimeString()}.</small></details>
        </> : <><span>Get your USD total.</span>{' '}
          <button type="button" className="ut-btn alt" disabled={!preview || !amtOk || expired || ppQuote.isPending} onClick={requestFx} data-testid="button-paypal-quote">{ppQuote.isPending ? 'Getting price…' : fx ? 'Price expired · refresh' : 'Get USD price'}</button></>}
      </div>}
      {err && <div className="ut-alert bad" role="alert">{err}</div>}
      <div className="utx-actions">
        <button type="button" className="ut-btn alt" onClick={() => { setStep('amount'); setErr(''); }} disabled={busy} data-testid="button-back">Back</button>
        <button type="button" className="ut-btn alt" onClick={() => void cancelPurchase()} disabled={busy} data-testid="button-cancel">{cancel.isPending ? 'Cancelling…' : 'Cancel'}</button>
        <button type="button" className="ut-btn" disabled={!phone || expired || busy || !preview || !paymentProviderAvailable || (isPaypal && !fxValid)} onClick={() => { setConfirm(false); setErr(''); setStep('pay'); }} data-testid="button-next-approve">Next</button>
      </div>
    </section>}

    {step === 'pay' && quote && <section className="ut-card utx-card" aria-live="polite" data-testid="section-approve">
      <div className="utx-total" data-testid="charge-preview">
        <span>{quote.serviceName}{bundleLabel ? ` · ${bundleLabel}` : ''} · {quoteAccount}</span>
        {preview ? <>
          <strong data-testid="text-charge-total">{fmt(preview.totalAmount)} RWF</strong>
          <small>{fmt(preview.serviceAmount)} + {fmt(preview.serviceCharge)} service charge</small>
        </> : charge.isError
          ? <div className="ut-alert bad" role="alert">Total unavailable. Not charged. <button type="button" className="ut-btn alt" onClick={() => charge.refetch()} data-testid="button-retry-total">Retry</button></div>
          : <div className="ut-skel" aria-busy="true" aria-label="Calculating total"/>}
      </div>
      {needsMtnRecipientConfirmation && <div className="ut-alert" role="status" data-testid="mtn-recipient-verification">
        <label className="utx-consent">
          <input type="checkbox" checked={mtnRecipientConfirmed} data-testid="checkbox-mtn-recipient"
            onChange={e => { setMtnRecipientConfirmed(e.target.checked); setConfirm(false); }}/>
          <span>I confirm the recipient below.</span>
        </label>
        Recipient: <strong>{quote.recipientName}</strong> · {quote.mtnRecipientPhone || quoteAccount}
      </div>}
      {expired && <div className="ut-alert bad" role="alert">Quote expired. Go back.</div>}
      <dl className="utx-recap" data-testid="text-payment-recap">
        <div><dt>Recipient</dt><dd>{quoteAccount}{quote.recipientName ? ` · ${quote.recipientName}` : ''}</dd></div>
        <div><dt>Pay with</dt><dd>{isPaypal ? 'Card / PayPal (USD)' : 'Mopay Mobile Money'} · {payer}</dd></div>
      </dl>
      {isPaypal && !fxValid && <div className="ut-alert bad" role="alert">PayPal price expired. Go back to get a new price.</div>}
      {!paymentProviderAvailable && catalog.data && <div className="ut-alert bad" role="alert">This payment method is temporarily unavailable.</div>}
      <label className="utx-consent"><input type="checkbox" checked={confirm} data-testid="checkbox-confirm" onChange={e => setConfirm(e.target.checked)} disabled={!amtOk || !phone || expired || !preview || (isPaypal && !fxValid)}/>
        <span>Send {quote.serviceName}{bundleLabel ? ` (${bundleLabel})` : ''} to <strong>{quoteAccount}</strong>{quote.recipientName ? ` (${quote.recipientName})` : ''} and charge <strong>{isPaypal && fxValid && fx ? `${usd(fx.amountMinor)} via PayPal (${fmt(fx.localAmount)} RWF)` : `${preview ? fmt(preview.totalAmount) : '-'} RWF`}</strong>{preview && preview.serviceCharge > 0 ? ` incl. ${fmt(preview.serviceCharge)} service charge` : ''}.</span></label>
      {err && <div className="ut-alert bad" role="alert">{err}</div>}
      <div className="utx-actions utx-sticky">
        {start.isPending ? <button type="button" className="ut-btn alt" onClick={goHome} data-testid="button-leave-pending">Back home</button> : <>
        <button type="button" className="ut-btn alt" onClick={() => { setStep('method'); setConfirm(false); setErr(''); }} disabled={busy} data-testid="button-back">Back</button>
        <button type="button" className="ut-btn alt" onClick={() => void cancelPurchase()} disabled={busy || uncertain} data-testid="button-cancel">{cancel.isPending ? 'Cancelling…' : 'Cancel'}</button>
        </>}
        <button type="button" className="ut-btn utx-pay" disabled={!amtOk || !phone || !confirm || (needsMtnRecipientConfirmation && !mtnRecipientConfirmed) || expired || busy || uncertain || !preview || !paymentProviderAvailable || (isPaypal && !fxValid)} onClick={() => void pay()} data-testid="button-pay">{start.isPending ? 'Sending…' : isPaypal && fxValid && fx ? `Continue to PayPal · ${usd(fx.amountMinor)}` : preview ? `Pay ${fmt(preview.totalAmount)} RWF` : 'Pay'}</button>
      </div>
    </section>}
  </div>;
}

function OrderStatus({ orderId, uncertainNote, onReset, onHome, onTryAnother }: {
  orderId: string; uncertainNote: string; onReset: () => void; onHome: () => void;
  onTryAnother: (provider?: PaymentProvider) => void;
}) {
  const [cancelHelp, setCancelHelp] = useState(false);
  const ppRefresh = useRefreshPaypalCommerce();
  const claim = useClaimQtoneUtilityPayment();
  const [claimNote, setClaimNote] = useState('');
  const [claimReference, setClaimReference] = useState('');
  const [claimMessage, setClaimMessage] = useState('');
  const [ppErr, setPpErr] = useState('');
  const q = useGetQtoneUtilityOrder(orderId, { query: {
    queryKey: getGetQtoneUtilityOrderQueryKey(orderId),
    refetchInterval: query => { const d = query.state.data as QtoneUtilityOrderResponse | undefined; return d && TERMINAL.includes(d.status) ? false : 10000; },
  } });
  const o = q.data;
  const fired = useRef(false);
  useEffect(() => { if (o?.status === 'delivered' && !fired.current) { fired.current = true; window.dispatchEvent(new Event('qtone:access-updated')); } }, [o?.status]);
  useEffect(() => {
    if (!o) return;
    if (o.status === 'payment_pending' || o.status === 'payment_failed' || o.supportClaimStatus === 'open') rememberClaimId(o.id);
    else if (o.status === 'delivered' || o.status === 'cancelled') forgetClaimId(o.id);
  }, [o?.id, o?.paymentStatus, o?.status, o?.supportClaimStatus]);
  // Home keeps tracking unless the order is finished (delivered) or cancelled.
  const home = () => {
    if (o && (o.status === 'delivered' || o.status === 'cancelled')) { store(null); clearUrlOrder(); }
    onHome();
  };
  if (q.isLoading) return <div className="ut-card utx-card" aria-label="Loading order"><div className="ut-skel"/><div className="ut-skel"/></div>;
  if (q.isError || !o) return <div className="ut-card utx-card">
    <div className="ut-alert bad" role="alert">We could not verify this payment. Do not pay again or start another order yet. Check again, and submit a claim if money was deducted.<br/><small>Ref {orderId}</small></div>
    <div className="utx-actions">
      <button className="ut-btn alt" onClick={home} data-testid="button-home">Back home</button>
      <button className="ut-btn" onClick={() => q.refetch()} disabled={q.isFetching} data-testid="button-recheck">Check again</button>
    </div>
  </div>;
  const total = 'totalAmount' in o && typeof o.totalAmount === 'number' ? o.totalAmount : o.amount;
  const charge = 'serviceCharge' in o && typeof o.serviceCharge === 'number' ? o.serviceCharge : 0;
  const pending = o.status === 'payment_pending' || o.status === 'fulfilling';
  const delivered = o.status === 'delivered';
  const isPp = o.collectionProvider === ('paypal' as typeof o.collectionProvider) || !!o.paypalPaymentId;
  const awaitingPp = isPp && o.status === 'payment_pending' && o.paymentStatus !== 'succeeded';
  const resumePp = () => { setPpErr(''); if (!redirectToPaypal(o.checkoutUrl)) setPpErr('No valid PayPal link. Use Check.'); };
  const checkPp = () => {
    if (!o.paypalPaymentId) { void q.refetch(); return; }
    setPpErr('');
    ppRefresh.mutate({ paymentId: o.paypalPaymentId }, { onSettled: () => void q.refetch(), onError: e => setPpErr(errMsg(e, 'PayPal check failed. You can try another payment option; keep this reference if charged.')) });
  };
  const submitClaim = async (event: React.FormEvent) => {
    event.preventDefault();
    setClaimMessage('');
    try {
      const updated = await claim.mutateAsync({
        orderId,
        data: { note: claimNote.trim(), ...(claimReference.trim() ? { paymentReference: claimReference.trim() } : {}) },
      });
      setClaimNote(updated.supportClaimNote ?? claimNote);
      setClaimReference(updated.supportClaimReference ?? claimReference);
      setClaimMessage('Claim saved. Keep this order reference.');
    } catch {
      setClaimMessage('Claim could not be saved. Try again.');
    }
  };
  const canReset = o.status === 'cancelled' || (!pending && o.status !== 'delivery_failed' &&
    o.status !== 'payment_failed' && !['pending', 'review'].includes(o.paymentStatus));

  return <section className="ut-card utx-card" aria-live="polite" data-testid="order-status">
    {delivered ? <div className="utx-done" data-testid="status-complete">
      <div className="utx-check" aria-hidden="true"/>
      <h2>Complete</h2>
      <p>{o.serviceName} · {fmt(total)} {o.currencyCode}</p>
      {o.receipt?.voucher && <div className="ut-voucher" style={{ overflowWrap: 'anywhere' }} data-testid="text-voucher">{o.receipt.voucher}</div>}
      {o.verticalId === 'electricity' && o.status === 'delivered' && <UtilityElectricityInvoice order={o}/>}
      {o.accessExpiresAt && <small>Access until {when(o.accessExpiresAt)}</small>}
      <button className="ut-btn utx-home" onClick={home} data-testid="button-choose-creators">Home · Choose creators</button>
    </div> : <>
      <div className="utx-summary"><strong>{o.serviceName}</strong><span className="ut-pill" data-testid="status-order">{o.paymentStatus === 'review' ? 'needs confirmation' : label(o.status)}</span></div>
      <div className="utx-total"><strong data-testid="text-order-total">{fmt(total)} {o.currencyCode}</strong><small>Ref {o.id.slice(0, 8).toUpperCase()}</small><small>Method · {o.paymentRoute === 'paypal' ? 'PayPal' : o.paymentRoute === 'alternate_mobile_money' ? 'Besoft Mobile Money' : 'Mopay Mobile Money'}</small></div>
      {o.status === 'payment_pending' && o.paymentStatus !== 'succeeded' && <div className="ut-alert">
        {o.paymentStatus === 'review'
          ? 'The payment provider has not confirmed the result. Do not pay again yet. Check again later or submit a claim if money was deducted.'
          : isPp
            ? 'Finish approval on PayPal, then check here. If the check fails, another payment option is available.'
            : 'Approve the Mobile Money prompt, then check the status here. Do not start another payment while this request is pending.'}
      </div>}
      {o.status === 'fulfilling' && <div className="ut-alert">Paid. Delivering… Do not pay again.</div>}
      {o.status === 'cancelled' && <div className="ut-alert" role="status">{o.message || 'Cancelled.'}</div>}
      {o.status === 'payment_failed' && <div className="ut-alert bad" role="alert">Payment failed.</div>}
      {o.status === 'delivery_failed' && <div className="ut-alert bad" role="alert">{o.message}</div>}
      {ppErr && <div className="ut-alert bad" role="alert">{ppErr}</div>}
      {cancelHelp && <div className="ut-alert" role="status">
        Decline the prompt on your phone, then check status. Closing this page does not cancel payment.
        {' '}Already charged? Submit a claim below; do not pay again.
        <button type="button" className="ut-btn alt" disabled={q.isFetching} onClick={() => void q.refetch()}>
          {q.isFetching ? 'Checking…' : 'Check latest status'}
        </button>
      </div>}
      {o.adminSupportNote && <div className="ut-alert" role="status"><strong>Support update:</strong> {o.adminSupportNote}</div>}
    </>}

    <details className="utx-more">
      <summary>Details</summary>
      <dl className="ut-dl" data-testid="order-amounts">
        <dt>Service</dt><dd>{fmt(o.amount)} {o.currencyCode}</dd>
        {charge > 0 && <><dt>Service charge</dt><dd>{fmt(charge)} {o.currencyCode}</dd></>}
        <dt>{isPp ? 'Local service total' : o.paymentStatus === 'succeeded' ? 'Paid' : 'Requested'}</dt><dd>{fmt(total)} {o.currencyCode}</dd>
        {isPp && o.paypalAmountMinor != null && <><dt>{o.paymentStatus === 'succeeded' ? 'Paid with PayPal' : 'PayPal charge'}</dt><dd>{usd(o.paypalAmountMinor)}</dd></>}
        {o.collectionProvider && <><dt>Via</dt><dd>{isPp ? 'PayPal' : 'Mobile Money'}</dd></>}
        <dt>Order</dt><dd>{o.id}</dd>
        {o.receipt?.receiptNumber && <><dt>Receipt</dt><dd>{o.receipt.receiptNumber}</dd></>}
        {o.receipt?.accountName && <><dt>Account</dt><dd>{o.receipt.accountName}</dd></>}
        {o.receipt?.units && <><dt>Units</dt><dd>{o.receipt.units}</dd></>}
        {o.receipt?.unitsWorth != null && <><dt>Units worth</dt><dd>{fmt(o.receipt.unitsWorth)} RWF</dd></>}
      </dl>
    </details>

    {!delivered && ['payment_pending', 'payment_failed'].includes(o.status) && o.paymentStatus !== 'succeeded' && <details className="utx-more ut-payment-claim">
      <summary>{o.supportClaimStatus === 'open' ? 'Claim submitted · update claim' : 'Money deducted? Submit a claim'}</summary>
      <form onSubmit={submitClaim}>
        <label className="ut-field"><span>Mobile Money reference (optional)</span>
          <input value={claimReference} maxLength={120} onChange={event => setClaimReference(event.target.value)} autoComplete="off"/>
        </label>
        <label className="ut-field"><span>What happened?</span>
          <textarea value={claimNote} minLength={5} maxLength={500} required onChange={event => setClaimNote(event.target.value)} placeholder="Example: money was deducted, but no service arrived."/>
        </label>
        {claimMessage && <p role="status">{claimMessage}</p>}
        <button type="submit" className="ut-btn alt" disabled={claim.isPending}>{claim.isPending ? 'Saving…' : o.supportClaimStatus === 'open' ? 'Update claim' : 'Submit claim'}</button>
      </form>
    </details>}

    <UtilityOrderActions key={o.id} order={o}/>
    {delivered && <UtilityAccountSetup orderId={o.id}/>}

    {!delivered && <div className="utx-actions">
      <button className="ut-btn alt" onClick={home} data-testid="button-home">Back home</button>
      {awaitingPp && o.checkoutUrl && <button type="button" className="ut-btn" onClick={resumePp} data-testid="button-resume-paypal">Resume PayPal</button>}
      {o.status === 'payment_pending' && o.paymentStatus !== 'succeeded' && !isPp && <button type="button" className="ut-btn alt" onClick={() => setCancelHelp(v => !v)} aria-expanded={cancelHelp} data-testid="button-cancel-on-phone">Cancellation help</button>}
      {pending && <button className="ut-btn alt" onClick={isPp ? checkPp : () => q.refetch()} disabled={q.isFetching || ppRefresh.isPending} data-testid="button-check">{q.isFetching || ppRefresh.isPending ? 'Checking…' : 'Check'}</button>}
      {o.status === 'payment_failed' && <button className="ut-btn" onClick={() => onTryAnother('mobile_money')} data-testid="button-retry-payment">Try again with Mopay</button>}
      {canReset && <button className="ut-btn" onClick={onReset} data-testid="button-new">{o.status === 'payment_failed' ? 'Try again' : 'New purchase'}</button>}
    </div>}
  </section>;
}
