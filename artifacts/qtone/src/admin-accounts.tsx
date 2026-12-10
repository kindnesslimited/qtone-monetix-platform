import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Search, ShieldAlert, Trash2, UserRound, Users, X } from 'lucide-react';
import './admin-accounts.css';
import { AdminMemberServices } from './admin-member-services';
import { AdminGifts } from './admin-gifts';
import { getQtoneAdminAccounts, useListQtoneAdminAudit, getListQtoneAdminAuditQueryKey, type QtoneAdminAccount } from '@workspace/api-client-react';

const LOGIN_PARAMS = { entityType: 'account_security' };
const safeText = (v: unknown) => (typeof v === 'string' || typeof v === 'number') ? String(v).slice(0, 80) : null;

function LoginActivity() {
  const [open, setOpen] = useState(false);
  const q = useListQtoneAdminAudit(LOGIN_PARAMS, { query: { queryKey: getListQtoneAdminAuditQueryKey(LOGIN_PARAMS), refetchInterval: 30000 } });
  const rows = q.data ?? [];
  return <details className="aa-login" open={open} onToggle={e => setOpen((e.target as HTMLDetailsElement).open)} data-testid="section-login-activity">
    <summary data-testid="button-toggle-login-activity"><span className="eyebrow">SECURITY</span> Login activity <span className="muted-label">{q.isLoading ? 'Loading' : `${rows.length} events`}</span></summary>
    {q.isLoading ? <div className="aa-list">{[0, 1, 2].map(i => <div className="aa-skel" key={i}/>)}</div>
      : q.isError ? <div className="aa-empty" role="alert"><p>Login activity could not be loaded.</p><button className="button button-outline small-button" onClick={() => q.refetch()} data-testid="button-login-activity-retry">Retry</button></div>
      : rows.length === 0 ? <div className="aa-empty"><p>No sign-ins or registrations recorded yet.</p></div>
      : <ul className="aa-login-list">{rows.map(r => {
        const a = r.afterState && typeof r.afterState === 'object' ? r.afterState : null;
        const meta = [safeText(a?.market), safeText(a?.method), safeText(a?.ip)].filter(Boolean).join(' · ');
        return <li key={r.id} data-testid={`row-login-${r.id}`}>
          <strong>{r.action === 'account_registered' ? 'Registered' : r.action === 'account_login' ? 'Signed in' : r.action.replace(/_/g, ' ')}</strong>
          <span>{new Date(r.createdAt).toLocaleString()}</span>
          <span className="aa-login-meta">{r.actorId}{meta ? ` · ${meta}` : ''}</span>
        </li>;
      })}</ul>}
  </details>;
}

export type AdminAccount = QtoneAdminAccount;
type HttpError = Error & { status?: number; data?: { error?: string } };
const LIMIT = 25;

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, { method, credentials: 'include', headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data: unknown = null; try { data = text ? JSON.parse(text) : null; } catch { /* non-json */ }
  if (!res.ok) { const e = new Error(`HTTP ${res.status}`) as HttpError; e.status = res.status; e.data = data as HttpError['data']; throw e; }
  return data as T;
}

