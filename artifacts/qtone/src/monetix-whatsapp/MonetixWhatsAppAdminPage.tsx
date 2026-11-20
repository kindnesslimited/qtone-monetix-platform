import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { AlertCircle, Check, ClipboardList, RefreshCw, ShieldCheck } from 'lucide-react';
import { QTONE_COUNTRIES } from '../lib/country-options';
import {
  getListAdminMonetixWhatsAppNumberRequestsQueryKey,
  useGetQtoneCurrentUser,
  useListAdminMonetixWhatsAppNumberRequests,
  useUpdateAdminMonetixWhatsAppNumberRequest,
} from '@workspace/api-client-react';
import type { MonetixAdminWhatsAppNumberRequest, MonetixWhatsAppNumberRequestDecision, MonetixWhatsAppReviewStatus } from '@workspace/api-client-react';
import { AdminAssignedNumbersPanel, AssignNumberForm, ProviderHealthPanel } from './MonetixWhatsAppNumbers';
import './MonetixWhatsApp.css';

const reviewStatuses: { value: MonetixWhatsAppReviewStatus; label: string }[] = [
  { value: 'pending_admin_review', label: 'Under review' },
  { value: 'approved', label: 'Approved' },
  { value: 'registration_in_progress', label: 'Registration in progress' },
  { value: 'awaiting_verification', label: 'Awaiting verification' },
  { value: 'pending_meta_approval', label: 'Pending Meta approval' },
  { value: 'rejected', label: 'Not approved' },
];
const nextReviewStatuses: Record<string, MonetixWhatsAppReviewStatus[]> = {
  request_submitted: ['pending_admin_review', 'approved', 'rejected'],
  pending_admin_review: ['pending_admin_review', 'approved', 'rejected'],
  approved: ['approved', 'registration_in_progress', 'rejected'],
  registration_in_progress: ['registration_in_progress', 'awaiting_verification', 'pending_meta_approval', 'rejected'],
  awaiting_verification: ['awaiting_verification', 'registration_in_progress', 'pending_meta_approval', 'rejected'],
  pending_meta_approval: ['pending_meta_approval', 'registration_in_progress', 'rejected'],
};
const statusText: Record<string, string> = {
  request_submitted: 'Request submitted', pending_admin_review: 'Under review', approved: 'Approved',
  registration_in_progress: 'Registration in progress', awaiting_verification: 'Awaiting verification',
  pending_meta_approval: 'Pending Meta approval', active: 'Number assigned', rejected: 'Not approved',
  suspended: 'Suspended', disconnected: 'Disconnected',
};
type Draft = { status: MonetixWhatsAppReviewStatus; adminNote: string; statusMessage: string };

function dateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function AdminRequest({ request }: { request: MonetixAdminWhatsAppNumberRequest }) {
  const queryClient = useQueryClient();
  const update = useUpdateAdminMonetixWhatsAppNumberRequest();
  const [draft, setDraft] = useState<Draft>({
    status: reviewStatuses.some(item => item.value === request.status) ? request.status as MonetixWhatsAppReviewStatus : 'pending_admin_review',
    adminNote: request.adminNote ?? '',
    statusMessage: request.statusMessage ?? '',
  });
  const [saved, setSaved] = useState(false);
  const [localError, setLocalError] = useState('');
  const numberCountry = QTONE_COUNTRIES.find(item => item.code === request.countryCode)?.name ?? request.countryCode;
  const creatorCountry = QTONE_COUNTRIES.find(item => item.code === request.creatorCountryCode)?.name ?? request.creatorCountryCode;
  const statusChoices = nextReviewStatuses[request.status] ?? [];
  const statusIsTerminal = statusChoices.length === 0;

  function save() {
    setSaved(false);
    setLocalError('');
    if (draft.adminNote.trim().length < 4) {
      setLocalError('Add a private internal note of at least 4 characters before saving.');
      return;
    }
    if (draft.status === 'rejected' && draft.statusMessage.trim().length < 4) {
      setLocalError('Add a clear creator-facing message when rejecting a request.');
      return;
    }
    if (draft.adminNote.length > 1200 || draft.statusMessage.length > 600) {
      setLocalError('The internal note or creator update is longer than allowed.');
      return;
    }
    const decision: MonetixWhatsAppNumberRequestDecision = {
      status: draft.status,
      adminNote: draft.adminNote.trim(),
      ...(draft.statusMessage.trim() ? { statusMessage: draft.statusMessage.trim() } : {}),
    };
    update.mutate({ requestId: request.id, data: decision }, {
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: getListAdminMonetixWhatsAppNumberRequestsQueryKey() });
        setSaved(true);
      },
    });
  }

  return (
    <article className="mx-wa__admin-card" data-testid={`card-admin-whatsapp-request-${request.id}`}>
      <div className="mx-wa__admin-grid">
        <div className="mx-wa__admin-info">
          <div className="mx-wa__request-top">
            <div><h3>{request.businessDisplayName}</h3><div className="mx-wa__admin-owner">{request.creatorDisplayName} · @{request.creatorHandle}</div></div>
            <span className="mx-wa__status" data-status={request.status} data-testid={`status-admin-whatsapp-${request.id}`}>{statusText[request.status] ?? request.status.replaceAll('_', ' ')}</span>
          </div>
          <div className="mx-wa__request-meta"><span>Number country: {numberCountry}</span><span>Creator: {creatorCountry}</span><span>{request.phoneNumber}</span><span>Received {dateTime(request.createdAt)}</span></div>
          <p>{request.businessDescription}</p>
          {request.additionalInfo && <p><strong>Creator context:</strong> {request.additionalInfo}</p>}
          <div className="mx-wa__history">
            <div className="mx-wa__history-title">Review history</div>
            {request.events.length === 0 && <span className="mx-wa__request-meta">No history recorded.</span>}
           {request.events.map(event => <div className="mx-wa__event" key={event.id} data-testid={`event-whatsapp-${event.id}`}>
              <div><strong>{event.action === 'request_submitted' ? 'Request received' : `${event.action === 'review_updated' ? 'Review updated' : 'Status changed'}${event.toStatus ? ` · ${statusText[event.toStatus] ?? event.toStatus}` : ''}`}</strong>
                {event.internalNote && <div className="mx-wa__event-note"><strong>Internal note:</strong> {event.internalNote}</div>}
              </div><time>{dateTime(event.createdAt)}</time>
            </div>)}
          </div>
        </div>
        <div className="mx-wa__admin-form">
          <div className="mx-wa__field"><label htmlFor={`mx-status-${request.id}`}>Review status</label>
            {statusIsTerminal
              ? <div className="mx-wa__closed-status" data-testid={`select-admin-whatsapp-status-${request.id}`}>{statusText[request.status] ?? request.status}</div>
              : <select id={`mx-status-${request.id}`} value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as MonetixWhatsAppReviewStatus })} data-testid={`select-admin-whatsapp-status-${request.id}`}>
                {statusChoices.map(value => {
                  const status = reviewStatuses.find(item => item.value === value)!;
                  return <option value={status.value} key={status.value}>{status.label}</option>;
                })}
              </select>}
            <small>{statusIsTerminal ? 'This request is closed and cannot be changed.' : 'Only the next allowed review steps are shown. Number assigned is set only by verified assignment below.'}</small>
          </div>
          <div className="mx-wa__field"><label htmlFor={`mx-internal-${request.id}`}>Private internal note <span>(admins only)</span></label>
            <textarea id={`mx-internal-${request.id}`} value={draft.adminNote} onChange={event => setDraft({ ...draft, adminNote: event.target.value })} maxLength={1200} minLength={4} placeholder="Record the reason for this review decision." data-testid={`input-admin-whatsapp-internal-note-${request.id}`} />
          </div>
          <div className="mx-wa__field"><label htmlFor={`mx-public-${request.id}`}>Creator-facing update <span>(optional)</span></label>
            <textarea id={`mx-public-${request.id}`} value={draft.statusMessage} onChange={event => setDraft({ ...draft, statusMessage: event.target.value })} maxLength={600} placeholder="A short update the creator can see." data-testid={`input-admin-whatsapp-status-message-${request.id}`} />
          </div>
          {localError && <div className="mx-wa__inline-error" role="alert">{localError}</div>}
          {statusIsTerminal && <div className="mx-wa__inline-error" role="status">This request is closed. Its audit history remains available.</div>}
          {update.isError && <div className="mx-wa__inline-error" role="alert">{(update.error as { data?: { error?: string } } | undefined)?.data?.error ?? 'This review update could not be saved. Try again.'}</div>}
          {saved && <div className="mx-wa__success" role="status"><Check size={14} /> Review update saved.</div>}
          <button type="button" className="mx-wa__button" onClick={save} disabled={update.isPending || statusIsTerminal} data-testid={`button-save-admin-whatsapp-${request.id}`}>
            {update.isPending ? 'Saving review…' : 'Save review'} <Check size={15} />
          </button>
          <AssignNumberForm request={request} />
        </div>
      </div>
    </article>
  );
}

