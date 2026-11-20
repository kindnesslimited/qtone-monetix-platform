import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { AlertCircle, ArrowUpRight, Check, Clock3, LockKeyhole, MessageSquareText, Send, ShieldCheck } from 'lucide-react';
import { QTONE_COUNTRIES } from '../lib/country-options';
import {
  getListMonetixWhatsAppNumberRequestsQueryKey,
  useCreateMonetixWhatsAppNumberRequest,
  useGetQtoneCurrentUser,
  useListMonetixWhatsAppNumberRequests,
} from '@workspace/api-client-react';
import type { MonetixWhatsAppNumberRequest, MonetixWhatsAppNumberRequestInput, MonetixWhatsAppNumberRequestStatus } from '@workspace/api-client-react';
import { CreatorAssignedNumbersPanel } from './MonetixWhatsAppNumbers';
import './MonetixWhatsApp.css';

const statusLabels: Record<MonetixWhatsAppNumberRequestStatus, string> = {
  request_submitted: 'Request submitted',
  pending_admin_review: 'Under review',
  approved: 'Approved',
  registration_in_progress: 'Registration in progress',
  awaiting_verification: 'Awaiting verification',
  pending_meta_approval: 'Pending Meta approval',
  active: 'Number assigned',
  rejected: 'Not approved',
  suspended: 'Suspended',
  disconnected: 'Disconnected',
};

const initialForm = { phoneNumber: '', countryCode: '', businessDisplayName: '', businessDescription: '', additionalInfo: '' };

function readableDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function RequestCard({ request }: { request: MonetixWhatsAppNumberRequest }) {
  const countryName = QTONE_COUNTRIES.find(country => country.code === request.countryCode)?.name ?? request.countryCode;
  return (
    <article className="mx-wa__request" data-testid={`card-whatsapp-request-${request.id}`}>
      <div className="mx-wa__request-top">
        <div>
          <h3>{request.businessDisplayName}</h3>
          <div className="mx-wa__request-meta">
            <span>{countryName}</span><span>{request.phoneNumber}</span><span>Submitted {readableDate(request.createdAt)}</span>
          </div>
        </div>
        <span className="mx-wa__status" data-status={request.status} data-testid={`status-whatsapp-request-${request.id}`}>
          {statusLabels[request.status] ?? request.status.replaceAll('_', ' ')}
        </span>
      </div>
      <p>{request.businessDescription}</p>
      {request.statusMessage && <div className="mx-wa__message"><strong>Update from Monetix</strong>{request.statusMessage}</div>}
    </article>
  );
}

