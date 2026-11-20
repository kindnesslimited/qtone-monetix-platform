import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Ban, Check, KeyRound, Link2, PauseCircle, Phone, PlayCircle, RefreshCw, ServerCog, ShieldAlert } from 'lucide-react';
import {
  getGetMonetixWhatsAppProviderQueryKey,
  getListAdminMonetixWhatsAppNumberRequestsQueryKey,
  getListAdminMonetixWhatsAppNumbersQueryKey,
  getListMonetixWhatsAppNumberRequestsQueryKey,
  getListMyMonetixWhatsAppNumbersQueryKey,
  useAssignMonetixWhatsAppNumber,
  useChangeMonetixWhatsAppNumberStatus,
  useGetMonetixWhatsAppProvider,
  useListAdminMonetixWhatsAppNumbers,
  useListMyMonetixWhatsAppNumbers,
  useRefreshMonetixWhatsAppProvider,
} from '@workspace/api-client-react';
import type {
  MonetixAdminWhatsAppNumberRequest,
  MonetixWhatsAppAdminAssignedNumber,
  MonetixWhatsAppAssignedNumberStatus,
  MonetixWhatsAppProviderState,
} from '@workspace/api-client-react';

export function apiError(error: unknown, fallback: string) {
  const message = (error as { data?: { error?: unknown } } | null)?.data?.error;
  return typeof message === 'string' && message.trim() ? message : fallback;
}

export function dateTime(value: string | null | undefined) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

const numberStatusText: Record<MonetixWhatsAppAssignedNumberStatus, string> = { active: 'Assigned', suspended: 'Paused', disconnected: 'Disconnected' };

function useInvalidateAll() {
  const queryClient = useQueryClient();
  return () => Promise.all([
    getGetMonetixWhatsAppProviderQueryKey(),
    getListAdminMonetixWhatsAppNumbersQueryKey(),
    getListMyMonetixWhatsAppNumbersQueryKey(),
    getListAdminMonetixWhatsAppNumberRequestsQueryKey(),
    getListMonetixWhatsAppNumberRequestsQueryKey(),
  ].map(queryKey => queryClient.invalidateQueries({ queryKey })));
}

function Flag({ ok, label, okText, badText }: { ok: boolean; label: string; okText: string; badText: string }) {
  return <div className="mx-wa__flag" data-ok={ok} data-testid={`flag-provider-${label.toLowerCase().replace(/\s+/g, '-')}`}>
    <span>{label}</span><strong>{ok ? okText : badText}</strong>
  </div>;
}

function providerHeadline(p: MonetixWhatsAppProviderState) {
  if (p.errorCode === 190) return { tone: 'blocked', title: 'Blocked: Meta credential expired or invalid', text: 'The platform administrator must update the WhatsApp Business connection. A saved connection alone does not confirm live API access.' };
  if (!p.authorizationReady) return { tone: 'blocked', title: 'Meta access could not be fully confirmed', text: 'One or more provider checks failed. Review the reason below before using WhatsApp features.' };
  if (!p.available) return { tone: 'blocked', title: 'Provider unavailable', text: 'Meta could not be reached or rejected the check. Nothing can be assigned until a refresh succeeds.' };
  if (!p.inventoryComplete) return { tone: 'warn', title: 'Provider reachable, inventory incomplete', text: 'Some registered numbers could not be read. Only numbers listed below as assignable can be used.' };
  return { tone: 'ok', title: 'Provider connected', text: 'Live Meta checks succeeded for the central business account.' };
}

