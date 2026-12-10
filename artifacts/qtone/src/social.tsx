import { scrollWorkspaceTop } from '@/workspace/Workspace';
import { brandName, brandText } from '@/lib/platform-brand';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearch, useLocation } from 'wouter';
import {
  useGetQtoneCurrentUser, getQtoneSocialContent, setQtoneSocialContent, addQtoneComment, deleteQtoneComment,
  getQtoneSocialCreator, setQtoneSocialCreator, getQtoneMessages, sendQtoneMessage,
  getGetQtoneSocialContentQueryKey, getGetQtoneSocialCreatorQueryKey,
  useGetQtoneWhatsAppSubscription, useSetQtoneWhatsAppSubscription,
  useGetQtoneMyCreatorProfile, useListQtoneMyContent, useNotifyQtoneWhatsAppSubscribers,
  getGetQtoneMyCreatorProfileQueryKey, getGetQtoneWhatsAppSubscriptionQueryKey,
  getListQtoneMyContentQueryKey, useGetQtoneCommunicationPreferences,
  useSetQtoneCommunicationPreferences, getGetQtoneCommunicationPreferencesQueryKey,
} from '@workspace/api-client-react';
import type { QtoneSocialContent, QtoneSocialCreator, QtoneInbox } from '@workspace/api-client-react';

function errTextRaw(e: unknown, fallback: string): string {
  if (e && typeof e === 'object' && 'data' in e) {
    const d = (e as { data?: { error?: unknown } }).data;
    if (d && typeof d.error === 'string' && d.error) return d.error;
  }
  return e instanceof Error && e.message ? e.message : fallback;
}
import { Heart, Bookmark, MessageCircle, Send, Trash2, UserPlus, UserCheck, AlertCircle, ArrowLeft, Mail, BellRing, Phone, ArrowRight, RefreshCw } from 'lucide-react';

const contentKey = (id: string) => getGetQtoneSocialContentQueryKey(id);
const creatorKey = (handle: string) => getGetQtoneSocialCreatorQueryKey(handle);
const messagesKey = (peer: string) => ['/api/qtone/me/messages', peer];
const compactSocialCount = (count: number) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(count);

function SignInHint({ what }: { what: string }) {
  return <Link href="/creator-login" className="social-signin-hint">Sign in to {what}</Link>;
}

export function EngagementBar({ contentId, compact = false, onComments }: { contentId: string; compact?: boolean; onComments?: () => void }) {
  const qc = useQueryClient();
  const { data: user } = useGetQtoneCurrentUser();
  const [error, setError] = useState('');
  const query = useQuery({ queryKey: contentKey(contentId), queryFn: () => getQtoneSocialContent(contentId) });
  const toggle = useMutation({
    mutationFn: (v: { kind: 'like' | 'save'; active: boolean }) => setQtoneSocialContent(contentId, v),
    onSuccess: state => { setError(''); qc.setQueryData(contentKey(contentId), state); },
    onError: e => setError(errText(e, 'Could not update.')),
  });
  const s = query.data;
  const signedIn = !!user?.signedIn;
  return <div className={`engage-bar${compact ? ' engage-bar--reel' : ''}`} data-testid="engagement-bar">
    <button type="button" className={`engage-btn ${compact ? 'reel-action-button' : ''} ${s?.liked ? 'on' : ''}`} disabled={!signedIn || toggle.isPending || !s}
      aria-label={`${s?.liked ? 'Unlike' : 'Like'} · ${s ? s.likes : 'loading'}`} title={s?.liked ? 'Unlike' : 'Like'} aria-pressed={!!s?.liked} onClick={() => s && toggle.mutate({ kind: 'like', active: !s.liked })} data-testid="button-like">
      <Heart size={18} fill={s?.liked ? 'currentColor' : 'none'}/>{!compact && <><span>{s ? s.likes : '-'}</span><em>Like</em></>}
      {compact && !!s?.likes && <small>{compactSocialCount(s.likes)}</small>}
    </button>
    {onComments
      ? <button type="button" className={`engage-btn ${compact ? 'reel-action-button' : ''}`} onClick={onComments} aria-label={`Comments · ${s ? s.comments.length : 'loading'}`} title="Comments" data-testid="link-comments"><MessageCircle size={18}/>{compact && !!s?.comments.length && <small>{compactSocialCount(s.comments.length)}</small>}</button>
      : <a className="engage-btn" href="#comments" data-testid="link-comments"><MessageCircle size={18}/><span>{s ? s.comments.length : '-'}</span><em>Comments</em></a>}
    <button type="button" className={`engage-btn ${compact ? 'reel-action-button' : ''} ${s?.saved ? 'on' : ''}`} disabled={!signedIn || toggle.isPending || !s}
      aria-label={s?.saved ? 'Unsave video' : 'Save video'} title={s?.saved ? 'Saved' : 'Save'} aria-pressed={!!s?.saved} onClick={() => s && toggle.mutate({ kind: 'save', active: !s.saved })} data-testid="button-save">
      <Bookmark size={18} fill={s?.saved ? 'currentColor' : 'none'}/>{!compact && <em>{s?.saved ? 'Saved' : 'Save'}</em>}
    </button>
    {!signedIn && !compact && <SignInHint what="like or save"/>}
    {query.isError && <button type="button" className={`engage-retry${compact ? ' reel-action-button reel-action-retry' : ''}`} onClick={() => query.refetch()}
      aria-label="Reload reactions" title="Reload reactions"><RefreshCw size={14}/>{!compact && ' Reload reactions'}</button>}
    {error && <div className="engage-error" role="alert">{error}</div>}
  </div>;
}

