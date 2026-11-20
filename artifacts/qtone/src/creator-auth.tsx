import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { brandName, brandText } from '@/lib/platform-brand';
import { PhoneLogin } from './phone-account';
import { applyAuthenticatedSession } from './lib/auth-session';
import { memberSignInDestination } from './lib/member-account-routing';
import { Mail, ArrowUpRight, AlertCircle, Check, ShieldCheck, Plus, Pencil } from 'lucide-react';
import {
  useStartQtoneEmailLogin, useGetQtoneOtpChallenge, useVerifyQtoneLoginCode,
  useGetQtoneCreatorFeeRules, useListQtoneMyPayoutVerifications, useStartQtonePayoutVerification,
  useGetQtonePayoutVerification, useListQtoneCreatorInvitations, useCreateQtoneCreatorInvitation,
  useUpdateQtoneCreatorInvitation, useListQtoneCreatorFeePayments,
  useListQtoneAdminPayoutFeeRules, useSaveQtoneAdminPayoutFeeRules,
  getGetQtoneCurrentUserQueryKey, getListQtoneMyPayoutVerificationsQueryKey,
  getListQtoneCreatorInvitationsQueryKey, getListQtoneCreatorFeePaymentsQueryKey,
  getGetQtoneAdminDashboardQueryKey, getGetQtoneCreatorFeeRulesQueryKey,
  getListQtoneAdminPayoutFeeRulesQueryKey,
  getGetQtoneOtpChallengeQueryKey, getGetQtonePayoutVerificationQueryKey,
} from '@workspace/api-client-react';
import type {
  QtoneAdminPayoutFeeRuleInput,
  QtoneCreatorInvitation,
  QtoneCreatorInvitationInput,
  QtoneSocialLink,
} from '@workspace/api-client-react';

function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`form-panel ${className}`}>{children}</section>;
}
const money = (n: number, c: string) => `${n.toLocaleString()} ${c}`;

function signInErrorRaw(error: unknown): string {
  const failure = error as { status?: number; data?: { error?: string } } | null;
  if (failure?.status && failure.status >= 500) {
    return `${brandName} could not complete sign-in because of a server problem—not an incorrect code. Please try again shortly.`;
  }
  return failure?.data?.error || 'Sign-in could not be completed. Check your connection and try again.';
}

export function CreatorLogin(props: { initialMode?: 'signin' | 'create'; adminOnly?: boolean }) {
  const [useEmail, setUseEmail] = useState(false);
  if (!props.adminOnly && !useEmail) return <PhoneLogin onEmail={() => setUseEmail(true)}/>;
  return <EmailCreatorLogin {...props}/>;
}