export function ProviderHealthPanel({ enabled }: { enabled: boolean }) {
  const provider = useGetMonetixWhatsAppProvider({ query: { queryKey: getGetMonetixWhatsAppProviderQueryKey(), enabled, staleTime: 30_000 } });
  const refresh = useRefreshMonetixWhatsAppProvider();
  const invalidate = useInvalidateAll();
  const [done, setDone] = useState('');
  const p = provider.data;
  const head = p ? providerHeadline(p) : null;

  function runRefresh() {
    setDone('');
    refresh.mutate(undefined, { onSuccess: async state => { await invalidate(); setDone(state.available ? 'Live check complete. The number inventory was synchronized.' : 'Live check finished, but Meta access could not be confirmed. See the reason above.'); } });
  }

  return <section className="mx-wa__panel" aria-labelledby="mx-wa-provider-title" data-testid="panel-whatsapp-provider">
    <div className="mx-wa__panel-heading">
      <div><h2 id="mx-wa-provider-title">Provider health</h2><p>Dedicated Monetix Meta business account. Credentials stay on the server and are never shown here.</p></div>
      <button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={runRefresh} disabled={refresh.isPending || !enabled} data-testid="button-refresh-whatsapp-provider">
        <RefreshCw size={14} className={refresh.isPending ? 'mx-wa__spin' : ''} /> {refresh.isPending ? 'Checking Meta…' : 'Run live check'}
      </button>
    </div>
    {provider.isLoading && <div className="mx-wa__skeleton" aria-label="Loading provider state" />}
    {provider.isError && <div className="mx-wa__error" role="alert"><AlertCircle size={18} /><strong>Provider state could not be loaded.</strong><button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={() => provider.refetch()} data-testid="button-retry-whatsapp-provider">Try again</button></div>}
    {p && head && <>
      <div className="mx-wa__health" data-tone={head.tone} role={head.tone === 'blocked' ? 'alert' : 'status'} data-testid="status-whatsapp-provider">
        {head.tone === 'blocked' ? <ShieldAlert size={19} /> : head.tone === 'warn' ? <AlertCircle size={19} /> : <ServerCog size={19} />}
        <div><strong>{head.title}</strong><span>{head.text}</span>
          {p.reason && <span className="mx-wa__mono">Reason: {p.reason}{p.errorCode !== null ? ` (code ${p.errorCode})` : ''}</span>}
        </div>
      </div>
      <div className="mx-wa__flags">
        <Flag ok={p.authorizationReady} label="Access checks" okText="Passed" badText="Not confirmed" />
        <Flag ok={p.available} label="Meta API" okText="Reachable" badText="Unavailable" />
        <Flag ok={p.otpAvailable} label="OTP sending checks" okText="Passed" badText="Blocked" />
        <Flag ok={p.authorizationReady && p.senderConnected} label="OTP sender" okText="Connected" badText="Not connected" />
        <Flag ok={p.inventoryComplete} label="Inventory" okText="Complete" badText="Incomplete" />
      </div>
      <div className="mx-wa__checked" data-testid="text-provider-checked-at"><KeyRound size={13} /> Last checked {dateTime(p.checkedAt)}</div>
      <p className="mx-wa__fine">These checks do not enable phone sign-in, send a code, or confirm delivery to a customer's phone.</p>
      <h3 className="mx-wa__subhead">Registered numbers on the central account <span className="mx-wa__count">{p.phoneNumbers.length}</span></h3>
      <p className="mx-wa__fine">Registration with Meta happens outside Monetix. Assignment requires a connected, ownership-verified number and Meta's approved display name. The OTP sender is never assignable.</p>
      {p.phoneNumbers.length === 0
        ? <div className="mx-wa__empty"><Phone size={18} /><strong>No registered numbers found</strong><span>{p.authorizationReady ? 'Register a number in Meta Business Manager, then run a live check.' : 'Inventory cannot be read while authorization is blocked.'}</span></div>
        : <div className="mx-wa__table-wrap"><table className="mx-wa__table">
          <thead><tr><th>Number</th><th>Verified name</th><th>Meta status</th><th>Quality</th><th>Assignable</th></tr></thead>
          <tbody>{p.phoneNumbers.map(n => <tr key={n.id} data-testid={`row-provider-phone-${n.id}`}>
            <td><strong>{n.displayPhoneNumber}</strong><small className="mx-wa__mono">ID {n.id}</small></td>
            <td>{n.verifiedName ?? 'Not set'}</td>
            <td>{n.providerStatus} / {n.verificationStatus}</td>
            <td>{n.qualityRating ?? 'Unknown'}</td>
            <td>{n.assignable ? <span className="mx-wa__pill" data-ok="true">Yes</span> : <span className="mx-wa__pill" data-ok="false" title={n.unavailableReason ?? undefined}>No{n.unavailableReason ? `: ${n.unavailableReason}` : ''}</span>}</td>
          </tr>)}</tbody>
        </table></div>}
    </>}
    {refresh.isError && <div className="mx-wa__inline-error" role="alert">{apiError(refresh.error, 'The live provider check failed. The last known state is shown.')}</div>}
    {done && <div className="mx-wa__success" role="status"><Check size={14} /> {done}</div>}
  </section>;
}