export function CommentsSection({ contentId }: { contentId: string }) {
  const qc = useQueryClient();
  const { data: user } = useGetQtoneCurrentUser();
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const query = useQuery({ queryKey: contentKey(contentId), queryFn: () => getQtoneSocialContent(contentId) });
  const add = useMutation({
    mutationFn: (text: string) => addQtoneComment(contentId, { body: text }),
    onSuccess: state => { setBody(''); setError(''); qc.setQueryData(contentKey(contentId), state); },
    onError: e => setError(errText(e, 'Could not post your comment.')),
  });
  const del = useMutation({
    mutationFn: (id: string) => deleteQtoneComment(id),
    onSuccess: () => { setError(''); void qc.invalidateQueries({ queryKey: contentKey(contentId) }); },
    onError: e => setError(errText(e, 'Could not delete the comment.')),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); if (body.trim()) add.mutate(body.trim()); };
  const comments = query.data?.comments ?? [];
  return <section className="comments" id="comments" aria-label="Comments" data-testid="section-comments">
    <h2>Comments {query.data && <small>{comments.length}</small>}</h2>
    {user?.signedIn ? <form onSubmit={submit} className="comment-form">
      <textarea value={body} onChange={e => setBody(e.target.value)} maxLength={1000} rows={2} placeholder="Add a comment" aria-label="Add a comment" data-testid="input-comment"/>
      <button className="button button-gold" disabled={add.isPending || !body.trim()} data-testid="button-comment">{add.isPending ? 'Posting' : 'Post'}</button>
    </form> : <SignInHint what="join the conversation"/>}
    {error && <div className="engage-error" role="alert">{error}</div>}
    {query.isLoading ? <div className="skeleton-line wide"/> : query.isError
      ? <button type="button" className="button button-outline" onClick={() => query.refetch()}>Comments could not load. Try again</button>
      : !comments.length ? <p className="comments-empty">No comments yet. Start the conversation.</p>
      : <ul className="comment-list">{comments.map(c => <li key={c.id} data-testid={`comment-${c.id}`}>
        {c.authorHandle ? <Link href={`/creator/${c.authorHandle}`} className="comment-avatar" aria-label={c.authorName}>{c.authorName.slice(0, 1).toUpperCase()}</Link> : <span className="comment-avatar">{c.authorName.slice(0, 1).toUpperCase()}</span>}
        <div><div className="comment-head">{c.authorHandle ? <Link href={`/creator/${c.authorHandle}`}>{c.authorName}</Link> : <span>{c.authorName}</span>}<time>{new Date(c.createdAt).toLocaleDateString()}</time></div><p>{c.body}</p></div>
        {c.canDelete && <button type="button" className="icon-button" aria-label="Delete comment" disabled={del.isPending} onClick={() => { if (window.confirm('Delete this comment?')) del.mutate(c.id); }} data-testid={`button-delete-comment-${c.id}`}><Trash2 size={15}/></button>}
      </li>)}</ul>}
  </section>;
}