export function AdminAccounts({ selfId, initialQuery = '', initialType = 'members', monetix = false }: { selfId: string | null; initialQuery?: string; initialType?: 'members' | 'creators'; monetix?: boolean }) {
  const qc = useQueryClient();
  const [input, setInput] = useState(initialQuery);
  const [q, setQ] = useState(initialQuery);
  const [accountType, setAccountType] = useState<'members' | 'creators'>(initialType);
  const [offset, setOffset] = useState(0);
  const [target, setTarget] = useState<AdminAccount | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => { const t = window.setTimeout(() => { setQ(input.trim()); setOffset(0); }, 300); return () => window.clearTimeout(t); }, [input]);
  const list = useQuery({
    queryKey: ['/api/qtone/admin/accounts', { accountType, q, offset, limit: LIMIT }],
    queryFn: () => getQtoneAdminAccounts({ accountType, ...(q ? { q } : {}), offset, limit: LIMIT }),
  });
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  return <section className={`admin-section aa${monetix ? ' aa-monetix' : ''}`} aria-label="Account management" data-testid="section-admin-accounts">
    <AdminMemberServices monetix={monetix}/>
    <LoginActivity/>
    {monetix && <AdminGifts/>}
    <div className="admin-section-heading"><div><div className="eyebrow">ACCOUNT MANAGEMENT</div><h2>{accountType === 'members' ? 'Members' : 'Creator accounts'}</h2><p>Creator Mode accounts appear in the separate creator list and keep the same sign-in. Deletion blocks sign-in and public access; financial history is retained.</p></div><span className="muted-label" data-testid="text-accounts-total">{total} {accountType === 'members' ? 'members' : 'creator accounts'}</span></div>
    <div className="aa-account-tabs" role="tablist" aria-label="Choose account type">
      <button type="button" role="tab" aria-selected={accountType === 'members'} className={accountType === 'members' ? 'active' : ''} onClick={() => { setAccountType('members'); setOffset(0); }} data-testid="tab-admin-members"><UserRound size={15}/>Members</button>
      <button type="button" role="tab" aria-selected={accountType === 'creators'} className={accountType === 'creators' ? 'active' : ''} onClick={() => { setAccountType('creators'); setOffset(0); }} data-testid="tab-admin-creators"><Users size={15}/>Creators</button>
    </div>
    {notice && <p className="aa-notice" role="status" data-testid="status-accounts-notice">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={14}/></button></p>}
    <label className="aa-search"><Search size={16}/><input type="search" value={input} onChange={e => setInput(e.target.value)} placeholder="Search username, name, phone or email hint" aria-label="Search accounts" data-testid="input-admin-account-search"/></label>
    {list.isLoading ? <div className="aa-list">{[0, 1, 2, 3].map(i => <div className="aa-skel" key={i}/>)}</div>
      : list.isError ? <div className="aa-empty" role="alert"><p>{(list.error as HttpError)?.status === 403 ? 'Administrator access is required.' : 'Accounts could not be loaded.'}</p><button className="button button-outline small-button" onClick={() => list.refetch()} data-testid="button-accounts-retry">Retry</button></div>
      : !items.length ? <div className="aa-empty"><p>{q ? `No accounts match “${q}”.` : 'No accounts yet.'}</p></div>
      : <ul className="aa-list">{items.map(a => {
        const self = !!selfId && a.id === selfId;
        return <li className={`aa-row${a.status === 'deleted' ? ' is-deleted' : ''}`} key={a.id} data-testid={`row-account-${a.id}`}>
          <div className="aa-avatar" aria-hidden="true">{(a.displayName || a.username || '?').slice(0, 1).toUpperCase()}</div>
          <div className="aa-main">
            <strong>{a.displayName || (a.username ? `@${a.username}` : 'Unnamed member')}</strong>
            <span>{a.username ? `@${a.username} · ` : ''}{a.role}{a.countryCode ? ` · ${a.countryCode}` : ''} · joined {new Date(a.createdAt).toLocaleDateString()}</span>
            <span className="aa-tags">
              <em className={a.phoneVerified ? 'ok' : 'warn'}>{a.phoneVerified ? `Phone ${a.phoneHint ?? 'verified'}` : 'Phone not verified'}</em>
              {a.emailHint && <em>{a.emailHint}</em>}
              <em className={a.accessExpiresAt && Date.parse(String(a.accessExpiresAt)) > Date.now() ? 'ok' : 'warn'}>
                {a.accessExpiresAt && Date.parse(String(a.accessExpiresAt)) > Date.now()
                  ? `Access until ${new Date(a.accessExpiresAt).toLocaleDateString()}`
                  : 'No active 30-day access'}
              </em>
              {a.status === 'deleted' && <em className="bad">Deleted {a.deletedAt ? new Date(a.deletedAt).toLocaleDateString() : ''}</em>}
            </span>
          </div>
          {a.status === 'active' && <button className="button button-outline small-button aa-del" disabled={self} title={self ? 'You cannot delete your own account' : undefined} onClick={() => setTarget(a)} data-testid={`button-delete-account-${a.id}`}><Trash2 size={13}/> Delete</button>}
        </li>;
      })}</ul>}
    {total > LIMIT && <div className="aa-pager">
      <button className="button button-outline small-button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))} data-testid="button-accounts-prev">Previous</button>
      <span>{offset + 1}–{Math.min(total, offset + LIMIT)} of {total}</span>
      <button className="button button-outline small-button" disabled={offset + LIMIT >= total} onClick={() => setOffset(offset + LIMIT)} data-testid="button-accounts-next">Next</button>
    </div>}
    {target && <DeleteDialog account={target} onClose={() => setTarget(null)} onDone={msg => {
      setTarget(null); setNotice(msg);
      void qc.invalidateQueries({ queryKey: ['/api/qtone/admin/accounts'] });
      void qc.invalidateQueries({ queryKey: ['/api/qtone/admin/creators'] });
      void qc.invalidateQueries({ queryKey: ['/api/qtone/admin/dashboard'] });
      void qc.invalidateQueries({ queryKey: ['/api/qtone/creators'] });
    }}/>}
  </section>;
}