export function MonetixWhatsAppCreatorPage() {
  const queryClient = useQueryClient();
  const user = useGetQtoneCurrentUser();
  const isActiveMonetixCreator = !!user.data?.signedIn
    && user.data.role === 'creator'
    && user.data.creatorProfile?.status === 'active'
    && user.data.creatorProfile.countryCode !== 'RW';
  const requests = useListMonetixWhatsAppNumberRequests({ query: { queryKey: getListMonetixWhatsAppNumberRequestsQueryKey(), enabled: isActiveMonetixCreator } });
  const createRequest = useCreateMonetixWhatsAppNumberRequest();
  const [form, setForm] = useState(initialForm);
  const [success, setSuccess] = useState('');
  const [clientError, setClientError] = useState('');
  const hasOpenRequest = (requests.data ?? []).some(request => !['rejected', 'disconnected'].includes(request.status));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setClientError('');
    setSuccess('');
    const input: MonetixWhatsAppNumberRequestInput = {
      phoneNumber: form.phoneNumber.trim(),
      countryCode: form.countryCode,
      businessDisplayName: form.businessDisplayName.trim(),
      businessDescription: form.businessDescription.trim(),
      ...(form.additionalInfo.trim() ? { additionalInfo: form.additionalInfo.trim() } : {}),
    };
    if (input.phoneNumber.replace(/\D/g, '').length < 9) {
      setClientError('Enter a phone number with at least 9 digits, including its country calling code.');
      return;
    }
    if (!input.countryCode) {
      setClientError('Choose the country where this number is registered.');
      return;
    }
    createRequest.mutate({ data: input }, {
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: getListMonetixWhatsAppNumberRequestsQueryKey() });
        setForm(initialForm);
        setSuccess('Your request was submitted. You can follow its status here.');
      },
    });
  }

  if (user.isLoading) {
    return <main className="mx-wa" data-testid="page-monetix-whatsapp-creator"><div className="mx-wa__skeleton" aria-label="Checking creator access"/></main>;
  }
  if (user.isError) {
    return <main className="mx-wa" data-testid="page-monetix-whatsapp-creator"><div className="mx-wa__error" role="alert"><AlertCircle size={18}/><strong>Creator access could not be checked.</strong><button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={() => user.refetch()}>Try again</button></div></main>;
  }
  if (!user.data?.signedIn) {
    return <main className="mx-wa" data-testid="page-monetix-whatsapp-creator"><section className="mx-wa__panel mx-wa__gate"><div className="mx-wa__eyebrow">CREATOR ACCESS</div><h1>Sign in to continue.</h1><p>This request is available to active Monetix creators.</p><Link href="/creator-login" className="mx-wa__button">Sign in</Link></section></main>;
  }
  if (!isActiveMonetixCreator) {
    return <main className="mx-wa" data-testid="page-monetix-whatsapp-creator"><section className="mx-wa__panel mx-wa__gate"><div className="mx-wa__eyebrow">MONETIX CREATOR ACCESS</div><h1>Active creator access required.</h1><p>This request is for active Monetix creators outside Rwanda. QTONE accounts use their separate creator workspace.</p><Link href="/studio" className="mx-wa__button mx-wa__button--quiet">Back to Studio</Link></section></main>;
  }

  return (
    <main className="mx-wa" data-testid="page-monetix-whatsapp-creator">
      <header className="mx-wa__masthead">
        <div className="mx-wa__brand"><div className="mx-wa__mark"><MessageSquareText size={19} /></div><div><strong>MONETIX</strong><span>Creator Studio</span></div></div>
        <span className="mx-wa__eyebrow">Business tools</span>
      </header>
      <section className="mx-wa__hero">
        <div className="mx-wa__eyebrow">WhatsApp Business numbers</div>
        <h1>A clear path to a business number.</h1>
        <p>Share your business details with the Monetix team. We review your request and, once approved, assign a verified business number from the Monetix account.</p>
      </section>
      <div className="mx-wa__notice" role="note">
        <ShieldCheck size={19} />
        <div><strong>Request, review and verified assignment.</strong> Messaging, inbox and automated replies are not available yet. Assigned numbers are confirmed live with Meta before they appear below. Never share WhatsApp verification codes with anyone.</div>
      </div>
      <CreatorAssignedNumbersPanel enabled={isActiveMonetixCreator} />
      <div className="mx-wa__layout">
        <section className="mx-wa__panel" aria-labelledby="mx-wa-create-title">
          <div className="mx-wa__panel-heading"><div><h2 id="mx-wa-create-title">Request a number</h2><p>Use the number you intend to use for this business.</p></div><LockKeyhole size={18} color="#2e7355" /></div>
          <form className="mx-wa__form" onSubmit={submit}>
            <div className="mx-wa__form-grid">
              <div className="mx-wa__field"><label htmlFor="mx-wa-country">Number country</label>
                <select id="mx-wa-country" value={form.countryCode} onChange={event => setForm({ ...form, countryCode: event.target.value })} required data-testid="select-whatsapp-country">
                  <option value="">Choose a country</option>
                  {QTONE_COUNTRIES.filter(country => country.code !== 'RW').map(country => <option value={country.code} key={country.code}>{country.name} ({country.code})</option>)}
                </select>
              </div>
              <div className="mx-wa__field"><label htmlFor="mx-wa-phone">Phone number</label>
                <input id="mx-wa-phone" type="tel" inputMode="tel" autoComplete="tel" minLength={9} maxLength={24} value={form.phoneNumber} onChange={event => setForm({ ...form, phoneNumber: event.target.value })} placeholder="+254 712 345 678" required data-testid="input-whatsapp-phone" />
                <small>Include the country calling code. Digits, spaces and + are accepted.</small>
              </div>
            </div>
            <div className="mx-wa__field"><label htmlFor="mx-wa-business">Business display name</label>
              <input id="mx-wa-business" value={form.businessDisplayName} onChange={event => setForm({ ...form, businessDisplayName: event.target.value })} minLength={2} maxLength={100} placeholder="The name customers will recognize" required data-testid="input-whatsapp-business-name" />
            </div>
            <div className="mx-wa__field"><label htmlFor="mx-wa-description">What does your business do?</label>
              <textarea id="mx-wa-description" value={form.businessDescription} onChange={event => setForm({ ...form, businessDescription: event.target.value })} minLength={10} maxLength={600} placeholder="A short description of your services, audience and how customers contact you." required data-testid="input-whatsapp-business-description" />
              <small>{form.businessDescription.length}/600</small>
            </div>
            <div className="mx-wa__field"><label htmlFor="mx-wa-extra">Additional information <span>(optional)</span></label>
              <textarea id="mx-wa-extra" value={form.additionalInfo} onChange={event => setForm({ ...form, additionalInfo: event.target.value })} maxLength={1200} placeholder="Anything else that may help the review." data-testid="input-whatsapp-additional-info" />
              <small>Do not include passwords, payment details, or WhatsApp verification codes.</small>
            </div>
            {clientError && <div className="mx-wa__inline-error" role="alert">{clientError}</div>}
            {createRequest.isError && <div className="mx-wa__inline-error" role="alert">{(createRequest.error as { data?: { error?: string } } | undefined)?.data?.error ?? 'Your request could not be submitted. Please check your details and try again.'}</div>}
            {success && <div className="mx-wa__success" role="status"><Check size={15} /> {success}</div>}
            {hasOpenRequest && <div className="mx-wa__success" role="status">You already have an open request. Track its status below before submitting another number.</div>}
            <button className="mx-wa__button" type="submit" disabled={createRequest.isPending || requests.isLoading || hasOpenRequest} data-testid="button-submit-whatsapp-request">
              {createRequest.isPending ? 'Submitting request…' : hasOpenRequest ? 'Request already submitted' : 'Submit for review'} <Send size={15} />
            </button>
          </form>
        </section>
        <section className="mx-wa__panel" aria-labelledby="mx-wa-track-title">
          <div className="mx-wa__panel-heading"><div><h2 id="mx-wa-track-title">Your requests</h2><p>Status updates are visible here as the review progresses.</p></div><ArrowUpRight size={18} color="#2e7355" /></div>
          {requests.isLoading && <div className="mx-wa__request-list" aria-label="Loading requests"><div className="mx-wa__skeleton" /><div className="mx-wa__skeleton" /></div>}
          {requests.isError && <div className="mx-wa__error" role="alert"><AlertCircle size={18} /><strong>Requests could not be loaded.</strong><span>Your submission form remains available.</span><button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={() => requests.refetch()} data-testid="button-retry-whatsapp-requests">Try again</button></div>}
          {requests.isSuccess && requests.data.length === 0 && <div className="mx-wa__empty"><Clock3 size={20} /><strong>No requests yet</strong><span>When you submit a number for review, its status will appear here.</span></div>}
          {requests.isSuccess && requests.data.length > 0 && <div className="mx-wa__request-list">{requests.data.map(request => <RequestCard key={request.id} request={request} />)}</div>}
        </section>
      </div>
    </main>
  );
}
