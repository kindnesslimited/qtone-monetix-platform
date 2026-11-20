import { useState } from 'react';
import { X } from 'lucide-react';
import { Link } from 'wouter';
import { ArrowUpRight, ChevronLeft, ChevronRight, Clock3, FileText, LayoutDashboard, Mail, PenSquare, RefreshCw, ShieldCheck, UserRound } from 'lucide-react';
import { useGetMemberDashboard, getGetMemberDashboardQueryKey, useGetQtoneCurrentUser } from '@workspace/api-client-react';
import type { MemberTransaction } from '@workspace/api-client-react';
import './member-dashboard.css';

const PAGE = 8;

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: currency === 'RWF' ? 0 : 2 }).format(amount); }
  catch { return `${currency} ${amount}`; }
}
const date = (v: string) => new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const stamp = (v: string) => new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

const STATUS: Record<string, string> = {
  payment_failed: 'Payment failed',
  delivery_failed: 'Paid · delivery failed',
  paid_pending_delivery: 'Paid · delivery pending',
  paid_delivery_pending: 'Paid · delivery pending',
  paid_delivering: 'Paid · delivering',
  paid_delivered: 'Paid · delivered',
  paid_review: 'Paid · under review',
  pending: 'Awaiting payment',
  review: 'Under review',
};
function statusLabel(s: string) {
  const v = s.toLowerCase();
  if (STATUS[v]) return STATUS[v];
  if (v.startsWith('paid_')) return `Paid · ${v.slice(5).replace(/_/g, ' ')}`;
  return v.replace(/_/g, ' ');
}
const needsCheck = (s: string) => { const v = s.toLowerCase(); return v.includes('fail') || v.includes('pending') || v.includes('review') || (v.startsWith('paid_') && v !== 'paid_delivered'); };

function statusTone(s: string) {
  const v = s.toLowerCase();
  if (v.startsWith('paid_') && v !== 'paid_delivered') return v.includes('fail') ? 'bad' : 'wait';
  if (v.includes('failed')) return 'bad';
  if (['paid', 'paid_delivered', 'delivered', 'completed', 'active', 'success'].includes(v)) return 'ok';
  if (['failed', 'refunded', 'cancelled', 'expired'].includes(v)) return 'bad';
  return 'wait';
}

function accessState(expiresAt: string | null) {
  if (!expiresAt) return { label: 'No active access', tone: 'bad', days: null as number | null };
  const ms = Date.parse(expiresAt) - Date.now();
  if (ms <= 0) return { label: `Expired ${date(expiresAt)}`, tone: 'bad', days: 0 };
  const days = Math.ceil(ms / 86_400_000);
  return { label: `Active until ${date(expiresAt)}`, tone: days <= 5 ? 'wait' : 'ok', days };
}

function TxRow({ t }: { t: MemberTransaction }) {
  return <li className="md-tx" data-testid={`row-transaction-${t.id}`}>
    <div className="md-tx-main">
      <strong>{t.label}</strong>
      <span>{stamp(t.createdAt)} · {t.method} · <code>{t.reference}</code></span>
      {t.expiresAt && <span>Access to {date(t.expiresAt)}</span>}
    </div>
    <div className="md-tx-side">
      <strong data-testid={`text-amount-${t.id}`}>{money(t.amount, t.currency)}</strong>
      <span className={`md-pill md-${statusTone(t.status)}`} data-testid={`status-transaction-${t.id}`}>{statusLabel(t.status)}</span>
      <span className="md-tx-links">
        {t.detailUrl && <Link href={t.detailUrl} data-testid={`link-detail-${t.id}`}>{needsCheck(t.status) ? 'Check / Retry' : 'Details'}</Link>}
        {t.receiptUrl && <a href={t.receiptUrl} download data-testid={`link-receipt-${t.id}`}><FileText size={12}/> Receipt</a>}
      </span>
    </div>
  </li>;
}