export function FollowButton({ handle, compact = false }: { handle: string; compact?: boolean }) {
  const qc = useQueryClient();
  const { data: user } = useGetQtoneCurrentUser();
  const [error, setError] = useState('');
  const [whatsAppPhone, setWhatsAppPhone] = useState('');
  const [whatsAppConsent, setWhatsAppConsent] = useState(false);
  const query = useQuery({ queryKey: creatorKey(handle), queryFn: () => getQtoneSocialCreator(handle) });
  const subscription = useGetQtoneWhatsAppSubscription(handle, { query: { enabled: !!user?.signedIn, queryKey: getGetQtoneWhatsAppSubscriptionQueryKey(handle) } });
  const set = useMutation({
    mutationFn: (active: boolean) => setQtoneSocialCreator(handle, { active }),
    onSuccess: s => {
      setError('');
      qc.setQueryData(creatorKey(handle), s);
      void qc.invalidateQueries({ queryKey: getGetQtoneWhatsAppSubscriptionQueryKey(handle) });
    },
    onError: e => setError(errText(e, 'Could not update follow.')),
  });
  const setSubscription = useSetQtoneWhatsAppSubscription({
    mutation: {
      onSuccess: () => {
        setWhatsAppPhone('');
        setWhatsAppConsent(false);
        setError('');
        void qc.invalidateQueries({ queryKey: getGetQtoneWhatsAppSubscriptionQueryKey(handle) });
      },
      onError: e => setError(errText(e, 'Could not update WhatsApp alerts.')),
    },
  });
  const s = query.data;
  const submitWhatsApp = (event: FormEvent) => {
    event.preventDefault();
    if (!whatsAppConsent) { setError('Please confirm that you want to receive WhatsApp updates.'); return; }
    setSubscription.mutate({ handle, data: { active: true, phoneNumber: whatsAppPhone } });
  };
  return <div className={`follow-box${compact ? ' follow-box--compact' : ''}`} data-testid="follow-box">
    {!compact && <div className="follow-count"><strong>{s ? s.followers.toLocaleString() : '-'}</strong><span>followers</span></div>}
    {user?.signedIn
      ? <button type="button" className={`${compact ? 'reel-action-button' : `button ${s?.following ? 'button-outline' : 'button-gold'}`}`} disabled={!s || set.isPending} onClick={() => s && set.mutate(!s.following)} data-testid="button-follow" aria-label={s?.following ? 'Unfollow creator' : 'Follow creator'} aria-pressed={!!s?.following} title={s?.following ? 'Following' : 'Follow'}>
        {s?.following ? <><UserCheck size={compact ? 18 : 15}/>{!compact && 'Following'}</> : <><UserPlus size={compact ? 18 : 15}/>{!compact && 'Follow'}</>}</button>
      : compact
        ? <Link href="/sign-in" className="reel-action-button" aria-label="Sign in to follow" title="Follow"><UserPlus size={18}/></Link>
        : <SignInHint what="follow"/>}
    {!compact && user?.signedIn && <Link href={`/messages?peer=${encodeURIComponent(handle)}`} className="button button-outline" data-testid="link-message-creator"><Mail size={15}/> Message</Link>}
    {!compact && user?.signedIn && s?.following && <section className="whatsapp-optin" aria-label="WhatsApp creator updates">
      <div className="whatsapp-optin-heading"><BellRing size={16}/><strong>Get updates on WhatsApp</strong></div>
      {subscription.data?.active
        ? <div className="whatsapp-optin-active"><p>Updates are on for the number ending {subscription.data.lastFour ?? '••••'}.</p><button type="button" className="text-button" disabled={setSubscription.isPending} onClick={() => setSubscription.mutate({ handle, data: { active: false } })}>Stop WhatsApp updates</button></div>
        : <form onSubmit={submitWhatsApp} className="whatsapp-optin-form">
            <label className="field"><span>WhatsApp number in international format</span><div className="input-prefix"><i><Phone size={14}/></i><input type="tel" value={whatsAppPhone} onChange={e => setWhatsAppPhone(e.target.value)} placeholder="+250788000000" maxLength={24} autoComplete="tel" aria-label="WhatsApp number"/></div></label>
            <label className="whatsapp-consent"><input type="checkbox" checked={whatsAppConsent} onChange={e => setWhatsAppConsent(e.target.checked)}/><span>I agree to receive creator announcements on WhatsApp. I can unsubscribe anytime.</span></label>
            <button type="submit" className="button button-outline small-button" disabled={setSubscription.isPending || !whatsAppPhone.trim() || !whatsAppConsent}>
              {setSubscription.isPending ? 'Saving…' : 'Enable WhatsApp updates'} <ArrowRight size={14}/>
            </button>
          </form>}
      <small>{brandName} encrypts your number and uses it only for the updates you choose.</small>
    </section>}
    {!compact && user?.signedIn && !s?.following && <p className="whatsapp-follow-hint">Follow this creator first to enable optional WhatsApp updates.</p>}
    {compact && (query.isError || subscription.isError) && <button type="button" className="engage-retry reel-action-button reel-action-retry"
      aria-label="Reload creator and WhatsApp settings" title="Reload creator and WhatsApp settings"
      onClick={() => { if (query.isError) void query.refetch(); if (subscription.isError) void subscription.refetch(); }}>
      <RefreshCw size={14}/>
    </button>}
    {!compact && query.isError && <button type="button" className="engage-retry" onClick={() => query.refetch()}><RefreshCw size={14}/> Reload</button>}
    {!compact && subscription.isError && <button type="button" className="engage-retry" onClick={() => subscription.refetch()}><RefreshCw size={14}/> Reload WhatsApp settings</button>}
    {error && <div className="engage-error" role="alert">{error}</div>}
  </div>;
}

