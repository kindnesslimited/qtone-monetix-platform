import { type FormEvent, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { defaultCountries, parseCountry, PhoneInput } from 'react-international-phone';
import 'react-international-phone/style.css';
import {
  ArrowRight, Check, CircleAlert, Clock3, Headphones, LoaderCircle,
  MessageCircle, RefreshCw, Send, ShieldCheck, WalletCards, X,
} from 'lucide-react';
import {
  getGetAdminPaymentReportQueryKey, getGetAdminSiteContentQueryKey,
  getGetOwnerPaymentReportQueryKey,
  getGetSupportConversationQueryKey, getGetAdminSupportConversationQueryKey,
  getGetPublicSiteContentQueryKey,
  getListAdminSupportConversationsQueryKey, getListOwnerApplicationsQueryKey,
  useGetAdminPaymentReport, useGetAdminSiteContent, useGetOwnerPaymentReport,
  useGetPublicSiteContent, useGetSupportConversation, useListAdminSupportConversations,
  useGetAdminSupportConversation, useListOwnerApplications, useReplyAdminSupportConversation,
  useReviewOwnerApplication, useSendSupportMessage, useStartSupportConversation,
  useUpdateAdminSupportConversation, useUpdateSiteContent, useSubmitOwnerApplication,
} from '@workspace/api-client-react';
import type { OwnerApplication, PaymentLedgerRow, PaymentStationSummary } from '@workspace/api-client-react';
import { PublicLayout, usePublicCopy } from '@/components/public-site';
import { AppShell } from '@/App';

const dateLabel = (value?: string | null) => value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const currencyDigits = (currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
const money = (minor: number, currency: string) => {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(minor / (10 ** digits));
};
const registrationCountries = defaultCountries
  .map(parseCountry)
  .sort((a, b) => a.name.localeCompare(b.name));

function countryFlagEmoji(iso2: string) {
  return [...iso2.toUpperCase()]
    .map(letter => String.fromCodePoint(0x1f1e6 + letter.charCodeAt(0) - 65))
    .join('');
}

function FeatureHeading({ kicker, title, description }: { kicker: string; title: string; description: string }) {
  return <div className="feature-heading"><span className="section-index">{kicker}</span><h2>{title}</h2><p>{description}</p></div>;
}

function FeatureError({ retry }: { retry: () => void }) {
  return <div className="feature-message feature-error" role="alert"><CircleAlert size={19} /><div><strong>We couldn’t load this view</strong><p>Check your connection and try again.</p></div><button className="button button-secondary button-small" onClick={retry}><RefreshCw size={14} /> Retry</button></div>;
}

export function OwnerApplicationPage() {
  const applicationTitle = usePublicCopy(/owners\.title/i, 'Bring your station\nto Monetix.');
  const applicationSummary = usePublicCopy(/owners\.summary/i, 'Share a few details about your radio or TV service. The Monetix team will review your market, stream and payment setup before confirming next steps.');
  const applicationSuccess = usePublicCopy(/owners\.success/i, 'Your request is saved. We’ll review your station details and contact you using the email you provided.');
  const submit = useSubmitOwnerApplication();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ contactName: '', email: '', phone: '', stationName: '', mediaType: 'radio' as 'radio' | 'tv' | 'both', country: '', website: '', message: '' });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const phoneDigits = form.phone.replace(/\D/g, '');
    const countryName = registrationCountries.find(item => item.iso2 === form.country)?.name;
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
      setError('Choose a country flag for the phone and enter the full local number.');
      return;
    }
    if (!countryName) {
      setError('Select the country where the broadcaster is headquartered.');
      return;
    }
    submit.mutate({ data: { ...form, contactName: form.contactName.trim(), email: form.email.trim(), phone: form.phone.trim(), stationName: form.stationName.trim(), country: countryName, website: form.website.trim() || null, message: form.message.trim() || null } }, {
      onSuccess: () => setSent(true),
      onError: () => setError('Your application could not be sent. Please try again.'),
    });
  };
  return <PublicLayout><main className="feature-public">
     <section className="application-intro"><span className="public-eyebrow"><i /> FOR RADIO &amp; TV BROADCASTERS</span><h1 style={{ whiteSpace: 'pre-line' }} data-testid="text-owner-application-heading">{applicationTitle}</h1><p>{applicationSummary}</p><div className="application-promise"><ShieldCheck size={18} /><span>Application review does not automatically create an account or provision a stream.</span></div></section>
    <section className="application-form-wrap">
       {sent ? <div className="application-success" role="status"><span><Check size={22} /></span><span className="section-index">APPLICATION RECEIVED</span><h2>Thanks for introducing your station.</h2><p data-testid="text-owner-application-success">{applicationSuccess} If approved, sign in with the same verified email address you provided here. Approval alone does not provision a broadcast stream.</p><Link className="monetix-button button-deep" href="/">Return to Monetix <ArrowRight size={15} /></Link></div> :
      <form onSubmit={onSubmit} className="feature-form">
        <div className="feature-form-top"><span className="section-index">BROADCASTER APPLICATION / 01</span><h2>Start with the station basics.</h2><p>Required fields are marked. We only use this information to review your request and contact you.</p></div>
        <div className="feature-form-grid">
          <label>Contact name<input required minLength={2} maxLength={120} autoComplete="name" value={form.contactName} onChange={e => setForm({ ...form, contactName: e.target.value })} data-testid="input-application-contact" /></label>
          <label>Email address<input required type="email" maxLength={320} autoComplete="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} data-testid="input-application-email" /></label>
          <label>Phone number <span>Choose the flag to set your calling code</span><PhoneInput className="feature-phone-input" inputClassName="feature-phone-field" defaultCountry="rw" preferredCountries={['rw', 'tz', 'it']} value={form.phone} onChange={phone => setForm(current => ({ ...current, phone }))} required inputProps={{ id: 'application-phone', autoComplete: 'tel', 'aria-label': 'Phone number with country calling code' }} /></label>
          <label>Broadcaster name<input required minLength={2} maxLength={120} value={form.stationName} onChange={e => setForm({ ...form, stationName: e.target.value })} data-testid="input-application-station" /></label>
          <label>What do you operate?<select required value={form.mediaType} onChange={e => setForm({ ...form, mediaType: e.target.value as 'radio' | 'tv' | 'both' })} data-testid="input-application-media-type"><option value="radio">Radio</option><option value="tv">TV</option><option value="both">Radio and TV</option></select></label>
          <label>Headquarters country<select required autoComplete="country-name" value={form.country} onChange={e => setForm({ ...form, country: e.target.value })} data-testid="input-application-country"><option value="">Choose a country</option>{registrationCountries.map(item => <option key={item.iso2} value={item.iso2}>{countryFlagEmoji(item.iso2)} {item.name}</option>)}</select></label>
          <label>Station website <span>Optional</span><input type="url" maxLength={300} placeholder="https://" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} data-testid="input-application-website" /></label>
          <label className="feature-form-wide">Tell us about the station <span>Optional</span><textarea maxLength={800} rows={4} value={form.message} onChange={e => setForm({ ...form, message: e.target.value })} placeholder="What do you broadcast, and what would you like to build with Monetix?" data-testid="input-application-message" /></label>
        </div>
        {error && <p className="inline-error" role="alert"><CircleAlert size={15} />{error}</p>}
        <div className="feature-form-submit"><span>We’ll email the address entered above with an update.</span><button className="monetix-button button-deep" disabled={submit.isPending} data-testid="button-submit-application">{submit.isPending ? <LoaderCircle className="spin" size={16} /> : <Send size={15} />}{submit.isPending ? 'Sending application' : 'Send application'}</button></div>
      </form>}
    </section>
  </main></PublicLayout>;
}

