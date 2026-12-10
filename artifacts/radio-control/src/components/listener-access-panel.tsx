import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createListenerCheckout,
  getListenerAccess,
  getListenerCheckout,
  redeemListenerAccess,
  requestListenerAccessRecovery,
  verifyListenerAccessRecovery,
  type ListenerAccess,
  type ListenerAccessRecoveryResult,
  type ListenerCheckout,
  type PublicRadioStation,
} from '@workspace/api-client-react';
import { Check, CircleAlert, Copy, Headphones, LoaderCircle, LockKeyhole, Smartphone } from 'lucide-react';
import { assetUrl } from '@/components/brand';

type Props = {
  station: PublicRadioStation;
  access: ListenerAccess | null;
  onAccessChange: (access: ListenerAccess | null) => void;
};

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'The request could not be completed. Check your connection and try again.';
}

export function ListenerAccessPanel({ station, access, onAccessChange }: Props) {
  const [phone, setPhone] = useState('');
  const [provider, setProvider] = useState<'besoft' | 'playpawa'>(station.mopayAvailable ? 'playpawa' : 'besoft');
  const [payerEmail, setPayerEmail] = useState('');
  const [code, setCode] = useState('');
  const [checkout, setCheckout] = useState<ListenerCheckout | null>(null);
  const [loading, setLoading] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryPhone, setRecoveryPhone] = useState('');
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [recoveryChallengeId, setRecoveryChallengeId] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<ListenerAccessRecoveryResult['codes'] | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [copiedRecovery, setCopiedRecovery] = useState('');
  const polling = useRef(false);
  useEffect(() => {
    if (provider === 'besoft' && !station.besoftAvailable && station.mopayAvailable) setProvider('playpawa');
    if (provider === 'playpawa' && !station.mopayAvailable && station.besoftAvailable) setProvider('besoft');
  }, [provider, station.besoftAvailable, station.mopayAvailable]);

  const refreshAccess = useCallback(async () => {
    try {
      const result = await getListenerAccess({ stationSlug: station.slug }, { credentials: 'include' });
      onAccessChange(result);
    } catch {
      onAccessChange({ authorized: false, stationSlug: station.slug, expiresAt: null });
    }
  }, [onAccessChange, station.slug]);

  useEffect(() => {
    void refreshAccess();
    const timer = window.setInterval(() => { void refreshAccess(); }, 12_000);
    return () => window.clearInterval(timer);
  }, [refreshAccess]);

  useEffect(() => {
    if (!checkout || checkout.status !== 'pending') return;
    const timer = window.setInterval(() => {
      if (polling.current) return;
      polling.current = true;
      void getListenerCheckout(checkout.id, { credentials: 'include' })
        .then(async result => {
          setCheckout(result);
          if (result.status === 'succeeded' && result.accessCode) {
            const active = await redeemListenerAccess(
              { stationSlug: station.slug, accessCode: result.accessCode },
              { credentials: 'include' },
            );
            onAccessChange(active);
          }
        })
        .catch(() => { /* Keep showing the pending state; the receipt cookie allows retry. */ })
        .finally(() => { polling.current = false; });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [checkout?.id, checkout?.status, onAccessChange, station.slug]);

  const startPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading || checkout?.status === 'pending') return;
    setLoading(true);
    setError('');
    try {
      const result = await createListenerCheckout(station.slug, {
        payerMsisdn: phone.trim(),
        payerEmail: payerEmail.trim(),
        idempotencyKey: crypto.randomUUID(),
        provider,
      }, { credentials: 'include' });
      setCheckout(result);
      if (result.status === 'succeeded' && result.accessCode) {
        onAccessChange(await redeemListenerAccess(
          { stationSlug: station.slug, accessCode: result.accessCode },
          { credentials: 'include' },
        ));
      }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  };

  const useCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (redeeming) return;
    setRedeeming(true);
    setError('');
    try {
      onAccessChange(await redeemListenerAccess(
        { stationSlug: station.slug, accessCode: code.trim() },
        { credentials: 'include' },
      ));
      setCode('');
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setRedeeming(false);
    }
  };

  const endSession = async () => {
    setLoading(true);
    setError('');
    try {
      await fetch('/api/radio/public/access/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      onAccessChange({ authorized: false, stationSlug: station.slug, expiresAt: null });
    } catch {
      setError('Could not end this device session. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  const copyCode = async () => {
    if (!checkout?.accessCode) return;
    try {
      await navigator.clipboard.writeText(checkout.accessCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('Copy was unavailable. Select the code and copy it manually.');
    }
  };

  const requestRecoveryCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (recoveryBusy) return;
    setRecoveryBusy(true);
    setRecoveryError('');
    setRecoveryMessage('');
    setRecoveryCodes(null);
    setRecoveryChallengeId('');
    try {
      const result = await requestListenerAccessRecovery({
        email: recoveryEmail.trim(),
        payerMsisdn: recoveryPhone.trim(),
      }, { credentials: 'include' });
      setRecoveryChallengeId(result.challengeId);
      setRecoveryMessage(result.message);
    } catch (reason) {
      setRecoveryError(errorMessage(reason));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const verifyRecoveryCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!recoveryChallengeId || recoveryBusy) return;
    setRecoveryBusy(true);
    setRecoveryError('');
    setRecoveryMessage('');
    try {
      const result = await verifyListenerAccessRecovery({
        challengeId: recoveryChallengeId,
        email: recoveryEmail.trim(),
        payerMsisdn: recoveryPhone.trim(),
        otpCode: recoveryOtp.trim(),
      }, { credentials: 'include' });
      setRecoveryCodes(result.codes);
      setRecoveryOtp('');
      setRecoveryChallengeId('');
      setRecoveryMessage(result.codes.length
        ? 'Email verified. These active paid codes match the email and phone number.'
        : 'Email verified. No active paid codes matched both details.');
    } catch (reason) {
      setRecoveryError(errorMessage(reason));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const copyRecoveredCode = async (item: ListenerAccessRecoveryResult['codes'][number]) => {
    try {
      await navigator.clipboard.writeText(item.accessCode);
      setCopiedRecovery(`${item.stationSlug}:${item.expiresAt}`);
      window.setTimeout(() => setCopiedRecovery(''), 1600);
    } catch {
      setRecoveryError('Copy was unavailable. Select the code and copy it manually.');
    }
  };

  const useRecoveredCode = async (item: ListenerAccessRecoveryResult['codes'][number]) => {
    if (item.stationSlug !== station.slug || redeeming) return;
    setRedeeming(true);
    setRecoveryError('');
    try {
      onAccessChange(await redeemListenerAccess(
        { stationSlug: item.stationSlug, accessCode: item.accessCode },
        { credentials: 'include' },
      ));
    } catch (reason) {
      setRecoveryError(errorMessage(reason));
    } finally {
      setRedeeming(false);
    }
  };

  const method = station.currency === 'TZS' ? 'B Mobile Money · Azam Pesa' :
    [station.besoftAvailable, station.mopayAvailable].filter(Boolean).length > 1 ? 'M or B Mobile Money' :
      station.besoftAvailable ? 'B Mobile Money' : 'M Mobile Money';
  const amount = `${station.price.toLocaleString()} ${station.currency}`;
  const pending = checkout?.status === 'pending';

  return <section className="listener-access-card" aria-labelledby="listener-access-title">
    <div className="access-heading"><span className="access-icon"><LockKeyhole size={18} /></span><div>
      <span className="access-eyebrow">PAID LISTENING · {station.accessDays} DAYS</span>
      <h2 id="listener-access-title">{access?.authorized ? 'This device is unlocked' : 'Unlock this station'}</h2>
    </div></div>
    {access?.authorized ? <div className="access-active" role="status">
      <Check size={17} />
      <span>Access active until {access.expiresAt ? new Date(access.expiresAt).toLocaleDateString() : 'your subscription ends'} on this device.</span>
      <button type="button" className="access-text-button" onClick={endSession} disabled={loading}>Sign out</button>
    </div> : <p className="access-copy">Pay {amount} once to listen for 30 days. Payment is requested through {method}. Access is limited to one device at a time.</p>}

    {!access?.authorized && station.checkoutEnabled && <form className="access-form" onSubmit={startPayment}>
      <label htmlFor="payer-phone">Your mobile-money number</label>
      <div className="access-phone-row"><Smartphone size={17} aria-hidden="true" /><input id="payer-phone" value={phone} onChange={event => setPhone(event.target.value)} autoComplete="tel" inputMode="tel" placeholder={station.currency === 'RWF' ? '250788123456' : '255712345678'} required disabled={pending || loading} /></div>
      {station.currency === 'RWF' && station.besoftAvailable && station.mopayAvailable && <label htmlFor="payment-provider">Mobile Money provider</label>}
      {station.currency === 'RWF' && station.besoftAvailable && station.mopayAvailable && <select id="payment-provider" value={provider} onChange={event => setProvider(event.target.value as 'besoft' | 'playpawa')} disabled={pending || loading}>
        <option value="playpawa">M Mobile Money</option><option value="besoft">B Mobile Money</option>
      </select>}
      <label htmlFor="payer-email">Email for access-code recovery</label>
      <input id="payer-email" className="access-recovery-email" type="email" autoComplete="email" maxLength={320} value={payerEmail} onChange={event => setPayerEmail(event.target.value)} placeholder="you@example.com" required disabled={pending || loading} />
      <button className="button button-primary access-pay-button" type="submit" disabled={loading || pending}>
        {loading ? <LoaderCircle size={16} className="spin" /> : <img src={assetUrl('/monetix-logo-light.svg')} alt="" className="access-pay-logo" />}
        {pending ? 'Payment awaiting confirmation' : `Pay ${amount} with ${provider === 'playpawa' ? 'M' : 'B'} Mobile Money`}
      </button>
      <p className="access-security-note">We use this email only for payment-code recovery. Approve the prompt on your phone; Monetix never asks for your mobile-money PIN.</p>
    </form>}
    {!access?.authorized && !station.checkoutEnabled && <p className="inline-error access-unavailable" role="status"><CircleAlert size={15} />Mobile-money checkout is not available for this station right now. No listening access is granted without confirmed payment.</p>}

    {checkout && <div className={`access-payment-state access-payment-${checkout.status}`} role="status">
      {checkout.status === 'pending' ? <LoaderCircle className="spin" size={16} /> : checkout.status === 'succeeded' ? <Check size={16} /> : <CircleAlert size={16} />}
      <div><strong>{checkout.status === 'pending' ? 'Check your phone' : checkout.status === 'succeeded' ? 'Payment confirmed' : 'Payment not completed'}</strong><span>{checkout.provider === 'playpawa' ? 'M Mobile Money · ' : 'B Mobile Money · '}{checkout.message}</span></div>
      {checkout.status === 'pending' && <button type="button" className="access-text-button" onClick={() => {
        void getListenerCheckout(checkout.id, { credentials: 'include' }).then(setCheckout).catch(() => setError('Status check failed; try again shortly.'));
      }}>Check status</button>}
    </div>}

    {checkout?.accessCode && <div className="access-code-result">
      <div><span>YOUR 30-DAY ACCESS CODE</span><strong>{checkout.accessCode}</strong></div>
      <button type="button" className="button button-secondary button-small" onClick={() => void copyCode()} aria-label="Copy access code">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copied' : 'Copy'}</button>
      <p>Keep this code. Enter it on another device to move your listening session; the previous device will be signed out.</p>
    </div>}

    <details className="access-redeem">
      <summary><Headphones size={15} /> {access?.authorized ? 'Move access to this device' : 'I already have an access code'}</summary>
      <form className="access-code-form" onSubmit={useCode}>
        <label htmlFor="listener-code">12-character listening code</label>
        <input id="listener-code" value={code} onChange={event => setCode(event.target.value)} autoComplete="one-time-code" placeholder="Enter your code" minLength={8} maxLength={16} required />
        <button className="button button-secondary button-small" type="submit" disabled={redeeming}>{redeeming ? <LoaderCircle size={14} className="spin" /> : null}Use code on this device</button>
      </form>
    </details>
    <details className="access-recovery">
      <summary>Forgot your access code?</summary>
      <div className="access-recovery-content">
        <p>Enter the email and mobile-money number used when you paid. We’ll verify your email before showing unexpired codes linked to both.</p>
        <form className="access-recovery-form" onSubmit={requestRecoveryCode}>
          <label htmlFor="recovery-email">Email used at payment</label>
          <input id="recovery-email" type="email" autoComplete="email" maxLength={320} value={recoveryEmail} onChange={event => setRecoveryEmail(event.target.value)} required />
          <label htmlFor="recovery-phone">Mobile-money number used</label>
          <input id="recovery-phone" type="tel" autoComplete="tel" inputMode="tel" placeholder={station.currency === 'RWF' ? '250788123456' : '255712345678'} value={recoveryPhone} onChange={event => setRecoveryPhone(event.target.value)} required />
          <button type="submit" className="button button-secondary button-small" disabled={recoveryBusy}>{recoveryBusy ? <LoaderCircle size={14} className="spin" /> : null}Send email verification code</button>
        </form>
        {recoveryChallengeId && <form className="access-recovery-form" onSubmit={verifyRecoveryCode}>
          <label htmlFor="recovery-otp">Six-digit email verification code</label>
          <input id="recovery-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} value={recoveryOtp} onChange={event => setRecoveryOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} required />
          <button type="submit" className="button button-primary button-small" disabled={recoveryBusy || recoveryOtp.length !== 6}>{recoveryBusy ? <LoaderCircle size={14} className="spin" /> : null}Verify email and find codes</button>
        </form>}
        {recoveryMessage && <p className="access-recovery-message" role="status">{recoveryMessage}</p>}
        {recoveryCodes && (recoveryCodes.length
          ? <div className="access-recovered-codes">{recoveryCodes.map(item => {
            const itemKey = `${item.stationSlug}:${item.expiresAt}`;
            return <article className="access-recovered-code" key={itemKey}>
              <div className="access-recovered-heading"><strong>{item.stationName}</strong><span>{item.amount.toLocaleString()} {item.currency} · valid until {new Date(item.expiresAt).toLocaleDateString()}</span></div>
              <code>{item.accessCode}</code>
              <div className="access-recovered-actions">
                <button type="button" className="button button-secondary button-small" onClick={() => void copyRecoveredCode(item)}>{copiedRecovery === itemKey ? <Check size={14} /> : <Copy size={14} />}{copiedRecovery === itemKey ? 'Copied' : 'Copy code'}</button>
                {item.stationSlug === station.slug
                  ? <button type="button" className="button button-primary button-small" disabled={redeeming} onClick={() => void useRecoveredCode(item)}>{redeeming ? <LoaderCircle size={14} className="spin" /> : null}Use on this device</button>
                  : <a className="button button-secondary button-small" href={`/listen?station=${encodeURIComponent(item.stationSlug)}`} target="_blank" rel="noopener noreferrer">Open station</a>}
              </div>
            </article>;
          })}</div>
          : <p className="access-recovery-empty">Check that you used the same email and phone when you paid. Purchases made before Monetix collected email addresses cannot be recovered automatically; contact support with your payment receipt.</p>)}
        {recoveryError && <p className="inline-error access-error" role="alert"><CircleAlert size={15} />{recoveryError}</p>}
        <p className="access-recovery-footnote">The email verification code expires in 10 minutes. Listening codes remain valid until their displayed expiry and still work on one device at a time.</p>
      </div>
    </details>
    {error && <p className="inline-error access-error" role="alert"><CircleAlert size={15} />{error}</p>}
  </section>;
}