function EmailCreatorLogin({ initialMode = 'signin', adminOnly = false }: { initialMode?: 'signin' | 'create'; adminOnly?: boolean }) {
  const qc = useQueryClient();
  const [, nav] = useLocation();
  const emailStart = useStartQtoneEmailLogin();
  const verify = useVerifyQtoneLoginCode();
  const [accountMode, setAccountMode] = useState<'signin' | 'create'>(initialMode);
  const [email, setEmail] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [lastSentAt, setLastSentAt] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const challenge = useGetQtoneOtpChallenge(challengeId, {
    query: {
      enabled: !!challengeId, queryKey: getGetQtoneOtpChallengeQueryKey(challengeId),
    },
  });
  const start = (e: FormEvent) => {
    e.preventDefault(); setError(''); setCode('');
    const opts = { onSuccess: (c: { challengeId: string }) => { setChallengeId(c.challengeId); setLastSentAt(Date.now()); }, onError: (e: unknown) => setError(signInErrorRaw(e)) };
    emailStart.mutate({ data: { email: email.trim() } }, opts);
  };
  const submitCode = (e: FormEvent) => {
    e.preventDefault(); setError('');
    verify.mutate({ data: { challengeId, code } }, {
      onSuccess: async user => {
        await applyAuthenticatedSession(qc, user);
        const requestedNext = new URLSearchParams(window.location.search).get('next');
        const safeNext = requestedNext && requestedNext.startsWith('/') && !requestedNext.startsWith('//') && !requestedNext.startsWith('/account')
          ? requestedNext
          : '/dashboard?welcome=1';
        const next = adminOnly ? '/admin' : safeNext;
        nav(await memberSignInDestination(next, !adminOnly && brandName === 'QTONE'));
      },
      onError: error => setError(signInError(error)),
    });
  };
  const resendCode = () => {
    if (emailStart.isPending || now - lastSentAt < 60_000) return;
    setError('');
    setCode('');
    emailStart.mutate({ data: { email: email.trim() } }, {
      onSuccess: c => { setChallengeId(c.challengeId); setLastSentAt(Date.now()); },
      onError: () => setError('A fresh code could not be sent. Wait a moment and try again.'),
    });
  };
  const c = challenge.data;
  const pending = emailStart.isPending;
  const expired = Boolean(c && Date.parse(c.expiresAt) <= now);
  const secondsRemaining = c ? Math.max(0, Math.ceil((Date.parse(c.expiresAt) - now) / 1000)) : 0;
  return <div className="page-frame page-enter member-signin-page"><div className="auth-layout member-signin-layout">
    <div className="auth-card" data-testid="card-creator-login">
      <div className="eyebrow">{brandName}</div><h2>{adminOnly ? 'Admin sign in' : accountMode === 'create' ? 'Create account' : 'Sign in'}</h2>
       {!challengeId && <p className="auth-card-intro">{adminOnly ? 'Use your approved admin email.' : 'Enter your email to receive a code.'}</p>}
      {!challengeId ? <form onSubmit={start} style={{ display: 'grid', gap: 16 }}>
        <label className="field"><span>Email address</span><input type="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" data-testid="input-login-email"/></label>
        {error && <div className="notice" role="alert">{error}</div>}
        <button className="button button-gold" disabled={pending} data-testid="button-send-code">{pending ? 'Sending…' : adminOnly ? 'Email me an admin code' : accountMode === 'create' ? 'Create account with email code' : 'Email me a code'} <ArrowUpRight size={15}/></button>
      </form> : <div style={{ display: 'grid', gap: 16 }}>
        {challenge.isError && <div className="notice" role="alert">This code could not be checked. It may have expired. <button className="text-button" onClick={resendCode} disabled={pending}>Send a fresh code</button></div>}
        {c && <div className="notice" data-testid="status-challenge"><Check size={16}/>{brandText(c.message)}{c.amount > 0 && ` (${money(c.amount, c.currency)})`}</div>}
        {!c && !challenge.isError && <div className="skeleton-line wide"/>}
        {expired && <div className="notice" role="alert">This code has expired. Request a new one; older codes cannot be used.</div>}
        {(c?.status === 'awaiting_otp' || c?.status === 'verified') && !expired && <form onSubmit={submitCode} style={{ display: 'grid', gap: 14 }}>
          <label className="field"><span>6-digit code · expires in {Math.floor(secondsRemaining / 60)}:{String(secondsRemaining % 60).padStart(2, '0')}</span><input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} autoComplete="one-time-code" data-testid="input-otp"/></label>
          {error && <div className="notice" role="alert">{error}</div>}
          <button className="button button-gold" disabled={verify.isPending || code.length !== 6} data-testid="button-verify-code">{verify.isPending ? 'Verifying…' : 'Verify and sign in'}</button>
        </form>}
        {c?.status === 'failed' && <div className="notice" role="alert">This sign-in attempt failed or expired.</div>}
        <button className="text-button" onClick={resendCode} disabled={pending || now - lastSentAt < 60_000} data-testid="button-email-resend">{pending ? 'Sending…' : now - lastSentAt < 60_000 ? `Resend in ${Math.ceil((60_000 - now + lastSentAt) / 1000)}s` : 'Send a new code'}</button>
        <button className="text-button" onClick={() => { setChallengeId(''); setError(''); }}>Start over</button>
      </div>}
      {!adminOnly && !challengeId && <div className="auth-create-switch">
        {accountMode === 'signin' ? <>New to {brandName}? <button type="button" className="text-button" onClick={() => setAccountMode('create')}>Create account</button></> : <>Already a member? <button type="button" className="text-button" onClick={() => setAccountMode('signin')}>Sign in</button></>}
      </div>}
      <div className="auth-switch">{adminOnly
        ? <><Link href="/admin/google-sign-in" data-testid="button-admin-google-sign-in">Or sign in with Google</Link><span aria-hidden="true">·</span><Link href="/" data-testid="link-back-from-admin-login">Back to {brandName}</Link></>
        : <details><summary>More</summary><Link href="/admin/login" data-testid="link-admin-sign-in">Admin sign in</Link></details>}</div>
    </div>
  </div></div>;
}