const assignableRequestStatuses = ['approved', 'registration_in_progress', 'awaiting_verification', 'pending_meta_approval'];

export function AssignNumberForm({ request }: { request: MonetixAdminWhatsAppNumberRequest }) {
  const provider = useGetMonetixWhatsAppProvider({ query: { queryKey: getGetMonetixWhatsAppProviderQueryKey(), staleTime: 30_000 } });
  const assign = useAssignMonetixWhatsAppNumber();
  const invalidate = useInvalidateAll();
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [note, setNote] = useState('');
  const [localError, setLocalError] = useState('');
  const [done, setDone] = useState(false);
  if (!assignableRequestStatuses.includes(request.status)) return null;
  const p = provider.data;
  const options = (p?.phoneNumbers ?? []).filter(n => n.assignable && n.displayPhoneNumber.replace(/\D/g, '') === request.phoneNumber.replace(/\D/g, ''));
  const blocked = !!p && (!p.authorizationReady || !p.available || !p.inventoryComplete);

  function submit() {
    setLocalError(''); setDone(false);
    if (!phoneNumberId) { setLocalError('Choose a registered number to assign.'); return; }
    if (note.trim().length < 4) { setLocalError('Add a private assignment note of at least 4 characters.'); return; }
    assign.mutate({ requestId: request.id, data: { phoneNumberId, adminNote: note.trim() } }, {
      onSuccess: async () => { setDone(true); setNote(''); setPhoneNumberId(''); await invalidate(); },
    });
  }

  return <div className="mx-wa__assign" data-testid={`form-assign-whatsapp-${request.id}`}>
    <div className="mx-wa__history-title"><Link2 size={11} /> Assign a registered number</div>
    <p className="mx-wa__fine">Selects an existing number on the central account. Meta re-checks it live; it must match this request, be connected and verified, and have an approved display name.</p>
    {provider.isLoading && <div className="mx-wa__skeleton" style={{ height: 42 }} />}
    {blocked && <div className="mx-wa__inline-error" role="alert">Assignment is blocked until provider health is restored.</div>}
    {p && !blocked && options.length === 0 && <div className="mx-wa__fine">No assignable numbers right now. Run a live check after registering one in Meta.</div>}
    {p && !blocked && options.length > 0 && <>
      <div className="mx-wa__field"><label htmlFor={`mx-assign-${request.id}`}>Registered number</label>
        <select id={`mx-assign-${request.id}`} value={phoneNumberId} onChange={e => setPhoneNumberId(e.target.value)} data-testid={`select-assign-number-${request.id}`}>
          <option value="">Choose a number</option>
          {options.map(n => <option key={n.id} value={n.id}>{n.displayPhoneNumber}{n.verifiedName ? ` · ${n.verifiedName}` : ''}</option>)}
        </select>
        <small>Requested: {request.phoneNumber}</small>
      </div>
      <div className="mx-wa__field"><label htmlFor={`mx-assign-note-${request.id}`}>Private assignment note <span>(admins only)</span></label>
        <textarea id={`mx-assign-note-${request.id}`} value={note} maxLength={1200} onChange={e => setNote(e.target.value)} placeholder="How this number was confirmed." data-testid={`input-assign-note-${request.id}`} />
      </div>
      {localError && <div className="mx-wa__inline-error" role="alert">{localError}</div>}
      {assign.isError && <div className="mx-wa__inline-error" role="alert">{apiError(assign.error, 'The number could not be assigned. Nothing was changed.')}</div>}
      <button type="button" className="mx-wa__button" onClick={submit} disabled={assign.isPending} data-testid={`button-assign-number-${request.id}`}>
        {assign.isPending ? 'Verifying with Meta…' : 'Verify and assign'} <Link2 size={14} />
      </button>
    </>}
    {done && <div className="mx-wa__success" role="status"><Check size={14} /> Number verified and assigned.</div>}
  </div>;
}