function ApplicationStatus({ status }: { status: string }) {
  return <span className={`feature-status status-${status}`} data-testid={`status-application-${status}`}>{status}</span>;
}

export function OwnerApplicationsPage() {
  const query = useListOwnerApplications({ query: { queryKey: getListOwnerApplicationsQueryKey() } });
  const review = useReviewOwnerApplication();
  const client = useQueryClient();
  const [filter, setFilter] = useState('all');
  const [assignment, setAssignment] = useState<Record<string, string>>({});
  const [reviewError, setReviewError] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');
  const list = useMemo(() => (query.data || []).filter(app => filter === 'all' || app.status === filter), [query.data, filter]);
  const decide = (app: OwnerApplication, status: 'approved' | 'rejected' | 'suspended' | 'pending') => {
    if (status === 'approved' && !(assignment[app.id]?.trim() || app.stationSlug)) {
      setReviewError({ ...reviewError, [app.id]: 'Assign a station slug before approval so the owner report can be connected.' });
      return;
    }
    setReviewError({ ...reviewError, [app.id]: '' });
    setBusyId(app.id);
    review.mutate({ id: app.id, data: { status, ...(status === 'approved' ? { stationSlug: assignment[app.id]?.trim() || app.stationSlug || null } : {}) } }, {
      onSuccess: () => client.invalidateQueries({ queryKey: getListOwnerApplicationsQueryKey() }),
      onSettled: () => setBusyId(''),
    });
  };
  return <AppShell title="Broadcaster applications" eyebrow="OWNER INTAKE / 05">
    <FeatureHeading kicker="REVIEW QUEUE" title="A careful first hello." description="Review station requests, then approve, decline, or suspend. Add a station slug when one is ready to connect to an owner report." />
    <div className="feature-toolbar"><span>{query.data?.length ?? '—'} applications received</span><label>Show <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter applications"><option value="all">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="suspended">Suspended</option></select></label></div>
    {query.isLoading ? <div className="feature-skeleton"><i /><i /><i /></div> : query.isError ? <FeatureError retry={() => query.refetch()} /> : list.length ? <div className="application-list">{list.map(app => <article className="application-card" key={app.id} data-testid={`card-application-${app.id}`}>
       <header><div><span className="section-index">RECEIVED {dateLabel(app.createdAt)}</span><h3>{app.stationName}</h3><p>{app.mediaType === 'both' ? 'Radio and TV' : app.mediaType.toUpperCase()} · HQ {app.country} · {app.contactName}</p></div><ApplicationStatus status={app.status} /></header>
      <div className="application-details"><a href={`mailto:${app.email}`}>{app.email}</a><a href={`tel:${app.phone}`}>{app.phone}</a>{app.website && <a href={app.website} target="_blank" rel="noreferrer">{app.website}</a>}</div>
      {app.message && <blockquote>{app.message}</blockquote>}
      {app.status === 'pending' && <div className="application-review"><label>Station slug <span>Assign only when the station record is ready</span><input value={assignment[app.id] ?? ''} onChange={e => setAssignment({ ...assignment, [app.id]: e.target.value })} placeholder="station-slug" data-testid={`input-assignment-${app.id}`} /></label><div className="application-actions"><button className="button button-primary button-small" disabled={busyId === app.id} onClick={() => decide(app, 'approved')}>{busyId === app.id ? <LoaderCircle className="spin" size={14} /> : <Check size={14} />} Approve</button><button className="button button-secondary button-small" disabled={busyId === app.id} onClick={() => decide(app, 'rejected')}><X size={14} /> Decline</button></div></div>}
      {app.status === 'approved' && <div className="application-assignment"><span>ASSIGNED STATION</span>{app.stationSlug ? <strong>{app.stationSlug}</strong> : <><small>A report will appear after an administrator assigns a station slug.</small><label>Station slug<input value={assignment[app.id] ?? ''} onChange={e => setAssignment({ ...assignment, [app.id]: e.target.value })} placeholder="station-slug" data-testid={`input-assignment-${app.id}`} /></label><button className="button button-primary button-small" disabled={busyId === app.id} onClick={() => decide(app, 'approved')}>Save station assignment</button></>}</div>}
      {reviewError[app.id] && <p className="inline-error"><CircleAlert size={14} /> {reviewError[app.id]}</p>}
      {app.status !== 'pending' && app.status !== 'approved' && <button className="button button-secondary button-small" disabled={busyId === app.id} onClick={() => decide(app, 'pending')}>Reopen for review</button>}
      {review.isError && busyId === '' && <p className="inline-error"><CircleAlert size={14} /> Application review was not saved. Try again.</p>}
    </article>)}</div> : <div className="feature-empty"><Headphones size={22} /><strong>{filter === 'all' ? 'No applications yet' : `No ${filter} applications`}</strong><p>New broadcaster applications will appear here for review.</p></div>}
  </AppShell>;
}

