import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { ArrowUpRight, Camera, Check, Mail, MessageCircle, Phone, ShieldCheck, Trash2, Upload, UserRound } from 'lucide-react';
import { useVerifyQtoneLoginCode, useGetQtoneCurrentUser, getGetQtoneCurrentUserQueryKey } from '@workspace/api-client-react';
import './phone-account.css';
import { applyAuthenticatedSession } from './lib/auth-session';
import { memberSignInDestination } from './lib/member-account-routing';
import { brandName, isMonetixBrand } from './lib/platform-brand';

type Challenge = { challengeId: string; expiresAt: string; message?: string };
export type MemberProfile = { username: string | null; displayName?: string | null; bio?: string | null; avatarUrl: string | null; phoneVerified: boolean; phoneHint: string | null; email: string | null; accessExpiresAt: string | null };
type HttpError = Error & { status?: number; data?: { error?: string; message?: string } };

function safeNext(): string | null {
  const n = new URLSearchParams(window.location.search).get('next');
  return n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/account') ? n : null;
}

const PROFILE_KEY = ['qtone', 'member', 'profile'] as const;
const RESEND_SECONDS = 60;

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method, credentials: 'include',
    headers: body !== undefined ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const err = new Error(`Request failed (${res.status})`) as HttpError;
    err.status = res.status; err.data = (data ?? undefined) as HttpError['data'];
    throw err;
  }
  return data as T;
}

function errText(e: unknown, fallback: string): string {
  const x = e as HttpError | null;
  if (x?.status && x.status >= 500) return 'The server could not complete this step. Please try again shortly.';
  const m = x?.data?.error ?? x?.data?.message;
  return typeof m === 'string' && m.trim() && m.length < 240 ? m : fallback;
}

function normalizePhone(v: string, monetix = isMonetixBrand): string | null {
  if (monetix) {
    const formatted = v.replace(/[\s()-.]/g, '');
    return /^\+[1-9]\d{7,14}$/.test(formatted) && !formatted.startsWith('+250') ? formatted : null;
  }
  const d = v.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  const m = d.match(/^(?:250)?(7[2389]\d{7})$/) ?? d.match(/^0(7[2389]\d{7})$/);
  return m ? `250${m[1]}` : null;
}

function useMemberProfile(enabled: boolean) {
  return useQuery({ queryKey: PROFILE_KEY, enabled, retry: false, queryFn: () => api<MemberProfile>('/api/qtone/member/profile') });
}

type PhoneOptions = { smsAvailable: boolean; whatsappAvailable: boolean; whatsappReason: string | null };
// TODO: replace with generated useGetQtonePhoneOptions once codegen lands.
function usePhoneOptions() {
  return useQuery({ queryKey: ['/api/qtone/auth/phone/options'], retry: false, staleTime: 60_000, queryFn: () => api<PhoneOptions>('/api/qtone/auth/phone/options') });
}

function ChannelPicker({ value, onChange }: { value: 'sms' | 'whatsapp'; onChange: (c: 'sms' | 'whatsapp') => void }) {
  const opts = usePhoneOptions();
  const wa = !!opts.data?.whatsappAvailable;
  useEffect(() => { if (!wa && value === 'whatsapp' && !isMonetixBrand) onChange('sms'); }, [wa, value, onChange]);
  return <div className="pa-channels" role="radiogroup" aria-label="Code delivery">
    {!isMonetixBrand && <button type="button" role="radio" aria-checked={value === 'sms'} disabled={opts.data?.smsAvailable === false} className={value === 'sms' ? 'on' : ''} onClick={() => onChange('sms')} data-testid="radio-channel-sms"><Phone size={14}/> SMS</button>}
    <button type="button" role="radio" aria-checked={value === 'whatsapp'} disabled={!wa} className={value === 'whatsapp' ? 'on' : ''} onClick={() => onChange('whatsapp')} data-testid="radio-channel-whatsapp"><MessageCircle size={14}/> WhatsApp</button>
    {!wa && !opts.isLoading && <small data-testid="text-whatsapp-unavailable">{opts.data?.whatsappReason ?? 'WhatsApp codes are unavailable right now.'}</small>}
  </div>;
}

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [active]);
  return now;
}

