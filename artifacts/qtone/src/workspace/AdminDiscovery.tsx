import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { RotateCw, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetQtoneAdminDiscovery, getGetQtoneAdminDiscoveryQueryKey, getGetQtoneDiscoveryCreatorsQueryKey, useUpdateQtoneDiscoveryRules,
} from '@workspace/api-client-react';
import type { QtoneDiscoveryRules } from '@workspace/api-client-react';
import './AdminDiscovery.css';

const WEIGHTS: { key: 'viewWeight' | 'likeWeight' | 'commentWeight' | 'followerWeight'; label: string }[] = [
  { key: 'viewWeight', label: 'Qualified visits' },
  { key: 'likeWeight', label: 'Likes' },
  { key: 'commentWeight', label: 'Comments' },
  { key: 'followerWeight', label: 'Followers' },
];
const HANDLE = /^[a-z0-9_-]{2,50}$/;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : lo)));

export function AdminDiscovery() {
  const qc = useQueryClient();
  const q = useGetQtoneAdminDiscovery({ query: { queryKey: getGetQtoneAdminDiscoveryQueryKey() } });
  const save = useUpdateQtoneDiscoveryRules();
  const [rules, setRules] = useState<QtoneDiscoveryRules | null>(null);
  const [handleInput, setHandleInput] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const inited = useRef(false);

  useEffect(() => {
    if (q.data && !inited.current) { inited.current = true; setRules(q.data.rules); }
  }, [q.data]);

  if (q.isLoading) return <section className="adisc" aria-busy="true"><div className="adisc-skel"/><div className="adisc-skel"/></section>;
  if (q.isError || !q.data) return <section className="adisc"><div className="adisc-state" role="alert"><p>Discovery settings unavailable.</p><button type="button" className="adisc-btn" onClick={() => void q.refetch()} data-testid="button-retry-admin-discovery"><RotateCw size={13}/> Retry</button></div></section>;

  const r = rules ?? q.data.rules;
  const links = q.data.links;
  const set = (patch: Partial<QtoneDiscoveryRules>) => { setRules({ ...r, ...patch }); setFeedback(null); };
  const addHandle = () => {
    const h = handleInput.trim().replace(/^@/, '').toLowerCase();
    if (!HANDLE.test(h)) { setFeedback({ ok: false, text: 'Use 2-50 lowercase letters, numbers, - or _.' }); return; }
    if (r.featuredHandles.includes(h)) { setHandleInput(''); return; }
    if (r.featuredHandles.length >= 10) { setFeedback({ ok: false, text: 'Up to 10 featured creators.' }); return; }
    set({ featuredHandles: [...r.featuredHandles, h] });
    setHandleInput('');
  };
  const submit = async () => {
    try {
      const saved = await save.mutateAsync({ data: r });
      setRules(saved);
      await Promise.all([
        qc.invalidateQueries({ queryKey: getGetQtoneDiscoveryCreatorsQueryKey() }),
        qc.invalidateQueries({ queryKey: getGetQtoneAdminDiscoveryQueryKey() }),
      ]);
      setFeedback({ ok: true, text: 'Saved. Rankings refresh now.' });
    } catch {
      setFeedback({ ok: false, text: 'Not saved. Check values and try again.' });
    }
  };

  return <section className="adisc" aria-labelledby="adisc-title">
    <header className="adisc-head">
      <h2 id="adisc-title">Creator discovery</h2>
      <button type="button" className="adisc-btn" aria-expanded={showInfo} onClick={() => setShowInfo(v => !v)} data-testid="button-admin-discovery-details">{showInfo ? 'Less' : 'Details'}</button>
    </header>
    {showInfo && <p className="adisc-note">Score = qualified visits × visit weight + likes × like weight + unique commenter/post pairs × comment weight + current followers × follower weight. The selected window applies to visits, likes and comments; followers are current totals. Self activity is excluded. Zero scores do not rank; ties use handle order. Featured placements are separate. Ranking never changes rewards. Link status reflects stored validation or authorization, not live availability.</p>}
    <details className="adisc-note"><summary>Native playback observations</summary>
      <p>{q.data.observations.sessions} sessions · {q.data.observations.observedSeconds} observed seconds · {q.data.observations.completions} reported completions.</p>
      <p>Client-reported observations only, separate from qualified visits and earnings. {q.data.observations.unmeasurablePosts} embedded posts have unavailable playback duration/completion; iframe loading is not a play.</p>
    </details>

    <div className="adisc-grid">
      <label className="adisc-field"><span>Window (days)</span>
        <input type="number" min={1} max={90} value={r.windowDays} onChange={e => set({ windowDays: clamp(Number(e.target.value), 1, 90) })} data-testid="input-discovery-window"/>
      </label>
      {WEIGHTS.map(w => <label key={w.key} className="adisc-field"><span>{w.label} <b>{r[w.key]}</b></span>
        <input type="range" min={0} max={100} value={r[w.key]} onChange={e => set({ [w.key]: clamp(Number(e.target.value), 0, 100) } as Partial<QtoneDiscoveryRules>)} data-testid={`input-discovery-${w.key}`}/>
      </label>)}
    </div>

    <div className="adisc-featured">
      <span className="adisc-label">Featured ({r.featuredHandles.length}/10)</span>
      <div className="adisc-chips">
        {r.featuredHandles.map(h => <span key={h} className="adisc-chip">@{h}<button type="button" aria-label={`Remove ${h}`} onClick={() => set({ featuredHandles: r.featuredHandles.filter(x => x !== h) })} data-testid={`button-remove-featured-${h}`}><X size={12}/></button></span>)}
        {!r.featuredHandles.length && <span className="adisc-muted">None</span>}
      </div>
      <form className="adisc-add" onSubmit={e => { e.preventDefault(); addHandle(); }}>
        <input value={handleInput} onChange={e => setHandleInput(e.target.value)} placeholder="creator handle" aria-label="Creator handle" data-testid="input-featured-handle"/>
        <button type="submit" className="adisc-btn" data-testid="button-add-featured">Add</button>
      </form>
    </div>

    <div className="adisc-actions">
      <button type="button" className="adisc-btn adisc-primary" onClick={() => void submit()} disabled={save.isPending} data-testid="button-save-discovery-rules">{save.isPending ? 'Saving' : 'Save rules'}</button>
      {feedback && <span role="status" className={feedback.ok ? 'adisc-ok' : 'adisc-err'} data-testid="status-discovery-save">{feedback.text}</span>}
    </div>

    <h3 className="adisc-sub">Creator link status</h3>
    {links.length
      ? <ul className="adisc-links">{links.map((l, i) => <li key={`${l.handle}-${l.platform}-${i}`} data-testid={`row-link-health-${i}`}>
          <span className={`adisc-status s-${l.status.toLowerCase().replace(/[^a-z]+/g, '-')}`}>{l.status}</span>
          <span className="adisc-link-copy"><strong>@{l.handle} · {l.platform}</strong><small title={l.url}>{l.url}</small>{l.detail && <small>{l.detail}</small>}</span>
          <Link href={`/creator/${encodeURIComponent(l.handle)}`} className="adisc-btn" data-testid={`link-fix-creator-${i}`}>Open profile</Link>
        </li>)}</ul>
      : <p className="adisc-muted">No creator links stored.</p>}
    <p className="adisc-muted">Correct links in the creator editor on the Admin page.</p>
  </section>;
}

export default AdminDiscovery;