function PaymentTotals({ stations }: { stations: PaymentStationSummary[] }) {
  const rows = stations.reduce((acc, station) => ({
    confirmed: acc.confirmed + station.confirmedCollectedMinor,
    owner: acc.owner + station.ownerAllocationMinor,
    monetix: acc.monetix + station.monetixAllocationMinor,
    succeeded: acc.succeeded + station.succeededCount,
    pending: acc.pending + station.pendingCount,
    failed: acc.failed + station.failedCount,
  }), { confirmed: 0, owner: 0, monetix: 0, succeeded: 0, pending: 0, failed: 0 });
  const currency = stations.length === 1 ? stations[0].currency : '';
  return <div className="report-summary">
    <div className="report-total"><span>CONFIRMED COLLECTION</span><strong>{currency ? money(rows.confirmed, currency) : 'See station breakdown'}</strong><small>{rows.succeeded} succeeded transactions · rollup covers full ledger</small></div>
    <div><span>PENDING</span><strong>{rows.pending}</strong><small>Not counted as collection</small></div>
    <div><span>FAILED</span><strong>{rows.failed}</strong><small>Shown separately</small></div>
    <p className="allocation-disclaimer"><ShieldCheck size={15} /> Allocation is a ledger split, not proof of payout or settlement. Review settlement status separately.</p>
  </div>;
}