function useAfterVerify() {
  const qc = useQueryClient();
  return async () => {
    await qc.invalidateQueries({ queryKey: getGetQtoneCurrentUserQueryKey() });
    await qc.invalidateQueries({ queryKey: PROFILE_KEY });
    window.dispatchEvent(new Event('qtone:access-updated'));
  };
}

/** Code entry step shared by every flow: countdown, resend cooldown, pending guards. */
function CodeStep({ challenge, sentAt, onResend, resending, onVerified, verifyLabel, testPrefix }: {
  challenge: Challenge; sentAt: number; onResend: () => void; resending: boolean;
  onVerified: () => void | Promise<void>; verifyLabel: string; testPrefix: string;
}) {
  const verify = useVerifyQtoneLoginCode();
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const now = useNow(true);
  useEffect(() => { setCode(''); setError(''); }, [challenge.challengeId]);
  const left = Math.max(0, Math.ceil((Date.parse(challenge.expiresAt) - now) / 1000));
  const cooldown = Math.max(0, RESEND_SECONDS - Math.floor((now - sentAt) / 1000));
  const expired = left === 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (verify.isPending || code.length !== 6 || expired) return;
    setError('');
    verify.mutate({ data: { challengeId: challenge.challengeId, code } }, {
      onSuccess: async user => { await applyAuthenticatedSession(qc, user); await onVerified(); },
      onError: err => setError(errText(err, 'That code did not match. Check the SMS and try again.')),
    });
  };
  return <form className="pa-code" onSubmit={submit}>
    {challenge.message && <p className="pa-sent" role="status"><Check size={15} aria-hidden="true"/>{challenge.message}</p>}
    <label className="pa-field">
      <span>6-digit code {expired ? '· expired' : `· expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}</span>
      <input className="pa-otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code}
        onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} disabled={expired} aria-invalid={!!error} data-testid={`input-${testPrefix}-otp`}/>
    </label>
    {expired && <p className="pa-alert" role="alert">This code expired. Request a new one.</p>}
    {error && <p className="pa-alert" role="alert">{error}</p>}
    <button className="button button-gold" disabled={verify.isPending || code.length !== 6 || expired} data-testid={`button-${testPrefix}-verify`}>
      {verify.isPending ? 'Verifying…' : verifyLabel}
    </button>
    <button type="button" className="text-button" onClick={onResend} disabled={resending || cooldown > 0 || verify.isPending} data-testid={`button-${testPrefix}-resend`}>
      {resending ? 'Sending…' : cooldown > 0 ? `Resend code in ${cooldown}s` : 'Send a new code'}
    </button>
  </form>;
}

export function PhoneLogin({ onEmail }: { onEmail: () => void }) {
  const [, nav] = useLocation();
  const after = useAfterVerify();
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [channel, setChannel] = useState<'sms' | 'whatsapp'>(() => isMonetixBrand ? 'whatsapp' : 'sms');
  const options = usePhoneOptions();
  const normalized = normalizePhone(phone);
  const send = async () => {
    if (sending || !normalized) return;
    setSending(true); setError('');
    try {
      const c = await api<Challenge>('/api/qtone/auth/phone/start', 'POST', { phone: normalized, channel });
      setChallenge(c); setSentAt(Date.now());
    } catch (e) { setError(errText(e, 'We could not send a code. Check the number and try again.')); }
    finally { setSending(false); }
  };
  return <div className="page-frame page-enter member-signin-page"><div className="pa-wrap member-signin-layout">
    <section className="pa-card" data-testid="card-phone-login">
      <div className="pa-mark" aria-hidden="true"><Phone size={20}/></div>
      <div className="eyebrow">{brandName} SIGN-IN</div>
      <h1 className="pa-title">Sign in</h1>
      <p className="pa-lead">{isMonetixBrand
        ? 'Use your phone or email.'
        : 'Use your Rwanda phone or email.'}</p>
      {!challenge ? <form className="pa-code" onSubmit={e => { e.preventDefault(); void send(); }}>
        <label className="pa-field"><span>Phone number</span>
          <input type="tel" inputMode="tel" autoComplete="tel" placeholder={isMonetixBrand ? '+39 346 123 4567' : '078 000 0000'} maxLength={24} required value={phone}
            onChange={e => setPhone(e.target.value)} aria-invalid={!!phone && !normalized} data-testid="input-phone-login"/>
          {phone && !normalized && <small role="alert">{isMonetixBrand
            ? 'Enter a valid international number with its country code. Rwanda numbers use QTONE.'
            : 'Enter a valid Rwanda mobile number.'}</small>}
        </label>
        <ChannelPicker value={channel} onChange={setChannel}/>
        {error && <p className="pa-alert" role="alert">{error}</p>}
        <button className="button button-gold" disabled={sending || !normalized || (isMonetixBrand && !options.data?.whatsappAvailable)} data-testid="button-phone-send">{sending ? 'Requesting…' : 'Send me a code'} <ArrowUpRight size={15}/></button>
      </form> : <>
        <CodeStep challenge={challenge} sentAt={sentAt} onResend={() => void send()} resending={sending} testPrefix="phone-login" verifyLabel="Verify and sign in"
          onVerified={async () => {
            await after();
            const next = safeNext() ?? '/dashboard?welcome=1';
            nav(await memberSignInDestination(next, true));
          }}/>
        {error && <p className="pa-alert" role="alert">{error}</p>}
        <button type="button" className="text-button" onClick={() => { setChallenge(null); setError(''); }} data-testid="button-phone-change">Use a different number</button>
      </>}
      <div className="pa-divider"><span>or</span></div>
      <button type="button" className="button button-outline pa-email" onClick={onEmail} data-testid="button-email-sign-in"><Mail size={15}/> Email sign-in</button>
      <details className="signin-more"><summary>More details</summary>
        <p className="pa-foot">Email is optional. Verify your phone to create an account. After your free preview, <Link href={isMonetixBrand ? '/access' : '/utilities?service=airtime'}>{isMonetixBrand ? 'get access' : 'buy airtime or utilities'}</Link> for 30 days of access.</p>
      </details>
    </section>
  </div></div>;
}

function UsernameForm({ initial, onSaved, testPrefix }: { initial: string; onSaved: (p: MemberProfile) => void; testPrefix: string }) {
  const qc = useQueryClient();
  const [username, setUsername] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const valid = /^[a-zA-Z0-9_]{3,30}$/.test(username.trim());
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !valid) return;
    setSaving(true); setError(''); setSaved(false);
    try {
      const p = await api<MemberProfile>('/api/qtone/member/profile', 'PATCH', { username: username.trim().toLowerCase() });
      qc.setQueryData(PROFILE_KEY, p);
      await qc.invalidateQueries({ queryKey: getGetQtoneCurrentUserQueryKey() });
      window.dispatchEvent(new Event('qtone:access-updated'));
      setSaved(true); onSaved(p);
    } catch (err) { setError(errText(err, 'That username could not be saved. Try another.')); }
    finally { setSaving(false); }
  };
  return <form className="pa-code" onSubmit={submit}>
    <label className="pa-field"><span>Username</span>
      <input value={username} onChange={e => { setUsername(e.target.value); setSaved(false); }} minLength={3} maxLength={30} autoComplete="username" required aria-invalid={!!username && !valid} data-testid={`input-${testPrefix}-username`}/>
      <small>3 to 30 letters, numbers or underscores.</small>
    </label>
    {error && <p className="pa-alert" role="alert">{error}</p>}
    {saved && <p className="pa-ok" role="status"><Check size={15}/> Username saved.</p>}
    <button className="button button-gold" disabled={saving || !valid} data-testid={`button-${testPrefix}-save-username`}>{saving ? 'Saving…' : 'Save username'}</button>
  </form>;
}

export function UtilityAccountSetup({ orderId }: { orderId: string }) {
  const { data: user } = useGetQtoneCurrentUser();
  const signedIn = !!user?.signedIn;
  const after = useAfterVerify();
  const profile = useMemberProfile(signedIn);
  const linked = useQuery({
    queryKey: ['qtone', 'utility-order-account', orderId], enabled: signedIn && !!orderId, retry: false,
    queryFn: () => api<{ linked: boolean }>(`/api/qtone/utilities/orders/${encodeURIComponent(orderId)}/account`),
  });
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [verified, setVerified] = useState(false);
  const [done, setDone] = useState(false);
  const sendingRef = useRef(false);

  const alreadyLinked = signedIn && linked.data?.linked === true;
  const step: 'verify' | 'username' | 'done' = (verified || alreadyLinked)
    ? (done || profile.data?.username ? 'done' : 'username') : 'verify';

  const send = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true; setSending(true); setError('');
    try {
      const c = await api<Challenge>(`/api/qtone/utilities/orders/${encodeURIComponent(orderId)}/account/code`, 'POST', {});
      setChallenge(c); setSentAt(Date.now());
    } catch (e) { setError(errText(e, 'We could not send a code to the payer phone. Try again.')); }
    finally { sendingRef.current = false; setSending(false); }
  };
  const checking = signedIn && (profile.isLoading || linked.isLoading);

  return <section className="pa-setup" aria-live="polite" data-testid="utility-account-setup">
    <div className="pa-setup-head"><ShieldCheck size={18} aria-hidden="true"/><div>
      <div className="eyebrow">YOUR QTONE ACCOUNT</div>
      <h3>{step === 'done' ? 'Account ready' : step === 'username' ? 'Choose a username' : 'Confirm the payer phone'}</h3>
    </div></div>
    {checking ? <div className="ut-skel"/> : step === 'verify' ? <>
      <p className="pa-lead">To keep this access on your account, we text a code to the phone that paid for this order.</p>
      {!challenge ? <>
        {error && <p className="pa-alert" role="alert">{error}</p>}
        <button className="button button-gold" onClick={() => void send()} disabled={sending} data-testid="button-order-send-code">{sending ? 'Sending…' : 'Text a code to the payer phone'}</button>
      </> : <>
        {error && <p className="pa-alert" role="alert">{error}</p>}
        <CodeStep challenge={challenge} sentAt={sentAt} onResend={() => void send()} resending={sending} testPrefix="order" verifyLabel="Verify phone"
          onVerified={async () => { setVerified(true); await after(); void linked.refetch(); }}/>
      </>}
    </> : step === 'username' ? <>
      <p className="pa-lead">Phone verified. Pick the username other members will see. You can change it anytime in Account settings.</p>
      <UsernameForm initial="" testPrefix="order" onSaved={() => setDone(true)}/>
    </> : <>
      <p className="pa-ok"><Check size={15}/> Signed in{profile.data?.username ? ` as @${profile.data.username}` : ''}{profile.data?.phoneHint ? ` · ${profile.data.phoneHint}` : ''}.</p>
      <Link href="/" className="button button-gold" data-testid="link-order-discover">Continue to Discover <ArrowUpRight size={15}/></Link>
    </>}
  </section>;
}

/** Mandatory verified phone for signed-in QTONE members. /account stays reachable. */
export function PhoneRequiredGate({ disabled, children }: { disabled?: boolean; children: ReactNode }) {
  const { data: user } = useGetQtoneCurrentUser();
  const [location] = useLocation();
  const u = user as (typeof user & { phoneRequired?: boolean; role?: string }) | undefined;
  const open = /^\/(r|account|sign-in|admin|terms|privacy|data-deletion|login)(\/|$)/.test(location) ||
    (location.startsWith('/utilities') && window.location.hash.startsWith('#receiptToken='));
  if (disabled || !u?.signedIn || u.role === 'admin' || !u.phoneRequired || open) return <>{children}</>;
  const next = encodeURIComponent(location + window.location.search);
  return <div className="page-frame page-enter"><div className="pa-wrap"><section className="pa-card" data-testid="card-phone-required">
    <div className="pa-mark" aria-hidden="true"><Phone size={20}/></div>
    <div className="eyebrow">ONE STEP LEFT</div>
    <h1 className="pa-title">Verify <em>your phone.</em></h1>
    <p className="pa-lead">QTONE accounts need a verified mobile number. It takes a minute and keeps your access and payments tied to you.</p>
    <Link href={`/account?tab=phone&next=${next}`} className="button button-gold" data-testid="link-verify-phone">Verify phone <ArrowUpRight size={15}/></Link>
  </section></div></div>;
}

function PhoneLink({ profile, onDone }: { profile: MemberProfile; onDone: () => void }) {
  const after = useAfterVerify();
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(!profile.phoneVerified);
  const normalized = normalizePhone(phone);
  const send = async () => {
    if (sending || !normalized) return;
    setSending(true); setError('');
    try { const c = await api<Challenge>('/api/qtone/auth/phone/start', 'POST', { phone: normalized, channel }); setChallenge(c); setSentAt(Date.now()); }
    catch (e) { setError(errText(e, 'We could not request a code. Check the number and try again.')); }
    finally { setSending(false); }
  };
  return <div className="pa-tabpanel">
    <p className="pa-meta">You can change your sign-in number anytime. Verify the new number to finish; your account, existing access and Creator Studio stay in place.</p>
    <div className="pa-status"><span>Phone <b className="pa-req">required</b></span>
      <strong data-testid="text-account-phone">{profile.phoneHint ?? 'Not linked'}</strong>
      {profile.phoneVerified ? <span className="pa-tag">Verified</span> : <span className="pa-tag pa-tag-warn">Not verified</span>}
    </div>
    {!editing ? <button type="button" className="button button-outline" onClick={() => setEditing(true)} data-testid="button-phone-change-start">Change phone</button>
    : !challenge ? <form className="pa-code" onSubmit={e => { e.preventDefault(); void send(); }}>
      <label className="pa-field"><span>Rwanda mobile number</span>
        <input type="tel" inputMode="tel" autoComplete="tel" placeholder="078 000 0000" maxLength={24} required value={phone} onChange={e => setPhone(e.target.value)} aria-invalid={!!phone && !normalized} data-testid="input-account-phone"/>
        {phone && !normalized && <small role="alert">Enter a valid MTN or Airtel Rwanda number.</small>}
      </label>
      <ChannelPicker value={channel} onChange={setChannel}/>
      {error && <p className="pa-alert" role="alert">{error}</p>}
      <div className="pa-row">
        <button className="button button-gold" disabled={sending || !normalized} data-testid="button-account-phone-send">{sending ? 'Requesting…' : 'Send code'}</button>
        {profile.phoneVerified && <button type="button" className="text-button" onClick={() => setEditing(false)}>Cancel</button>}
      </div>
    </form> : <>
      <CodeStep challenge={challenge} sentAt={sentAt} onResend={() => void send()} resending={sending} testPrefix="account-phone" verifyLabel="Verify phone"
        onVerified={async () => { setChallenge(null); setPhone(''); setEditing(false); await after(); onDone(); }}/>
      {error && <p className="pa-alert" role="alert">{error}</p>}
      <button type="button" className="text-button" onClick={() => setChallenge(null)}>Use a different number</button>
    </>}
  </div>;
}

function ProfileForm({ p, onSaved }: { p: MemberProfile; onSaved?: () => void }) {
  const qc = useQueryClient();
  const [username, setUsername] = useState(p.username ?? '');
  const [displayName, setDisplayName] = useState(p.displayName ?? '');
  const [bio, setBio] = useState(p.bio ?? '');
  const [avatarUrl, setAvatarUrl] = useState(p.avatarUrl ?? '');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoStatus, setPhotoStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const valid = /^[a-zA-Z0-9_]{3,30}$/.test(username.trim()) && displayName.length <= 80 && bio.length <= 320;
  useEffect(() => () => {
    if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview);
  }, [photoPreview]);
  const uploadPhoto = async (file: File) => {
    const contentType = file.type.toLowerCase().split(';')[0].trim();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType) || file.size > 8 * 1024 * 1024) {
      setPhotoStatus('Choose a JPG, PNG or WebP image up to 8 MiB.');
      return;
    }
    setPhotoBusy(true);
    setPhotoStatus('Preparing your private photo upload…');
    setPhotoPreview(URL.createObjectURL(file));
    try {
      const signed = await api<{ assetId: string; uploadUrl: string }>('/api/qtone/member/profile-photo/uploads', 'POST', {
        fileName: file.name, fileSize: file.size, contentType,
      });
      setPhotoStatus('Uploading your photo securely…');
      const uploaded = await fetch(signed.uploadUrl, {
        method: 'PUT', headers: { 'Content-Type': contentType }, body: file,
      });
      if (!uploaded.ok) throw new Error('Upload failed');
      setPhotoStatus('Checking your image…');
      const complete = await api<{ assetId: string; avatarUrl: string }>(
        `/api/qtone/member/profile-photo/uploads/${encodeURIComponent(signed.assetId)}/complete`, 'POST', {},
      );
      setAvatarUrl(complete.avatarUrl);
      setPhotoStatus('Photo ready. Save your profile to keep it.');
      setSaved(false);
    } catch (uploadError) {
      setPhotoPreview(null);
      setPhotoStatus(errText(uploadError, 'Photo upload failed. Please choose the image again.'));
    } finally {
      setPhotoBusy(false);
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (saving || photoBusy || !valid) return;
    setSaving(true); setError(''); setSaved(false);
    try {
      const np = await api<MemberProfile>('/api/qtone/member/profile', 'PATCH', {
        username: username.trim().toLowerCase(), displayName: displayName.trim(), bio: bio.trim(), avatarUrl: avatarUrl || null,
      });
      qc.setQueryData(PROFILE_KEY, np);
      await qc.invalidateQueries({ queryKey: getGetQtoneCurrentUserQueryKey() });
      window.dispatchEvent(new Event('qtone:access-updated'));
      setAvatarUrl(np.avatarUrl ?? '');
      setPhotoPreview(null);
      setPhotoStatus('');
      setSaved(true);
      onSaved?.();
    } catch (err) { setError(errText(err, 'Profile could not be saved. Try another username.')); }
    finally { setSaving(false); }
  };
  const touch = () => setSaved(false);
  return <form className="pa-code pa-tabpanel" onSubmit={submit}>
    <section className="pa-photo-card" aria-label="Member profile photo">
      <div className="pa-photo-preview" aria-hidden="true">
        {photoPreview || avatarUrl
          ? <img src={photoPreview || avatarUrl} alt=""/>
          : <UserRound size={28}/>}
      </div>
      <div className="pa-photo-copy">
        <strong>Profile photo</strong>
        <span>Private to your account settings. JPG, PNG or WebP · up to 8 MiB.</span>
        <div className="pa-photo-actions">
          <label className="button button-outline pa-photo-button" aria-disabled={photoBusy}>
            {photoBusy ? <Upload size={14}/> : <Camera size={14}/>}
            {photoBusy ? 'Uploading…' : avatarUrl ? 'Change photo' : 'Add photo'}
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy}
              onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void uploadPhoto(file); }}
              data-testid="input-member-profile-photo"/>
          </label>
          {avatarUrl && <button type="button" className="text-button" disabled={photoBusy}
            onClick={() => { setAvatarUrl(''); setPhotoPreview(null); setPhotoStatus('Photo will be removed when you save.'); setSaved(false); }}
            data-testid="button-member-remove-photo"><Trash2 size={14}/> Remove</button>}
        </div>
        {photoStatus && <small role="status" className="pa-photo-status">{photoStatus}</small>}
      </div>
    </section>
    <label className="pa-field"><span>Username <b className="pa-req">required</b></span>
      <input value={username} onChange={e => { setUsername(e.target.value); touch(); }} minLength={3} maxLength={30} autoComplete="username" required aria-invalid={!!username && !/^[a-zA-Z0-9_]{3,30}$/.test(username.trim())} data-testid="input-account-username"/>
      <small>3–30 letters, numbers or underscores. Must be unique. You can change it anytime.</small>
    </label>
    <label className="pa-field"><span>Display name <small>{displayName.length}/80</small></span>
      <input value={displayName} maxLength={80} onChange={e => { setDisplayName(e.target.value); touch(); }} autoComplete="name" data-testid="input-account-display-name"/>
    </label>
    <label className="pa-field"><span>Bio <small>{bio.length}/320</small></span>
      <textarea rows={3} value={bio} maxLength={320} onChange={e => { setBio(e.target.value); touch(); }} data-testid="input-account-bio"/>
    </label>
    {error && <p className="pa-alert" role="alert">{error}</p>}
    {saved && <p className="pa-ok" role="status"><Check size={15}/> Profile saved.</p>}
    <button className="button button-gold" disabled={saving || photoBusy || !valid} data-testid="button-account-save-profile">{saving ? 'Saving…' : p.username ? 'Save profile' : 'Save username'}</button>
  </form>;
}

export function MemberProfileSettings() {
  const { data: user, isLoading: userLoading } = useGetQtoneCurrentUser();
  const signedIn = !!user?.signedIn;
  const qc = useQueryClient();
  const [, nav] = useLocation();
  const after = useAfterVerify();
  const profile = useMemberProfile(signedIn);
  const initialTab = new URLSearchParams(window.location.search).get('tab');
  const [tab, setTab] = useState<'profile' | 'phone' | 'email'>(initialTab === 'email' ? 'email' : initialTab === 'phone' && !isMonetixBrand ? 'phone' : 'profile');
  const [email, setEmail] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [emailDone, setEmailDone] = useState(false);
  const p = profile.data;
  const usernameSetup = new URLSearchParams(window.location.search).get('setup') === 'username';

  const sendEmail = async () => {
    if (sending || !/^\S+@\S+\.\S+$/.test(email.trim())) return;
    setSending(true); setError(''); setEmailDone(false);
    try {
      const c = await api<Challenge>('/api/qtone/member/email/start', 'POST', { email: email.trim() });
      setChallenge({ ...c, message: c.message ?? `Code requested for ${email.trim()}.` }); setSentAt(Date.now());
    } catch (e) { setError(errText(e, 'We could not send an email code. Check the address.')); }
    finally { setSending(false); }
  };

  if (userLoading) return <div className="page-frame"><div className="pa-wrap"><section className="pa-card"><div className="ut-skel"/><div className="ut-skel"/></section></div></div>;
  if (!signedIn) return <div className="page-frame"><div className="pa-wrap"><section className="pa-card">
    <div className="eyebrow">ACCOUNT</div><h1 className="pa-title">Sign in to see <em>your account.</em></h1>
    <Link href="/sign-in" className="button button-gold" data-testid="link-account-sign-in">Sign in <ArrowUpRight size={15}/></Link>
  </section></div></div>;

  const allTabs = [['profile', 'Profile', UserRound], ['phone', 'Phone', Phone], ['email', 'Email', Mail]] as const;
  const tabs = allTabs.filter(([id]) => !isMonetixBrand || id !== 'phone');
  return <div className="page-frame page-enter"><div className="pa-wrap">
    <section className="pa-card pa-account" data-testid="page-account">
      <div className="pa-account-heading">
        <div className="pa-account-avatar" aria-hidden="true">
          {p?.avatarUrl ? <img src={p.avatarUrl} alt=""/> : <UserRound size={24}/>}
        </div>
        <div><div className="eyebrow">PRIVATE MEMBER ACCOUNT</div><h1 className="pa-title">{p?.displayName || <>Your <em>profile.</em></>}</h1></div>
      </div>
      {p?.username && <p className="pa-meta" data-testid="text-account-username">@{p.username}</p>}
      {p && <p className="pa-meta" data-testid="text-account-access">{p.accessExpiresAt && Date.parse(p.accessExpiresAt) > Date.now() ? `Access until ${new Date(p.accessExpiresAt).toLocaleDateString()}` : 'Access not active'}</p>}
      {profile.isLoading ? <><div className="ut-skel"/><div className="ut-skel"/></> : profile.isError || !p ? <p className="pa-alert" role="alert">
        Your profile could not be loaded. <button className="text-button" onClick={() => profile.refetch()}>Retry</button>
      </p> : <>
        {!p.phoneVerified && !isMonetixBrand && <p className="pa-meta" role="status" data-testid="status-phone-optional">You can keep using your verified email. Add a phone for another way to sign in.</p>}
        <div className="pa-tabs" role="tablist">
          {tabs.map(([id, label, Icon]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} data-testid={`tab-account-${id}`}>
            <Icon size={14}/>{label}{id === 'phone' && !p.phoneVerified && <i className="pa-dot" aria-label="action needed"/>}
          </button>)}
        </div>
        {tab === 'profile' && <>
          {!p.username && <p className="pa-meta" role="status" data-testid="status-username-setup">Choose a username for your account. It will be saved here, shown on your account, and you can edit it anytime.</p>}
          <ProfileForm key={`${p.username}-${p.displayName}`} p={p} onSaved={usernameSetup && !p.username ? () => nav(safeNext() ?? '/dashboard?welcome=1') : undefined}/>
        </>}
        {tab === 'phone' && <PhoneLink profile={p} onDone={async () => {
          await qc.refetchQueries({ queryKey: PROFILE_KEY });
          const next = safeNext(); if (next) nav(next);
        }}/>}
        {tab === 'email' && <div className="pa-tabpanel">
          <div className="pa-status"><span>Email <small>optional</small></span><strong data-testid="text-account-email">{p.email ?? 'None'}</strong></div>
          {!challenge ? <form className="pa-code" onSubmit={e => { e.preventDefault(); void sendEmail(); }}>
            <label className="pa-field"><span>{p.email ? 'New email address' : 'Email address'}</span>
              <input type="email" autoComplete="email" maxLength={254} required value={email} onChange={e => setEmail(e.target.value)} data-testid="input-account-email"/>
            </label>
            {error && <p className="pa-alert" role="alert">{error}</p>}
            {emailDone && <p className="pa-ok" role="status"><Check size={15}/> Email verified.</p>}
            <button className="button button-outline" disabled={sending || !email.trim()} data-testid="button-account-email-send">{sending ? 'Requesting…' : 'Email me a code'}</button>
          </form> : <>
            <CodeStep challenge={challenge} sentAt={sentAt} onResend={() => void sendEmail()} resending={sending} testPrefix="account-email" verifyLabel="Verify email"
              onVerified={async () => { setChallenge(null); setEmail(''); setEmailDone(true); await after(); await qc.refetchQueries({ queryKey: PROFILE_KEY }); }}/>
            {error && <p className="pa-alert" role="alert">{error}</p>}
            <button type="button" className="text-button" onClick={() => setChallenge(null)}>Cancel</button>
          </>}
        </div>}
      </>}
      <Link href={safeNext() ?? '/dashboard'} className="button button-gold pa-continue" data-testid="link-account-discover">Back to {brandName} dashboard <ArrowUpRight size={15}/></Link>
    </section>
  </div></div>;
}