export function PayoutPanel() {
  const qc = useQueryClient();
  const rules = useGetQtoneCreatorFeeRules({ query: { queryKey: getGetQtoneCreatorFeeRulesQueryKey() } });
  const list = useListQtoneMyPayoutVerifications({ query: { queryKey: getListQtoneMyPayoutVerificationsQueryKey() } });
  const start = useStartQtonePayoutVerification();
  const [country, setCountry] = useState('');
  const [phone, setPhone] = useState('');
  const [activeId, setActiveId] = useState('');
  const [msg, setMsg] = useState('');
  const poll = useGetQtonePayoutVerification(activeId, {
    query: { enabled: !!activeId, queryKey: getGetQtonePayoutVerificationQueryKey(activeId), refetchInterval: (q) => (q.state.data?.status === 'pending' ? 3000 : false) },
  });
  const pollStatus = poll.data?.status;
  useEffect(() => { if (pollStatus && pollStatus !== 'pending') qc.invalidateQueries({ queryKey: getListQtoneMyPayoutVerificationsQueryKey() }); }, [pollStatus, qc]);
  const enabled = (rules.data?.payoutVerifications ?? []).filter(r => r.paymentEnabled);
  const rule = enabled.find(r => r.countryCode === country);
  const submit = (e: FormEvent) => {
    e.preventDefault(); setMsg('');
    start.mutate({ data: { countryCode: country, phone: phone.replace(/\s/g, '') } }, {
      onSuccess: v => { setActiveId(v.id); setMsg('Approve the payment prompt on that number to verify it.'); qc.invalidateQueries({ queryKey: getListQtoneMyPayoutVerificationsQueryKey() }); },
      onError: () => setMsg('Verification could not be started. Check the number and country.'),
    });
  };
  return <Panel className="payout-panel"><div className="form-panel-heading"><div><div className="eyebrow">PAYOUT NUMBER</div><h2>Verify your mobile money number</h2></div></div>
    <p className="social-muted">The one-time verification fee is charged to the mobile-money number you enter. That same verified number becomes your payout destination; the payer and payout number must match. Verification does not mean earnings have been paid out.</p>
    {rules.isLoading ? <div className="skeleton-line wide"/> : rules.isError ? <small>Fees could not be loaded. <button className="text-button" onClick={() => rules.refetch()}>Retry</button></small> :
      !enabled.length ? <div className="notice"><AlertCircle size={16}/>Payout verification is not open in any country yet.</div> :
      <form onSubmit={submit} className="form-grid">
        <label className="field"><span>Country</span><select value={country} onChange={e => setCountry(e.target.value)} required data-testid="select-payout-country"><option value="">Choose country</option>{enabled.map(r => <option key={r.countryCode} value={r.countryCode}>{r.countryName} · {money(r.payoutVerificationAmount, r.currencyCode)}</option>)}</select></label>
        <label className="field"><span>Mobile money number</span><input type="tel" required minLength={10} maxLength={18} value={phone} onChange={e => setPhone(e.target.value)} data-testid="input-payout-phone"/></label>
        <div className="full-field">{rule && <small>{money(rule.payoutVerificationAmount, rule.currencyCode)} is charged once from the number entered. That exact number is saved for payouts.</small>}</div>
        <button className="button button-gold" disabled={start.isPending || !country} data-testid="button-verify-payout">{start.isPending ? 'Starting…' : 'Verify number'}</button>
      </form>}
    {msg && <div className="notice">{msg}{pollStatus && ` Status: ${pollStatus}.`}</div>}
    {list.isError ? <small>Verifications could not be loaded. <button className="text-button" onClick={() => list.refetch()}>Retry</button></small> :
      list.data?.length ? <div style={{ display: 'grid', gap: 8, marginTop: 14 }}>{list.data.map(v => <div className="managed-item" key={v.id}><div className="managed-copy"><strong>{v.maskedPhone}</strong><small>{v.countryCode} · {money(v.amount, v.currencyCode)} · {new Date(v.createdAt).toLocaleDateString()}</small></div><span className="status-tag">{v.status}</span></div>)}</div> : null}
  </Panel>;
}