function PaymentReport({ admin }: { admin: boolean }) {
  const adminReport = useGetAdminPaymentReport({ query: { enabled: admin, queryKey: getGetAdminPaymentReportQueryKey() } });
  const ownerReport = useGetOwnerPaymentReport({ query: { enabled: !admin, queryKey: getGetOwnerPaymentReportQueryKey() } });
  const report = admin ? adminReport : ownerReport;
  const title = admin ? 'Payment reports' : 'Collection report';
  return <AppShell title={title} eyebrow={admin ? 'COLLECTION LEDGER / 06' : 'OWNER REPORT / 02'}>
    <FeatureHeading kicker={admin ? 'ADMINISTRATOR REPORT' : 'YOUR STATIONS'} title={admin ? 'Collections, clearly separated.' : 'A clear view of your collections.'} description="Confirmed collection includes succeeded payments only. Pending and failed attempts stay separate, and allocation does not confirm payout." />
    {report.isLoading ? <div className="feature-skeleton"><i /><i /><i /></div> : report.isError ? <FeatureError retry={() => report.refetch()} /> : report.data ? <>
      <div className="report-note"><Clock3 size={15} /> Generated {dateLabel(report.data.generatedAt)} <span>Latest 500 transaction details; summary totals cover the full payment ledger.</span></div>
      <PaymentTotals stations={report.data.stations} />
      {report.data.note && <p className="report-api-note">{report.data.note}</p>}
      <section className="report-section"><div className="report-section-head"><div><span className="section-index">01 / BY STATION</span><h3>Collection summaries</h3></div></div>
        {report.data.stations.length ? <div className="report-station-list">{report.data.stations.map(station => <article className="report-station" key={station.stationSlug}><div className="report-station-title"><strong>{station.stationName}</strong><code>{station.stationSlug}</code></div><div><span>CONFIRMED</span><strong>{money(station.confirmedCollectedMinor, station.currency)}</strong></div><div><span>TRANSACTIONS</span><strong>{station.succeededCount} succeeded · {station.pendingCount} pending · {station.failedCount} failed</strong></div><div><span>ALLOCATIONS / NOT SETTLEMENT</span><strong>Owner {money(station.ownerAllocationMinor, station.currency)} · Monetix {money(station.monetixAllocationMinor, station.currency)}</strong></div><div><span>SETTLEMENT STATE</span><strong>{station.settlementPaidCount} paid · {station.settlementPendingCount} awaiting</strong></div><small>{station.providerFeesKnown ? 'Provider fees reported' : 'Provider fee details unavailable'}</small></article>)}</div> : <div className="feature-empty"><WalletCards size={22} /><strong>No station collections to report</strong><p>Station-level totals appear when a reportable station has payment activity.</p></div>}
      </section>
      <section className="report-section"><div className="report-section-head"><div><span className="section-index">02 / RECENT ACTIVITY</span><h3>Latest transaction details</h3></div><span className="report-row-count">{report.data.transactions.length} rows</span></div>
        {report.data.transactions.length ? <div className="ledger-wrap"><table className="ledger-table"><thead><tr><th>Station</th><th>Time</th><th>Collection</th><th>Amount</th><th>Owner allocation</th><th>Monetix allocation</th><th>Settlement</th></tr></thead><tbody>{report.data.transactions.map((row: PaymentLedgerRow) => <tr key={row.id} data-testid={`row-payment-${row.id}`}><td>{row.stationSlug}<small>{row.country} · {row.collectionMethod.replaceAll('_', ' ')}</small></td><td>{dateLabel(row.createdAt)}</td><td><ApplicationStatus status={row.status} /></td><td>{money(row.amountMinor, row.currency)}</td><td>{money(row.ownerAllocationMinor, row.currency)}</td><td>{money(row.monetixAllocationMinor, row.currency)}</td><td><ApplicationStatus status={row.settlementStatus} /></td></tr>)}</tbody></table></div> : <div className="feature-empty compact-empty"><WalletCards size={20} /><strong>No transaction details in this report</strong><p>New activity will be listed when available.</p></div>}
      </section>
    </> : null}
  </AppShell>;
}