function AdminNumberRow({ number }: { number: MonetixWhatsAppAdminAssignedNumber }) {
  const change = useChangeMonetixWhatsAppNumberStatus();
  const invalidate = useInvalidateAll();
  const [target, setTarget] = useState<MonetixWhatsAppAssignedNumberStatus | null>(null);
  const [note, setNote] = useState('');
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [localError, setLocalError] = useState('');
  const [saved, setSaved] = useState('');
  const closed = number.status === 'disconnected';

  function open(next: MonetixWhatsAppAssignedNumberStatus) { setTarget(next); setNote(''); setConfirmDisconnect(false); setLocalError(''); setSaved(''); change.reset(); }
  function submit() {
    if (!target) return;
    if (note.trim().length < 4) { setLocalError('Add a private note of at least 4 characters.'); return; }
    if (target === 'disconnected' && !confirmDisconnect) { setLocalError('Confirm that this disconnection is permanent.'); return; }
    setLocalError('');
    change.mutate({ numberId: number.id, data: { status: target, adminNote: note.trim() } }, {
      onSuccess: async () => { setSaved(`Access ${target === 'active' ? 'resumed after live verification' : target === 'suspended' ? 'paused' : 'disconnected'}.`); setTarget(null); await invalidate(); },
    });
  }

  return <article className="mx-wa__admin-card" data-testid={`card-assigned-number-${number.id}`}>
    <div className="mx-wa__request-top">
      <div>
        <h3 className="mx-wa__num">{number.displayPhoneNumber}</h3>
        <div className="mx-wa__admin-owner">{number.businessDisplayName} · {number.creatorName} · @{number.creatorHandle}</div>
      </div>
      <span className="mx-wa__status" data-status={number.status} data-testid={`status-assigned-number-${number.id}`}>{numberStatusText[number.status]}</span>
    </div>
    <div className="mx-wa__request-meta">
      <span>Meta: {number.providerStatus}</span><span>Quality: {number.qualityRating ?? 'Unknown'}</span>
      <span>Verified {dateTime(number.lastVerifiedAt)}</span><span>Assigned {dateTime(number.createdAt)}</span>
      <span className="mx-wa__mono">Phone ID {number.phoneNumberId}</span>
    </div>
    {closed
      ? <p className="mx-wa__fine">This assignment cannot be reopened. Contact administration about any future assignment to a different registered number.</p>
      : <div className="mx-wa__admin-tools" style={{ marginTop: 12 }}>
        {number.status === 'suspended' && <button type="button" className="mx-wa__button mx-wa__button--quiet" aria-pressed={target === 'active'} onClick={() => open('active')} data-testid={`button-resume-number-${number.id}`}><PlayCircle size={14} /> Resume</button>}
        {number.status === 'active' && <button type="button" className="mx-wa__button mx-wa__button--quiet" aria-pressed={target === 'suspended'} onClick={() => open('suspended')} data-testid={`button-pause-number-${number.id}`}><PauseCircle size={14} /> Pause</button>}
        <button type="button" className="mx-wa__button mx-wa__button--danger" aria-pressed={target === 'disconnected'} onClick={() => open('disconnected')} data-testid={`button-disconnect-number-${number.id}`}><Ban size={14} /> Disconnect</button>
      </div>}
    {target && <div className="mx-wa__admin-form" style={{ marginTop: 12 }}>
      <p className="mx-wa__fine">{target === 'active' ? 'Resuming re-verifies the live Meta state first. It fails if the number is no longer CONNECTED and VERIFIED.'
        : target === 'suspended' ? 'Pausing removes Monetix access only. The Meta registration is not changed.'
        : 'Disconnecting permanently ends this Monetix assignment. The Meta registration is not changed.'}</p>
      <div className="mx-wa__field"><label htmlFor={`mx-num-note-${number.id}`}>Private note <span>(admins only)</span></label>
        <textarea id={`mx-num-note-${number.id}`} value={note} maxLength={1200} onChange={e => setNote(e.target.value)} data-testid={`input-number-note-${number.id}`} />
      </div>
      {target === 'disconnected' && <label className="mx-wa__check"><input type="checkbox" checked={confirmDisconnect} onChange={e => setConfirmDisconnect(e.target.checked)} data-testid={`checkbox-confirm-disconnect-${number.id}`} /> I understand this cannot be reopened.</label>}
      {localError && <div className="mx-wa__inline-error" role="alert">{localError}</div>}
      {change.isError && <div className="mx-wa__inline-error" role="alert">{apiError(change.error, 'The access status could not be changed.')}</div>}
      <div className="mx-wa__admin-tools">
        <button type="button" className={`mx-wa__button ${target === 'disconnected' ? 'mx-wa__button--danger-solid' : ''}`} onClick={submit} disabled={change.isPending} data-testid={`button-save-number-status-${number.id}`}>
          {change.isPending ? 'Saving…' : target === 'active' ? 'Verify and resume' : target === 'suspended' ? 'Pause access' : 'Disconnect permanently'}
        </button>
        <button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={() => setTarget(null)} disabled={change.isPending} data-testid={`button-cancel-number-status-${number.id}`}>Cancel</button>
      </div>
    </div>}
    {saved && <div className="mx-wa__success" role="status" style={{ marginTop: 10 }}><Check size={14} /> {saved}</div>}
  </article>;
}