export function MonetixWhatsAppAdminPage() {
  const user = useGetQtoneCurrentUser();
  const isAdmin = !!user.data?.signedIn && user.data.role === 'admin';
  const requests = useListAdminMonetixWhatsAppNumberRequests({ query: { queryKey: getListAdminMonetixWhatsAppNumberRequestsQueryKey(), enabled: isAdmin } });
  const [showAll, setShowAll] = useState(false);
  const items = requests.data ?? [];
  const pendingCount = items.filter(item => !['active', 'rejected', 'suspended', 'disconnected'].includes(item.status)).length;
  const visible = showAll ? items : [...items].sort((a, b) => {
    const aDone = ['active', 'rejected', 'suspended', 'disconnected'].includes(a.status);
    const bDone = ['active', 'rejected', 'suspended', 'disconnected'].includes(b.status);
    return Number(aDone) - Number(bDone) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  if (user.isLoading) {
    return <main className="mx-wa mx-wa__admin" data-testid="page-monetix-whatsapp-admin"><div className="mx-wa__skeleton" aria-label="Checking administrator access"/></main>;
  }
  if (user.isError) {
    return <main className="mx-wa mx-wa__admin" data-testid="page-monetix-whatsapp-admin"><div className="mx-wa__error" role="alert"><AlertCircle size={18}/><strong>Administrator access could not be checked.</strong><button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={() => user.refetch()}>Try again</button></div></main>;
  }
  if (!user.data?.signedIn) {
    return <main className="mx-wa mx-wa__admin" data-testid="page-monetix-whatsapp-admin"><section className="mx-wa__panel mx-wa__gate"><div className="mx-wa__eyebrow">ADMIN ACCESS</div><h1>Sign in to continue.</h1><p>Only authorized Monetix administrators can review number requests.</p><Link href="/admin/login" className="mx-wa__button">Administrator sign in</Link></section></main>;
  }
  if (!isAdmin) {
    return <main className="mx-wa mx-wa__admin" data-testid="page-monetix-whatsapp-admin"><section className="mx-wa__panel mx-wa__gate"><div className="mx-wa__eyebrow">MONETIX ADMINISTRATION</div><h1>Administrator access required.</h1><p>Your current account cannot view creator number requests.</p><Link href="/" className="mx-wa__button mx-wa__button--quiet">Return to Monetix</Link></section></main>;
  }
  return (
    <main className="mx-wa mx-wa__admin" data-testid="page-monetix-whatsapp-admin">
      <header className="mx-wa__masthead">
        <div className="mx-wa__brand"><div className="mx-wa__mark"><ClipboardList size={19} /></div><div><strong>MONETIX</strong><span>Administration</span></div></div>
        <div className="mx-wa__admin-summary"><ShieldCheck size={16} /> Creator number requests</div>
      </header>
      <section className="mx-wa__hero">
        <div className="mx-wa__eyebrow">WhatsApp Business numbers</div>
        <h1>Review, assign, and control access.</h1>
        <p>Check provider health, review requests, assign an already registered central number, and pause or disconnect Monetix access.</p>
      </section>
      <div className="mx-wa__notice" role="note"><AlertCircle size={19} /><div><strong>No Meta registration happens here.</strong> Assignment selects a number already registered on the central account and verified live. Messaging is not available yet. Never request a creator’s verification code.</div></div>
      <div className="mx-wa__layout"><ProviderHealthPanel enabled={isAdmin} /><AdminAssignedNumbersPanel enabled={isAdmin} /></div>
      <section className="mx-wa__panel" style={{ marginTop: 22 }}>
        <div className="mx-wa__panel-heading">
          <div><h2>Number requests</h2><p>Internal notes are visible only to Monetix administrators.</p></div>
          <div className="mx-wa__admin-tools">
            <span className="mx-wa__count" aria-label={`${pendingCount} open requests`}>{pendingCount}</span>
            <button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={() => requests.refetch()} disabled={requests.isFetching} data-testid="button-refresh-admin-whatsapp">
              <RefreshCw size={14} /> {requests.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>
        {requests.isLoading && <div className="mx-wa__request-list" aria-label="Loading requests"><div className="mx-wa__skeleton" /><div className="mx-wa__skeleton" /><div className="mx-wa__skeleton" /></div>}
        {requests.isError && <div className="mx-wa__error" role="alert"><AlertCircle size={18} /><strong>Requests could not be loaded.</strong><span>Review actions are unavailable until the list loads.</span><button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={() => requests.refetch()} data-testid="button-retry-admin-whatsapp">Try again</button></div>}
        {requests.isSuccess && items.length === 0 && <div className="mx-wa__empty"><ClipboardList size={20} /><strong>No number requests</strong><span>Creator submissions will appear here for review.</span></div>}
        {requests.isSuccess && items.length > 0 && <>
          <div className="mx-wa__admin-tools" style={{ marginBottom: 13 }}>
            <button type="button" className={`mx-wa__button ${showAll ? 'mx-wa__button--quiet' : ''}`} onClick={() => setShowAll(false)} aria-pressed={!showAll} data-testid="button-filter-open-whatsapp">
              Open requests <span className="mx-wa__count">{pendingCount}</span>
            </button>
            <button type="button" className={`mx-wa__button ${showAll ? '' : 'mx-wa__button--quiet'}`} onClick={() => setShowAll(true)} aria-pressed={showAll} data-testid="button-filter-all-whatsapp">All requests <span className="mx-wa__count">{items.length}</span></button>
          </div>
          <div className="mx-wa__admin-list">
            {visible.filter(item => showAll || !['active', 'rejected', 'suspended', 'disconnected'].includes(item.status)).map(request => <AdminRequest request={request} key={request.id} />)}
            {!showAll && pendingCount === 0 && <div className="mx-wa__empty"><Check size={20} /><strong>All caught up</strong><span>There are no requests currently in review.</span></div>}
          </div>
        </>}
      </section>
    </main>
  );
}