export function AdminPaymentReportPage() { return <PaymentReport admin />; }
export function OwnerPaymentReportPage() { return <PaymentReport admin={false} />; }

export function WebsiteContentPage() {
  const content = useGetAdminSiteContent({ query: { queryKey: getGetAdminSiteContentQueryKey() } });
  const update = useUpdateSiteContent();
  const client = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState('');
  const save = (key: string, value: string) => update.mutate({ key, data: { value } }, { onSuccess: result => {
    setSaved(key);
    client.setQueryData(getGetAdminSiteContentQueryKey(), (old: typeof content.data) => old?.map(item => item.key === key ? result : item));
    client.invalidateQueries({ queryKey: getGetPublicSiteContentQueryKey() });
    window.setTimeout(() => setSaved(current => current === key ? '' : current), 1800);
  } });
  const grouped = useMemo(() => (content.data || []).reduce<Record<string, typeof content.data>>((groups, item) => {
    (groups[item.page] ||= []).push(item);
    return groups;
  }, {}), [content.data]);
  return <AppShell title="Website copy" eyebrow="PUBLIC CONTENT / 07">
    <FeatureHeading kicker="DATABASE-BACKED COPY" title="Words the public sees." description="Edit only the content fields returned by the content service. Empty values use the website’s built-in defaults." />
    {content.isLoading ? <div className="feature-skeleton"><i /><i /><i /></div> : content.isError ? <FeatureError retry={() => content.refetch()} /> : content.data?.length ? Object.entries(grouped).map(([page, fields]) => <section className="cms-group" key={page}><div className="cms-group-heading"><span className="section-index">PAGE / {page.toUpperCase()}</span><h3>{page.replaceAll('_', ' ')}</h3></div>{fields?.map(field => <form className="cms-field" key={field.key} onSubmit={event => { event.preventDefault(); save(field.key, values[field.key] ?? field.value); }}><div className="cms-field-heading"><div><strong>{field.label}</strong><code>{field.key}</code></div><span>{field.isCustomized ? 'CUSTOMIZED' : 'DEFAULT COPY'}</span></div><textarea maxLength={2000} rows={Math.min(6, Math.max(2, Math.ceil((values[field.key] ?? field.value).length / 95)))} value={values[field.key] ?? field.value} onChange={event => setValues({ ...values, [field.key]: event.target.value })} data-testid={`input-site-copy-${field.key}`} /><div className="cms-actions"><small>{field.updatedAt ? `Last updated ${dateLabel(field.updatedAt)}` : 'Not customized'}</small><button className="button button-primary button-small" disabled={update.isPending}>{update.isPending && update.variables?.key === field.key ? <LoaderCircle className="spin" size={14} /> : saved === field.key ? <Check size={14} /> : null}{saved === field.key ? 'Saved' : 'Save copy'}</button></div></form>)}</section>) : <div className="feature-empty"><CircleAlert size={21} /><strong>No editable copy fields returned</strong><p>The editor only shows fields configured by the website content service.</p></div>}
  </AppShell>;
}

