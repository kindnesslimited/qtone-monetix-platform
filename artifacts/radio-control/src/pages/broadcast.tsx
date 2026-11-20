import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { getGetPublishedRadioStationQueryKey, getListPublicRadioStationsQueryKey, useGetPublishedRadioStation, useSavePublishedRadioStation } from '@workspace/api-client-react';
import { Check, CircleAlert, ExternalLink, LoaderCircle, RefreshCw } from 'lucide-react';
import { assetUrl } from '@/components/brand';
import { MobileMoneyConnectionPanel } from '@/components/mobile-money-connection';

export function BroadcastForm() {
  const q = useGetPublishedRadioStation();
  const save = useSavePublishedRadioStation();
  const client = useQueryClient();
  const init = useRef(false);
  const [v, setV] = useState({ stationName: '', frequency: '', description: '', enabled: true });
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (q.data && !init.current) { init.current = true; setV({ stationName: q.data.stationName, frequency: q.data.frequency, description: q.data.description, enabled: q.data.enabled }); }
  }, [q.data]);
  const edit = (patch: Partial<typeof v>) => { setSaved(false); setV(s => ({ ...s, ...patch })); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ data: { stationName: v.stationName.trim(), frequency: v.frequency.trim(), description: v.description.trim(), enabled: v.enabled } }, {
      onSuccess: r => {
        client.setQueryData(getGetPublishedRadioStationQueryKey(), r);
        client.invalidateQueries({ queryKey: getListPublicRadioStationsQueryKey() });
        setSaved(true);
      },
    });
  };
  if (q.isLoading) return <section className="panel loading-panel" aria-label="Loading live station"><div className="skeleton skeleton-title" /><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line short" /></section>;
  if (q.isError || !q.data) return <div className="error-state"><CircleAlert size={20} /><div><strong>Live station settings unavailable</strong><p>Check your connection and try again.</p></div><button className="button button-secondary button-small" onClick={() => q.refetch()}><RefreshCw size={14} /> Retry</button></div>;
  return <><div className="broadcast-grid">
    <form className="panel form-stack broadcast-form" onSubmit={submit}>
      <div className="panel-heading"><div><span className="section-index">PUBLIC LISTENER PAGE</span><h2>Station details</h2></div></div>
      <label className="form-field"><span className="field-label">Station name <b>REQUIRED</b></span><input required maxLength={120} value={v.stationName} onChange={e => edit({ stationName: e.target.value })} data-testid="input-published-name" /></label>
      <label className="form-field"><span className="field-label">Frequency<small>e.g. 89.7 FM</small></span><input maxLength={40} value={v.frequency} onChange={e => edit({ frequency: e.target.value })} data-testid="input-published-frequency" /></label>
      <label className="form-field"><span className="field-label">Description<small>{v.description.length}/600</small></span><textarea rows={4} maxLength={600} value={v.description} onChange={e => edit({ description: e.target.value })} data-testid="input-published-description" /></label>
      <label className="toggle-row"><input type="checkbox" checked={v.enabled} onChange={e => edit({ enabled: e.target.checked })} data-testid="input-published-enabled" /><span><strong>Published</strong><small>When off, the station is hidden from the public listening page.</small></span></label>
      {save.isError && <div className="inline-error" role="alert"><CircleAlert size={15} /> Changes could not be saved. Try again.</div>}
      {saved && <div className="inline-success" role="status" data-testid="text-saved"><Check size={15} /> Saved. The public page is updated.</div>}
      <div className="form-actions"><button className="button button-primary" type="submit" disabled={save.isPending} data-testid="button-save-published">{save.isPending ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} Save changes</button></div>
    </form>
    <aside className="panel broadcast-side">
      <img src={assetUrl(q.data.logoUrl)} alt={`${q.data.stationName} logo`} width={3000} height={3000} />
      <p className="gate-note">The station logo and stream address are fixed. Name, frequency, description and visibility are editable here.</p>
      <Link href="/listen" className="button button-secondary button-small"><ExternalLink size={14} /> View public page</Link>
    </aside>
  </div><MobileMoneyConnectionPanel /></>;
}