export function AdminAssignedNumbersPanel({ enabled }: { enabled: boolean }) {
  const numbers = useListAdminMonetixWhatsAppNumbers({ query: { queryKey: getListAdminMonetixWhatsAppNumbersQueryKey(), enabled } });
  return <section className="mx-wa__panel" aria-labelledby="mx-wa-assigned-title" data-testid="panel-admin-assigned-numbers">
    <div className="mx-wa__panel-heading"><div><h2 id="mx-wa-assigned-title">Assigned numbers</h2><p>Monetix access per creator. These controls never alter Meta registration.</p></div>
      <span className="mx-wa__count">{numbers.data?.length ?? 0}</span></div>
    {numbers.isLoading && <div className="mx-wa__request-list"><div className="mx-wa__skeleton" /><div className="mx-wa__skeleton" /></div>}
    {numbers.isError && <div className="mx-wa__error" role="alert"><AlertCircle size={18} /><strong>Assigned numbers could not be loaded.</strong><button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={() => numbers.refetch()} data-testid="button-retry-admin-numbers">Try again</button></div>}
    {numbers.isSuccess && numbers.data.length === 0 && <div className="mx-wa__empty"><Phone size={20} /><strong>No numbers assigned yet</strong><span>Approved requests can be assigned a verified registered number.</span></div>}
    {numbers.isSuccess && numbers.data.length > 0 && <div className="mx-wa__admin-list">{numbers.data.map(n => <AdminNumberRow key={n.id} number={n} />)}</div>}
  </section>;
}

export function CreatorAssignedNumbersPanel({ enabled }: { enabled: boolean }) {
  const numbers = useListMyMonetixWhatsAppNumbers({ query: { queryKey: getListMyMonetixWhatsAppNumbersQueryKey(), enabled } });
  return <section className="mx-wa__panel" aria-labelledby="mx-wa-mine-title" style={{ marginTop: 20 }} data-testid="panel-creator-assigned-numbers">
    <div className="mx-wa__panel-heading"><div><h2 id="mx-wa-mine-title">Your business numbers</h2><p>Numbers verified and assigned to you by Monetix.</p></div><Phone size={18} color="#2e7355" /></div>
    {numbers.isLoading && <div className="mx-wa__skeleton" aria-label="Loading numbers" />}
    {numbers.isError && <div className="mx-wa__error" role="alert"><AlertCircle size={18} /><strong>Your numbers could not be loaded.</strong><button type="button" className="mx-wa__button mx-wa__button--quiet" onClick={() => numbers.refetch()} data-testid="button-retry-my-numbers">Try again</button></div>}
    {numbers.isSuccess && numbers.data.length === 0 && <div className="mx-wa__empty"><Phone size={20} /><strong>No number assigned yet</strong><span>Once your request is approved and a verified number is assigned, it appears here.</span></div>}
    {numbers.isSuccess && numbers.data.length > 0 && <div className="mx-wa__request-list">{numbers.data.map(n => <article key={n.id} className="mx-wa__request" data-testid={`card-my-number-${n.id}`}>
      <div className="mx-wa__request-top">
        <div><h3 className="mx-wa__num">{n.displayPhoneNumber}</h3><div className="mx-wa__request-meta"><span>{n.businessDisplayName}</span><span>Quality: {n.qualityRating ?? 'Unknown'}</span><span>Last verified {dateTime(n.lastVerifiedAt)}</span></div></div>
        <span className="mx-wa__status" data-status={n.status} data-testid={`status-my-number-${n.id}`}>{numberStatusText[n.status]}</span>
      </div>
      {n.status === 'suspended' && <p>Access is paused by Monetix. Contact support if you think this is a mistake.</p>}
      {n.status === 'disconnected' && <p>This assignment has ended. Submit a new request if you need a number again.</p>}
    </article>)}</div>}
  </section>;
}