export function VisitorSupportChat() {
  const client = useQueryClient();
  const conversation = useGetSupportConversation({ query: { queryKey: getGetSupportConversationQueryKey(), refetchInterval: 5000 } });
  const start = useStartSupportConversation();
  const send = useSendSupportMessage();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const state = conversation.data;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = message.trim();
    if (!text) return;
    const onSuccess = () => { setMessage(''); client.invalidateQueries({ queryKey: getGetSupportConversationQueryKey() }); };
    if (!state?.conversation) start.mutate({ data: { contactName: name.trim(), contactEmail: email.trim(), message: text } }, { onSuccess });
    else send.mutate({ data: { message: text } }, { onSuccess });
  };
  const pending = start.isPending || send.isPending;
  return <div className="visitor-chat">
    {open && <section className="visitor-chat-panel" aria-label="Monetix visitor support">
      <header><div><span className="section-index">MONETIX SUPPORT</span><strong>Talk with our team</strong><small>Replies appear here automatically.</small></div><button aria-label="Close support chat" onClick={() => setOpen(false)}><X size={17} /></button></header>
      <div className="visitor-chat-messages" aria-live="polite">
        {conversation.isLoading && <div className="chat-loading"><i /><i /><i /></div>}
        {conversation.isError && <div className="chat-inline-error"><CircleAlert size={15} /> Could not load your conversation. <button onClick={() => conversation.refetch()}>Retry</button></div>}
        {!conversation.isLoading && !conversation.isError && !state?.conversation && <div className="chat-welcome"><MessageCircle size={21} /><strong>How can we help?</strong><p>Leave a note for the Monetix team. No account needed.</p></div>}
        {state?.messages.map(item => <div className={`chat-bubble chat-${item.sender}`} key={item.id}><span>{item.sender === 'admin' ? 'MONETIX TEAM' : 'YOU'}</span><p>{item.body}</p><small>{dateLabel(item.createdAt)}</small></div>)}
        {state?.conversation?.status === 'closed' && <div className="chat-closed-note">This conversation is marked closed. You can still send a message if you need more help.</div>}
      </div>
      <form className="visitor-chat-form" onSubmit={submit}>
        {!state?.conversation && <><input required minLength={2} maxLength={120} placeholder="Your name" value={name} onChange={e => setName(e.target.value)} aria-label="Your name" data-testid="input-chat-name" /><input required type="email" maxLength={320} placeholder="Email address" value={email} onChange={e => setEmail(e.target.value)} aria-label="Email address" data-testid="input-chat-email" /></>}
        <div className="chat-compose"><textarea required maxLength={2000} rows={2} placeholder="Write a message…" value={message} onChange={e => setMessage(e.target.value)} aria-label="Message" data-testid="input-chat-message" /><button aria-label="Send message" disabled={pending} data-testid="button-send-chat">{pending ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}</button></div>
        {(start.isError || send.isError) && <p className="chat-inline-error"><CircleAlert size={14} /> Message could not be sent. Please retry.</p>}
      </form>
    </section>}
    <button className="visitor-chat-toggle" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="button-open-support-chat">{open ? <X size={18} /> : <MessageCircle size={18} />}<span>{open ? 'Close' : 'Contact'}</span></button>
  </div>;
}