function DeleteDialog({ account, onClose, onDone }: { account: AdminAccount; onClose: () => void; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ok = reason.trim().length >= 4 && typed === 'DELETE';
  const name = account.username ? `@${account.username}` : account.displayName ?? 'this account';
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [busy, onClose]);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!ok || busy) return;
    setBusy(true); setError('');
    try {
      await call(`/api/qtone/admin/accounts/${encodeURIComponent(account.id)}`, 'DELETE', { reason: reason.trim(), confirmation: 'DELETE' });
      onDone(`${name} was deleted. Financial records were retained.`);
    } catch (err) {
      const x = err as HttpError;
      setError(x.status === 403 ? (x.data?.error ?? 'This account is protected (your own account or an administrator) and cannot be deleted.') : x.data?.error ?? 'Deletion failed. Nothing was changed.');
    } finally { setBusy(false); }
  };
  return <div className="aa-backdrop" role="presentation" onClick={() => !busy && onClose()}>
    <form className="aa-dialog" role="alertdialog" aria-modal="true" aria-labelledby="aa-title" onClick={e => e.stopPropagation()} onSubmit={submit} data-testid="dialog-delete-account">
      <div className="aa-dialog-head"><ShieldAlert size={22}/><div><div className="eyebrow">PERMANENT ACTION</div><h3 id="aa-title">Delete {name}?</h3></div></div>
      <ul className="aa-effects">
        <li><AlertTriangle size={14}/> Profile and content removed from public access.</li>
        <li><AlertTriangle size={14}/> Sign-in is blocked for this phone/email.</li>
        <li><AlertTriangle size={14}/> Payments, earnings and unpaid balances are retained for accounting.</li>
      </ul>
      <label className="aa-field"><span>Reason (required, recorded in audit)</span><textarea rows={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} autoFocus data-testid="input-delete-reason"/></label>
      <label className="aa-field"><span>Type <b>DELETE</b> to confirm</span><input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" spellCheck={false} data-testid="input-delete-confirm"/></label>
      {error && <p className="aa-error" role="alert" data-testid="status-delete-error">{error}</p>}
      <div className="aa-actions">
        <button type="button" className="button button-outline" onClick={onClose} disabled={busy} data-testid="button-delete-cancel">Cancel</button>
        <button className="button aa-danger" disabled={!ok || busy} data-testid="button-delete-confirm">{busy ? 'Deleting…' : 'Delete account'}</button>
      </div>
    </form>
  </div>;
}