export function CreatorCommunicationsPage() {
  const qc = useQueryClient();
  const { data: user, isLoading: userLoading } = useGetQtoneCurrentUser();
  const profile = useGetQtoneMyCreatorProfile({ query: { enabled: !!user?.signedIn, queryKey: getGetQtoneMyCreatorProfileQueryKey() } });
  const canManage = !!user?.signedIn && !!profile.data && profile.data.status === 'active';
  const content = useListQtoneMyContent({ query: { enabled: canManage, queryKey: getListQtoneMyContentQueryKey() } });
  const communicationPreferences = useGetQtoneCommunicationPreferences({
    query: { enabled: canManage, queryKey: getGetQtoneCommunicationPreferencesQueryKey() },
  });
  const saveCommunicationPreferences = useSetQtoneCommunicationPreferences();
  const notify = useNotifyQtoneWhatsAppSubscribers();
  const [status, setStatus] = useState('');
  const [busyId, setBusyId] = useState('');
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  useEffect(() => setWhatsappOptIn(communicationPreferences.data?.whatsappOptIn ?? false), [communicationPreferences.data?.whatsappOptIn]);
  if (userLoading || profile.isLoading) return <div className="page-frame"><div className="state-panel"><div className="skeleton-line wide"/></div></div>;
  if (!user?.signedIn) return <div className="page-frame"><div className="empty-panel"><span className="empty-mark">{brandName.slice(0, 1)}</span><h1>Creator communication</h1><p>Sign in to publish updates and notify followers who opted in.</p><Link href="/creator-login" className="button button-gold">Sign in</Link></div></div>;
  if (!canManage) return <div className="page-frame"><div className="empty-panel"><span className="empty-mark">{brandName.slice(0, 1)}</span><h1>Creator communication</h1><p>Create an active creator profile to publish {brandName} announcements.</p><Link href="/studio" className="button button-gold">Open Creator Studio</Link></div></div>;
  const announcements = (content.data ?? []).filter(item => item.status === 'published' && item.contentType === 'text');
  const sendAnnouncement = (contentId: string) => {
    setBusyId(contentId);
    setStatus('');
    notify.mutate({ contentId }, {
      onSuccess: result => {
        const msg = result.templateStatus === 'pending'
          ? `Your update is live on ${brandName}. Meta is still reviewing the WhatsApp template; no WhatsApp messages were sent.`
          : result.templateStatus === 'unavailable'
            ? `Your update is live on ${brandName}, but WhatsApp delivery is not ready. No messages were sent.`
            : `${result.accepted} WhatsApp messages accepted${result.failed ? `; ${result.failed} failed` : ''}${result.remaining ? `; ${result.remaining} more remain. Send the next batch to continue.` : ''}.`;
        setStatus(msg);
        void content.refetch();
      },
      onError: e => setStatus(errText(e, 'WhatsApp notifications could not be sent.')),
      onSettled: () => setBusyId(''),
    });
  };
  const saveAdminNoticePreference = (event: FormEvent) => {
    event.preventDefault();
    setStatus('');
    saveCommunicationPreferences.mutate({ data: { whatsappOptIn } }, {
      onSuccess: () => {
        setStatus(whatsappOptIn ? `You opted in to ${brandName} WhatsApp admin notices.` : `${brandName} WhatsApp admin notices are off.`);
        void qc.invalidateQueries({ queryKey: getGetQtoneCommunicationPreferencesQueryKey() });
      },
      onError: error => setStatus(errText(error, 'Your WhatsApp preference could not be saved.')),
    });
  };
  return <div className="page-frame page-enter communications-page">
    <div className="studio-title-row"><div><div className="eyebrow">{brandName} CREATOR TOOLS</div><h1>Communication <em>with followers.</em></h1></div><Link href="/studio" className="button button-gold">Create an update <ArrowRight size={15}/></Link></div>
    <section className="communications-intro">
      <BellRing size={20}/><div><h2>Publish news on {brandName}</h2><p>Write a text post in Creator Studio. It appears on your {brandName} profile. You may also send a WhatsApp alert to followers who explicitly subscribed; alerts remain off until Meta approves the template.</p></div>
    </section>
    {status && <div className="notice" role="status">{status}<button type="button" onClick={() => setStatus('')} aria-label="Dismiss">×</button></div>}
    <section className="communications-intro admin-notice-preferences">
      <BellRing size={20}/><div><h2>{brandName} account notices</h2>
        <p>Choose whether {brandName} administrators may send account and platform notices to your verified payout number on WhatsApp. You can opt out here or reply STOP. SMS notices are currently unavailable.</p>
        <form onSubmit={saveAdminNoticePreference} className="admin-notice-preference-form">
          <label><input type="checkbox" checked={whatsappOptIn} onChange={event => setWhatsappOptIn(event.target.checked)}/> I agree to receive {brandName} administrator notices on WhatsApp.</label>
          <button className="button button-outline small-button" disabled={saveCommunicationPreferences.isPending || communicationPreferences.isLoading}>
            {saveCommunicationPreferences.isPending ? 'Saving…' : 'Save preference'}
          </button>
        </form>
      </div>
    </section>
    {content.isLoading ? <div className="state-panel"><div className="skeleton-line wide"/></div> : content.isError
      ? <button type="button" className="button button-outline" onClick={() => content.refetch()}>Could not load your updates. Try again</button>
      : announcements.length ? <section className="communications-list"><h2>Published updates</h2>{announcements.map(item => <article className="communication-row" key={item.id}>
          <div><span className="eyebrow">{brandName} ANNOUNCEMENT</span><h3>{item.title}</h3><p>{item.description}</p><time>{new Date(item.createdAt).toLocaleDateString()}</time></div>
          <button type="button" className="button button-outline small-button" disabled={notify.isPending || busyId === item.id} onClick={() => sendAnnouncement(item.id)} data-testid={`button-notify-${item.id}`}>
            <BellRing size={14}/>{busyId === item.id ? 'Processing…' : 'Notify opted-in followers'}
          </button>
        </article>)}</section>
      : <div className="empty-panel"><span className="empty-mark">{brandName.slice(0, 1)}</span><h2>No published text updates yet</h2><p>Publish a text post in Creator Studio, then return here to notify opted-in followers.</p><Link href="/studio" className="button button-gold">Open Creator Studio</Link></div>}
  </div>;
}