const blank: QtoneCreatorInvitationInput = { handle: '', displayName: '', bio: '', countryCode: '', primaryCategory: '', socialLinks: [], contactEmail: '', contactPhone: '' };
const alynSanoDraft: QtoneCreatorInvitationInput = {
  handle: 'alynsano',
  displayName: 'Alyn Sano',
  bio: '',
  countryCode: 'RW',
  primaryCategory: 'Music',
  socialLinks: [
    { platform: 'instagram', url: 'https://www.instagram.com/alynsano/' },
    { platform: 'x', url: 'https://x.com/alynsano/' },
    { platform: 'facebook', url: 'https://www.facebook.com/sanoalyn/' },
    { platform: 'tiktok', url: 'https://www.tiktok.com/@alynsano' },
    { platform: 'youtube', url: 'https://www.youtube.com/@AlynSano' },
    { platform: 'other', url: 'https://onerpm.link/alyn-sano-rumuri' },
  ],
  contactEmail: '',
  contactPhone: '',
};

function AdminPayoutFeeRules() {
  const qc = useQueryClient();
  const query = useListQtoneAdminPayoutFeeRules({
    query: { queryKey: getListQtoneAdminPayoutFeeRulesQueryKey() },
  });
  const save = useSaveQtoneAdminPayoutFeeRules();
  const [rules, setRules] = useState<QtoneAdminPayoutFeeRuleInput[]>([]);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (query.data?.rules) {
      setRules(query.data.rules.map(({ countryCode, countryName, currencyCode, amount, currencyExponent }) => ({
        countryCode, countryName, currencyCode, amount, currencyExponent,
      })));
    }
  }, [query.data]);

  const updateRule = (index: number, patch: Partial<QtoneAdminPayoutFeeRuleInput>) => {
    setRules(current => current.map((rule, i) => i === index ? { ...rule, ...patch } : rule));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setNotice('');
    save.mutate({ data: { rules } }, {
      onSuccess: result => {
        setRules(result.rules.map(({ countryCode, countryName, currencyCode, amount, currencyExponent }) => ({
          countryCode, countryName, currencyCode, amount, currencyExponent,
        })));
        setNotice('Payout verification fees saved. Payment availability still depends on a working provider route.');
        qc.invalidateQueries({ queryKey: getListQtoneAdminPayoutFeeRulesQueryKey() });
        qc.invalidateQueries({ queryKey: getGetQtoneCreatorFeeRulesQueryKey() });
      },
      onError: () => setNotice('The fee schedule could not be saved. Check the values and try again.'),
    });
  };

  return <div className="admin-access-fees" data-testid="admin-payout-fee-rules">
    <h3 className="subsection-title">Creator payout verification fees</h3>
    <p className="social-muted">Set the one-time fee for verifying a creator’s payout number. Defaults: Rwanda 100 RWF, Tanzania 100 TZS, and €0.30 for the international default. Changing a price does not activate a payment route.</p>
    {query.isLoading ? <div className="skeleton-line wide"/> : query.isError ? <p role="alert">Fee settings could not be loaded. <button type="button" className="text-button" onClick={() => query.refetch()}>Retry</button></p> :
      <form onSubmit={submit}>
        <div className="market-table-wrap">
          <table className="market-table">
            <thead><tr><th>Country / rule</th><th>Currency</th><th>Fee</th><th>Decimal places</th><th>Collection</th></tr></thead>
            <tbody>{rules.map((rule, index) => {
              const route = query.data?.rules.find(item => item.countryCode === rule.countryCode);
              return <tr key={rule.countryCode}>
                <td><strong>{rule.countryName}</strong><small>{rule.countryCode === 'DEFAULT' ? 'Fallback for countries without a custom fee' : rule.countryCode}</small></td>
                <td><input aria-label={`${rule.countryName} fee currency`} className="table-input" value={rule.currencyCode} maxLength={3} pattern="[A-Z]{3}" onChange={e => updateRule(index, { currencyCode: e.target.value.toUpperCase() })}/></td>
                <td><input aria-label={`${rule.countryName} verification fee`} className="table-input fee-amount-input" type="number" min="0" max="100000" step={1 / 10 ** rule.currencyExponent} value={rule.amount} onChange={e => updateRule(index, { amount: Number(e.target.value) })}/></td>
                <td><input aria-label={`${rule.countryName} currency decimal places`} className="table-input fee-exponent-input" type="number" min="0" max="3" value={rule.currencyExponent} onChange={e => updateRule(index, { currencyExponent: Number(e.target.value) })}/></td>
                <td><span className={`status-tag ${route?.paymentEnabled ? 'status-active' : ''}`}>{route?.paymentEnabled ? 'Ready' : 'Not connected'}</span></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {notice && <div className="notice" role="status">{notice}</div>}
        <div className="form-actions"><button className="button button-gold" disabled={save.isPending || !rules.length} data-testid="button-save-payout-fees">{save.isPending ? 'Saving…' : 'Save fee schedule'}</button></div>
      </form>}
  </div>;
}

export function AdminCreatorTools() {
  const qc = useQueryClient();
  const loginRules = useGetQtoneCreatorFeeRules({
    query: { queryKey: getGetQtoneCreatorFeeRulesQueryKey(), staleTime: 30_000 },
  });
  const invites = useListQtoneCreatorInvitations({ query: { queryKey: getListQtoneCreatorInvitationsQueryKey() } });
  const fees = useListQtoneCreatorFeePayments({ query: { queryKey: getListQtoneCreatorFeePaymentsQueryKey() } });
  const create = useCreateQtoneCreatorInvitation();
  const update = useUpdateQtoneCreatorInvitation();
  const [form, setForm] = useState<QtoneCreatorInvitationInput>(blank);
  const [editing, setEditing] = useState<QtoneCreatorInvitation | null>(null);
  const [link, setLink] = useState('');
  const [msg, setMsg] = useState('');
  const set = (p: Partial<QtoneCreatorInvitationInput>) => setForm(f => ({ ...f, ...p }));
  const done = (m: string) => { setMsg(m); setForm(blank); setEditing(null); setLink(''); qc.invalidateQueries({ queryKey: getListQtoneCreatorInvitationsQueryKey() }); };
  const submit = (e: FormEvent) => {
    e.preventDefault(); setMsg('');
    const links: QtoneSocialLink[] = link.trim() ? [...form.socialLinks, { platform: 'website', url: link.trim() }] : form.socialLinks;
    const contactEmail = form.contactEmail?.trim() || null; const contactPhone = form.contactPhone?.trim() || null;
    if (!contactEmail && !contactPhone) { setMsg('Add the creator’s verified email or phone number so they can claim this invitation.'); return; }
    if (editing) {
      const { displayName, bio, countryCode, primaryCategory } = form;
      update.mutate({ invitationId: editing.id, data: { displayName, bio, countryCode, primaryCategory, socialLinks: links, ...(editing.status === 'unclaimed' ? { contactEmail, contactPhone } : {}) } }, { onSuccess: () => done('Invitation updated.'), onError: () => setMsg('Update was rejected. Claimed invitations cannot change ownership contacts.') });
    } else create.mutate({ data: { ...form, handle: form.handle.replace(/^@/, ''), socialLinks: links, contactEmail, contactPhone } }, { onSuccess: () => done('Invitation created. It stays unclaimed until the creator signs in and verifies the listed email or phone.'), onError: () => setMsg('Invitation could not be created.') });
  };
  const edit = (i: QtoneCreatorInvitation) => { setEditing(i); setForm({ ...i, contactEmail: i.contactEmail ?? '', contactPhone: i.contactPhone ?? '' }); window.scrollTo({ top: document.getElementById('creator-tools')?.offsetTop ?? 0, behavior: 'smooth' }); };
  const succeeded = (fees.data ?? []).filter(f => f.status === 'succeeded');
  const totals = succeeded.reduce<Record<string, number>>((a, f) => { a[f.currencyCode] = (a[f.currencyCode] ?? 0) + f.amount; return a; }, {});
  const locked = editing && editing.status !== 'unclaimed';
  return <section className="admin-section" id="creator-tools" data-testid="section-creator-tools">
    <div className="admin-section-heading"><div><div className="eyebrow">CREATOR ACCESS</div><h2>Invitations and account safety</h2></div></div>
    {msg && <div className="notice" data-testid="status-admin-notice"><Check size={16}/>{msg}<button onClick={() => setMsg('')} aria-label="Dismiss">×</button></div>}
    <p className="social-muted">Creators can claim an invitation only after verifying its listed email or phone. Creating an invitation does not send an OTP. Use moderation tools for safety issues.</p>
    {!editing && <button type="button" className="button button-outline small-button" onClick={() => { setForm({ ...alynSanoDraft, socialLinks: [...alynSanoDraft.socialLinks] }); setLink(''); setMsg('Public channel links loaded as a draft. Add a verified contact; no invitation or OTP has been sent.'); }} data-testid="button-load-alyn-sano-draft">Load Alyn Sano test profile</button>}
    <h3 className="subsection-title">{editing ? `Edit invitation @${editing.handle}` : 'New invitation'}</h3>
    <form className="form-grid" onSubmit={submit} data-testid="form-invitation">
      <label className="field"><span>Handle</span><input value={form.handle} onChange={e => set({ handle: e.target.value })} disabled={!!editing} required minLength={2} maxLength={50} pattern="[a-zA-Z0-9_@]+"/></label>
      <label className="field"><span>Display name</span><input value={form.displayName} onChange={e => set({ displayName: e.target.value })} required minLength={2} maxLength={100}/></label>
      <label className="field"><span>Country code</span><input value={form.countryCode} onChange={e => set({ countryCode: e.target.value.toUpperCase() })} required minLength={2} maxLength={2}/></label>
      <label className="field"><span>Primary category</span><input value={form.primaryCategory} onChange={e => set({ primaryCategory: e.target.value })} required minLength={2} maxLength={80}/></label>
      <label className="field"><span>Sign-in email (optional)</span><input type="email" required={!form.contactPhone?.trim()} value={form.contactEmail ?? ''} onChange={e => set({ contactEmail: e.target.value })} disabled={!!locked} maxLength={254}/></label>
      <label className="field"><span>Sign-in phone (optional)</span><input type="tel" required={!form.contactEmail?.trim()} value={form.contactPhone ?? ''} onChange={e => set({ contactPhone: e.target.value })} disabled={!!locked} minLength={8} maxLength={18} placeholder="+250 7xx xxx xxx"/></label>
      <label className="field full-field"><span>Biography</span><textarea rows={3} maxLength={2000} value={form.bio} onChange={e => set({ bio: e.target.value })}/></label>
      <label className="field full-field"><span>Add website link (optional)</span><input type="url" value={link} onChange={e => setLink(e.target.value)} maxLength={500}/></label>
      {locked && <div className="full-field notice"><AlertCircle size={16}/>This invitation is {editing?.status}. Contact details are locked so account ownership cannot change.</div>}
      <div className="form-actions full-field"><button className="button button-gold" disabled={create.isPending || update.isPending} data-testid="button-save-invitation">{editing ? <Pencil size={14}/> : <Plus size={14}/>} {editing ? 'Save changes' : 'Create invitation'}</button>{editing && <button type="button" className="button button-outline" onClick={() => { setEditing(null); setForm(blank); }}>Cancel</button>}</div>
    </form>
    <h3 className="subsection-title">Invitations</h3>
    {invites.isLoading ? <div className="skeleton-line wide"/> : invites.isError ? <small>Could not load. <button className="text-button" onClick={() => invites.refetch()}>Retry</button></small> :
      invites.data?.length ? invites.data.map(i => <div className="admin-list-row" key={i.id} data-testid={`row-invitation-${i.id}`}><div><strong>{i.displayName}</strong><small> @{i.handle} · {i.countryCode} · {i.contactEmail || (i.contactPhone ? `phone •••• ${i.contactPhone.replace(/\D/g, '').slice(-4)}` : 'no claim contact')}</small></div><span className="status-tag">{i.status}</span><button className="button button-outline small-button" onClick={() => edit(i)}>Edit</button></div>) : <p className="social-muted">No invitations yet. Invited profiles remain unclaimed until the creator verifies the listed email or phone.</p>}
    <h3 className="subsection-title">Fee collections</h3>
    <AdminPayoutFeeRules />
    {loginRules.data?.phoneLoginPolicy && <div className="notice" data-testid="admin-phone-login-policy">
      <div>
        <strong>Phone login policy — {loginRules.data.phoneLoginPolicy.enabled ? 'Enabled' : 'Not enabled yet'}</strong>
        <p>{loginRules.data.phoneLoginPolicy.countries.map(c => money(c.amount, c.currencyCode)).join(' / ')} for {loginRules.data.phoneLoginPolicy.accessDays} days. Access must end at expiry and require sign-in again.</p>
        <p>{loginRules.data.phoneLoginPolicy.poolPercent}% to {brandName}’s pool; {loginRules.data.phoneLoginPolicy.adminPercent}% to the admin allocation. Provider processing costs come from the admin allocation, not the customer or creator pool. Phone-login payment collection is not active yet.</p>
        <p>This is an access fee, not airtime credit. These are launch rules, not a record of transfers or settled earnings. Payment-confirmed phone access is not yet enabled.</p>
      </div>
    </div>}
    {loginRules.isError && <p role="alert">Login policy could not be loaded. <button className="text-button" onClick={() => loginRules.refetch()}>Retry</button></p>}
    <p className="social-muted">Collections only. This is not creator earnings or payout settlement.</p>
    {fees.isLoading ? <div className="skeleton-line wide"/> : fees.isError ? <small>Could not load. <button className="text-button" onClick={() => fees.refetch()}>Retry</button></small> : <>
      <div className="stats-grid">{Object.entries(totals).map(([c, v]) => <div className="admin-metric" key={c}><span>Collected ({c})</span><strong>{v.toLocaleString()}</strong></div>)}{!Object.keys(totals).length && <p className="social-muted">Nothing collected yet.</p>}</div>
      {fees.data?.length ? <div className="market-table-wrap"><table className="market-table"><thead><tr><th>Date</th><th>Fee</th><th>Country</th><th>Amount</th><th>Status</th></tr></thead><tbody>{fees.data.map(f => <tr key={f.id}><td>{new Date(f.createdAt).toLocaleString()}</td><td>{f.feeType.replace('_', ' ')}</td><td>{f.countryCode}</td><td>{money(f.amount, f.currencyCode)}</td><td>{f.status}</td></tr>)}</tbody></table></div> : null}
    </>}
  </section>;
}

const signInError = (...args: Parameters<typeof signInErrorRaw>): string => brandText(signInErrorRaw(...args));