export function AdminSupportPage() {
  const client = useQueryClient();
  const list = useListAdminSupportConversations({ query: { queryKey: getListAdminSupportConversationsQueryKey(), refetchInterval: 7000 } });
  const [selected, setSelected] = useState('');
  const [reply, setReply] = useState('');
  const active = selected || list.data?.[0]?.id || '';
  const detail = useGetAdminSupportConversation(active, { query: { enabled: !!active, queryKey: getGetAdminSupportConversationQueryKey(active), refetchInterval: 5000 } });
  const send = useReplyAdminSupportConversation();
  const update = useUpdateAdminSupportConversation();
  const conversation = detail.data?.conversation;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!active || !reply.trim()) return;
    send.mutate({ id: active, data: { message: reply.trim() } }, { onSuccess: () => { setReply(''); client.invalidateQueries({ queryKey: getGetAdminSupportConversationQueryKey(active) }); client.invalidateQueries({ queryKey: getListAdminSupportConversationsQueryKey() }); } });
  };
  const toggle = () => {
    if (!active || !conversation) return;
    update.mutate({ id: active, data: { status: conversation.status === 'open' ? 'closed' : 'open' } }, { onSuccess: () => { client.invalidateQueries({ queryKey: getGetAdminSupportConversationQueryKey(active) }); client.invalidateQueries({ queryKey: getListAdminSupportConversationsQueryKey() }); } });
  };
  return <AppShell title="Support inbox" eyebrow="VISITOR MESSAGES / 08">
    <FeatureHeading kicker="COOKIE-BACKED CONVERSATIONS" title="Good service starts with a reply." description="Read visitor messages, respond in context, and reopen or close a thread. New visitor messages also trigger admin email alerts." />
    <div className="support-inbox">
      <aside className="support-thread-list"><div className="support-list-heading"><span className="section-index">INBOX</span><strong>{list.data?.length ?? 0} conversations</strong></div>
        {list.isLoading ? <div className="feature-skeleton"><i /><i /></div> : list.isError ? <FeatureError retry={() => list.refetch()} /> : list.data?.length ? list.data.map(item => <button key={item.id} className={`support-thread ${active === item.id ? 'selected' : ''}`} onClick={() => { setSelected(item.id); setReply(''); }} data-testid={`button-thread-${item.id}`}><span className="support-thread-top"><strong>{item.contactName}</strong><span className={`feature-status status-${item.status}`}>{item.status}</span></span><small>{item.contactEmail}</small><p>{item.lastMessage || 'No messages yet'}</p><span className="support-thread-foot">{dateLabel(item.lastMessageAt)}{item.unreadCount > 0 && <b>{item.unreadCount} new</b>}</span></button>) : <div className="support-list-empty">No conversations yet. Visitor messages will appear here.</div>}
      </aside>
      <section className="support-thread-detail">
        {!active ? <div className="support-detail-empty"><MessageCircle size={25} /><strong>Select a conversation</strong><p>Choose a visitor thread to read and reply.</p></div> : detail.isLoading ? <div className="feature-skeleton"><i /><i /><i /></div> : detail.isError ? <FeatureError retry={() => detail.refetch()} /> : conversation ? <>
          <header className="support-detail-header"><div><span className="section-index">VISITOR / {conversation.id.slice(0, 8).toUpperCase()}</span><h3>{conversation.contactName}</h3><a href={`mailto:${conversation.contactEmail}`}>{conversation.contactEmail}</a></div><div><span className={`feature-status status-${conversation.status}`}>{conversation.status}</span><button className="button button-secondary button-small" onClick={toggle} disabled={update.isPending}>{update.isPending ? <LoaderCircle className="spin" size={14} /> : null}{conversation.status === 'open' ? 'Close thread' : 'Reopen thread'}</button></div></header>
          <div className="admin-chat-messages">{detail.data?.messages.map(item => <article className={`chat-bubble chat-${item.sender}`} key={item.id}><span>{item.sender === 'admin' ? 'MONETIX TEAM' : conversation.contactName}</span><p>{item.body}</p><small>{dateLabel(item.createdAt)}</small></article>)}</div>
           <form className="admin-reply-form" onSubmit={submit}><textarea required maxLength={2000} rows={3} value={reply} onChange={e => setReply(e.target.value)} placeholder="Write a considered reply…" aria-label="Reply to visitor" data-testid="input-support-reply" /><div><span>The visitor sees your reply in their chat when they return.</span><button className="button button-primary" disabled={send.isPending} data-testid="button-send-support-reply">{send.isPending ? <LoaderCircle className="spin" size={15} /> : <Send size={15} />} Send reply</button></div>{send.isError && <p className="inline-error"><CircleAlert size={14} /> Reply could not be sent.</p>}</form>
        </> : null}
      </section>
    </div>
  </AppShell>;
}