export default function MemberDashboardPage() {
  const { data: user, isLoading: userLoading } = useGetQtoneCurrentUser();
  const [offset, setOffset] = useState(0);
  const [welcome, setWelcome] = useState(() => new URLSearchParams(window.location.search).get('welcome') === '1');
  const dismissWelcome = () => {
    setWelcome(false);
    const u = new URL(window.location.href); u.searchParams.delete('welcome');
    window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
  };
  const welcomeBanner = welcome && <div className="md-welcome" role="status" data-testid="status-login-welcome">
    <strong>Login Successful! Welcome Back.</strong>
    <button onClick={dismissWelcome} aria-label="Dismiss" data-testid="button-dismiss-welcome"><X size={14}/></button>
  </div>;
  const signedIn = Boolean(user?.signedIn && user.memberId);
  const params = { offset, limit: PAGE };
  const q = useGetMemberDashboard(params, { query: {
    queryKey: [...getGetMemberDashboardQueryKey(params), user?.memberId ?? 'anon'],
    enabled: signedIn, refetchInterval: 15000, placeholderData: prev => prev,
  } });

  if (userLoading) return <div className="md-wrap">{welcomeBanner}<div className="md-skel md-skel-hero"/><div className="md-skel"/></div>;
  if (!signedIn) return <div className="md-wrap">{welcomeBanner}<section className="md-card md-empty">
    <LayoutDashboard size={22}/><h1>Your member dashboard</h1><p>Sign in to see your access, purchases and followed creators.</p>
    <Link href="/sign-in" className="button button-gold" data-testid="link-dashboard-sign-in">Sign in</Link>
  </section></div>;
  if (q.isLoading) return <div className="md-wrap">{welcomeBanner}<div className="md-skel md-skel-hero"/><div className="md-grid"><div className="md-skel"/><div className="md-skel"/></div></div>;
  if (q.isError || !q.data) return <div className="md-wrap">{welcomeBanner}<section className="md-card md-empty" role="alert">
    <h1>Dashboard unavailable</h1><p>We could not load your account data.</p>
    <button className="button button-gold" onClick={() => q.refetch()} data-testid="button-dashboard-retry"><RefreshCw size={14}/> Retry</button>
  </section></div>;

  const d = q.data;
  const access = accessState(d.accessExpiresAt);
  const pages = Math.max(1, Math.ceil(d.totalTransactions / PAGE));
  const page = Math.floor(offset / PAGE) + 1;

  return <div className="md-wrap page-enter" data-testid="page-member-dashboard">
    {welcomeBanner}
    <header className="md-hero">
      <div>
        <span className="md-eyebrow">{d.market === 'monetix' ? 'MONETIX' : 'QTONE'} · MEMBER MODE</span>
        <h1>{d.creatorHandle ? `@${d.creatorHandle}` : 'Your account'}</h1>
        <p>One account to buy access{d.market === 'qtone' ? ' and utilities' : ''}, follow creators and publish.</p>
      </div>
      <div className="md-modes">
        <span className="md-mode md-mode-on"><UserRound size={14}/> Member</span>
        <Link href="/studio" className="md-mode" data-testid="link-creator-mode"><PenSquare size={14}/> {d.creatorHandle ? `Creator · @${d.creatorHandle}` : 'Activate Creator Mode'}</Link>
      </div>
    </header>

    <section className="md-stats">
      <div className={`md-stat md-${access.tone}`} data-testid="status-access">
        <Clock3 size={15}/><span>Access</span><strong>{access.label}</strong>
        {access.days !== null && access.days > 0 && <small>{access.days} day{access.days === 1 ? '' : 's'} left</small>}
        <Link href="/access" className="md-link" data-testid="link-renew-access">{access.tone === 'ok' ? 'Extend' : 'Renew'} <ArrowUpRight size={12}/></Link>
      </div>
      <Link href="/messages" className="md-stat" data-testid="link-messages">
        <Mail size={15}/><span>Messages</span><strong>{d.unreadMessages ? `${d.unreadMessages} unread` : 'All read'}</strong>
      </Link>
      <div className="md-stat" data-testid="status-sessions">
        <ShieldCheck size={15}/><span>Signed-in sessions</span><strong>{d.activeSessions} active</strong>
        <Link href="/account" className="md-link" data-testid="link-account">Account & security <ArrowUpRight size={12}/></Link>
      </div>
    </section>

    <p className="md-note" data-testid="text-media-note">{d.market === 'qtone'
      ? 'Public posts play without social sign-in. Private or blocked posts may not play here.'
      : 'Public and creator-permitted content plays here without your own social accounts. Private posts, or media the source platform blocks from embedding, cannot be unlocked by Monetix and open on that platform instead.'}</p>

    <div className="md-grid">
      <section className="md-card">
        <div className="md-head"><h2>Activity</h2><span>{d.totalTransactions} total{q.isFetching ? ' · updating' : ''}</span></div>
        {d.transactions.length === 0
          ? <div className="md-empty-inline"><p>No purchases yet.</p><Link href="/access" className="button button-outline">Get access</Link>{d.market === 'qtone' && <Link href="/utilities" className="button button-outline">Buy utilities</Link>}</div>
          : <ul className="md-txs">{d.transactions.map(t => <TxRow key={t.id} t={t}/>)}</ul>}
        {pages > 1 && <nav className="md-pager" aria-label="Activity pages">
          <button disabled={page <= 1} onClick={() => setOffset(Math.max(0, offset - PAGE))} data-testid="button-prev-page"><ChevronLeft size={14}/> Prev</button>
          <span>Page {page} of {pages}</span>
          <button disabled={page >= pages} onClick={() => setOffset(offset + PAGE)} data-testid="button-next-page">Next <ChevronRight size={14}/></button>
        </nav>}
      </section>
      <aside className="md-card">
        <div className="md-head"><h2>Following</h2><span>{d.followedCreators.length}</span></div>
        {d.followedCreators.length === 0
          ? <div className="md-empty-inline"><p>You are not following anyone yet.</p><Link href="/" className="button button-outline">Discover creators</Link></div>
          : <ul className="md-follow">{d.followedCreators.map(c => <li key={c.id}>
            <Link href={`/creator/${c.handle}`} data-testid={`link-creator-${c.handle}`}>
              {c.avatarUrl ? <img src={c.avatarUrl} alt=""/> : <span className="md-av">{c.displayName.slice(0, 2).toUpperCase()}</span>}
              <span><strong>{c.displayName}</strong><small>@{c.handle}</small></span>
            </Link></li>)}</ul>}
      </aside>
    </div>
  </div>;
}
