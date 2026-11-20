import { brandName, brandText } from '@/lib/platform-brand';
import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Youtube, Link2, RefreshCw, Info } from 'lucide-react';
import {
  useImportQtonePublicYoutube, useShareQtoneExternalPost,
  getListQtoneMyContentQueryKey, getGetQtoneDiscoveryQueryKey, getGetQtoneCreatorDashboardQueryKey,
  getListQtoneImportedPostsQueryKey,
} from '@workspace/api-client-react';

function errTextRaw(e: unknown, fallback: string): string {
  if (e && typeof e === 'object' && 'data' in e) {
    const d = (e as { data?: { error?: unknown } }).data;
    if (d && typeof d.error === 'string' && d.error) return d.error;
  }
  return fallback;
}

export function ImportControls({ onEditProfile }: { onEditProfile: () => void }) {
  const qc = useQueryClient();
  const yt = useImportQtonePublicYoutube();
  const share = useShareQtoneExternalPost();
  const [ytMsg, setYtMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'video' | 'image'>('video');
  const [shareMsg, setShareMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [youtubeRunning, setYoutubeRunning] = useState(false);

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: getListQtoneMyContentQueryKey() }),
      qc.invalidateQueries({ queryKey: getGetQtoneDiscoveryQueryKey() }),
      qc.invalidateQueries({ queryKey: getGetQtoneCreatorDashboardQueryKey() }),
      qc.invalidateQueries({ queryKey: getListQtoneImportedPostsQueryKey() }),
      qc.invalidateQueries({ predicate: query => String(query.queryKey[0]).startsWith('/api/qtone/creators') }),
    ]);
  };
  const runYoutube = () => {
    setYoutubeRunning(true);
    setYtMsg(null);
    yt.mutate(undefined, {
      onSuccess: async r => { await refresh(); setYtMsg({ ok: true, text: `${r.imported} new videos added from ${r.channelTitle}. Checked ${r.total} public, embeddable videos across the channel. Videos already in your library were kept unchanged.` }); },
      onError: async e => {
        await refresh();
        setYtMsg({ ok: false, text: errText(e, 'The public import could not finish. Any videos already imported are kept. Retry safely without signing in to Google.') });
      },
      onSettled: () => setYoutubeRunning(false),
    });
  };
  const submitShare = (e: FormEvent) => {
    e.preventDefault();
    setShareMsg(null);
    share.mutate({ data: { url: url.trim(), title: title.trim(), contentType: kind } }, {
      onSuccess: async () => { setUrl(''); setTitle(''); await refresh(); setShareMsg({ ok: true, text: `Post added to your ${brandName} page.` }); },
      onError: err => setShareMsg({ ok: false, text: errText(err, 'This post link could not be added.') }),
    });
  };
  return <div className="import-controls" data-testid="import-controls">
    <section className="import-card">
      <div className="eyebrow">START WITH A PUBLIC LINK · NO GOOGLE LOGIN</div>
      <h3><Youtube size={18}/> Bring your YouTube videos</h3>
      <p>Add your channel link to your profile, then import its public videos and thumbnails. {brandName} reads every page of available uploads, not just the latest 15, and plays videos here using YouTube’s official player. Private or non-embeddable videos and community photo posts cannot be imported.</p>
      <button type="button" className="text-button" onClick={onEditProfile} disabled={youtubeRunning} data-testid="button-edit-youtube-link">Add or change your YouTube channel link</button>
      <button type="button" className="button button-gold" onClick={runYoutube} disabled={youtubeRunning} data-testid="button-refresh-youtube"><RefreshCw size={15}/> {youtubeRunning ? 'Importing your public videos…' : 'Import public YouTube videos'}</button>
      {youtubeRunning && <p role="status">Reading all available channel pages. Larger channels take longer; please keep this page open.</p>}
      {ytMsg && <div className={ytMsg.ok ? 'notice' : 'engage-error'} role={ytMsg.ok ? 'status' : 'alert'} data-testid="status-youtube-import">{ytMsg.text}</div>}
    </section>
    <form className="import-card" onSubmit={submitShare}>
      <div className="eyebrow">SINGLE POST</div>
      <h3><Link2 size={18}/> Share a public post</h3>
      <p>Paste the link to one public YouTube, Instagram, TikTok, Facebook or X post you own. Channel or profile links are not accepted.</p>
      <label className="field"><span>Post link</span><input type="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.instagram.com/p/..." data-testid="input-shared-url"/></label>
      <label className="field"><span>Title</span><input required minLength={2} maxLength={140} value={title} onChange={e => setTitle(e.target.value)} data-testid="input-shared-title"/></label>
      <label className="field"><span>Type</span><select value={kind} onChange={e => setKind(e.target.value as 'video' | 'image')} data-testid="select-shared-type"><option value="video">Video</option><option value="image">Photo or public post</option></select></label>
      <button className="button button-gold" disabled={share.isPending || !url.trim() || title.trim().length < 2} data-testid="button-share-post">{share.isPending ? 'Adding' : `Add to ${brandName}`}</button>
      {shareMsg && <div className={shareMsg.ok ? 'notice' : 'engage-error'} role={shareMsg.ok ? 'status' : 'alert'} data-testid="status-shared-post">{shareMsg.text}</div>}
    </form>
    <p className="import-limits"><Info size={14}/> Public post links do not need social sign-in. Account imports require provider approval and creator authorization; X reads may incur charges, while Snapchat imports require Public Profile API allowlisting. QTONE records eligible in-app views separately from social-network counts.</p>
  </div>;
}

const errText = (...args: Parameters<typeof errTextRaw>): string => brandText(errTextRaw(...args));