export function MessagesPage() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const peer = useMemo(() => new URLSearchParams(search).get('peer') ?? '', [search]);
  const qc = useQueryClient();
  const { data: user, isLoading: userLoading } = useGetQtoneCurrentUser();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const query = useQuery({
    queryKey: messagesKey(peer), enabled: !!user?.signedIn,
    queryFn: () => getQtoneMessages(peer ? { peer } : undefined),
    refetchInterval: 8000,
  });
  const send = useMutation({
    mutationFn: (body: string) => sendQtoneMessage({ recipientHandle: peer, body }),
    onSuccess: async () => { setDraft(''); setError(''); await qc.invalidateQueries({ queryKey: ['/api/qtone/me/messages'] }); },
    onError: e => setError(errText(e, 'Message could not be sent.')),
  });
  const messageCount = query.data?.messages.length ?? 0;
  useEffect(() => { scrollWorkspaceTop(); }, [peer]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messageCount, peer]);
  if (userLoading) return <div className="page-frame"><div className="state-panel"><div className="skeleton-line wide"/></div></div>;
  if (!user?.signedIn) return <div className="page-frame"><div className="empty-panel"><span className="empty-mark">{brandName.slice(0, 1)}</span><h3>Sign in to read your messages</h3><p>Messages with creators and members appear here once you are signed in.</p><Link href="/creator-login" className="button button-gold">Sign in</Link></div></div>;
  const data: QtoneInbox | undefined = query.data;
  const convs = data?.conversations ?? [];
  const active = convs.find(c => c.handle === peer);
  const submit = (e: FormEvent) => { e.preventDefault(); if (draft.trim() && peer) send.mutate(draft.trim()); };
  return <div className="page-frame page-enter messages-frame">
    <div className={`messages-layout ${peer ? 'has-peer' : ''}`}>
      <aside className="messages-list" aria-label="Conversations">
        <h1>Messages</h1>
        {query.isLoading ? <div className="skeleton-line wide"/> : query.isError
          ? <button className="button button-outline" onClick={() => query.refetch()}>Could not load. Try again</button>
          : !convs.length ? <p className="comments-empty">No conversations yet. Open a creator profile and choose Message to start one.</p>
          : convs.map(c => <Link key={c.handle} href={`/messages?peer=${encodeURIComponent(c.handle)}`} className={`conv-row ${c.handle === peer ? 'active' : ''}`} data-testid={`conversation-${c.handle}`}>
            <span className="comment-avatar">{c.avatarUrl ? <img src={c.avatarUrl} alt=""/> : c.displayName.slice(0, 1).toUpperCase()}</span>
            <span className="conv-copy"><strong>{c.displayName}</strong><small>{c.lastBody}</small></span>
            {c.unread > 0 && <span className="conv-unread">{c.unread}</span>}
          </Link>)}
      </aside>
      <section className="messages-thread" aria-label="Conversation">
        {!peer ? <div className="empty-panel"><span className="empty-mark">{brandName.slice(0, 1)}</span><h3>Select a conversation</h3><p>Choose a conversation on the left to read and reply.</p></div> : <>
          <header className="thread-head"><button type="button" className="icon-button thread-back" aria-label="Back to conversations" onClick={() => setLocation('/messages')}><ArrowLeft size={18}/></button>
            <Link href={`/creator/${peer}`}><strong>{active?.displayName ?? `@${peer}`}</strong></Link></header>
          <div className="thread-body" aria-live="polite">
            {query.isLoading ? <div className="skeleton-line wide"/> : !data?.messages.length ? <p className="comments-empty">No messages yet. Say hello below.</p>
              : data.messages.map(m => <div key={m.id} className={`bubble ${m.mine ? 'mine' : ''}`} data-testid={`message-${m.id}`}><p>{m.body}</p><time>{new Date(m.createdAt).toLocaleString()}</time></div>)}
            <div ref={endRef}/>
          </div>
          {error && <div className="engage-error" role="alert">{error}</div>}
          <form className="thread-form" onSubmit={submit}>
            <input value={draft} onChange={e => setDraft(e.target.value)} maxLength={2000} placeholder={`Message @${peer}`} aria-label="Write a message" data-testid="input-message"/>
            <button className="button button-gold" disabled={send.isPending || !draft.trim()} data-testid="button-send-message"><Send size={15}/> Send</button>
          </form>
        </>}
      </section>
    </div>
  </div>;
}

const errText = (...args: Parameters<typeof errTextRaw>): string => brandText(errTextRaw(...args));
