import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetMonetixUtilityChatCopyQueryKey,
  useGetMonetixUtilityChatCopy,
  useUpdateMonetixUtilityChatCopy,
} from '@workspace/api-client-react';
import type { MonetixUtilityChatMessage } from '@workspace/api-client-react';
import { LoaderCircle, Save } from 'lucide-react';

const LOCALES = [
  { key: 'rw', label: 'Kinyarwanda' },
  { key: 'en', label: 'English' },
  { key: 'sw', label: 'Swahili' },
  { key: 'fr', label: 'French' },
] as const;
type Locale = typeof LOCALES[number]['key'];
const labelFor = (key: string) => key.replace(/([A-Z])/g, ' $1').replace(/^./, value => value.toUpperCase());
function errorText(error: unknown) {
  const data = (error as { data?: { error?: unknown; message?: unknown } } | null)?.data;
  const value = data?.error ?? data?.message;
  return typeof value === 'string' ? value : 'Messages could not be saved. Refresh and try again.';
}

export function AdminMonetixChatCopy() {
  const qc = useQueryClient();
  const queryKey = getGetMonetixUtilityChatCopyQueryKey();
  const query = useGetMonetixUtilityChatCopy({ query: { queryKey } });
  const save = useUpdateMonetixUtilityChatCopy();
  const [locale, setLocale] = useState<Locale>('rw');
  const [selectedKey, setSelectedKey] = useState('');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<MonetixUtilityChatMessage[]>([]);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (query.data) {
      setDraft(query.data.messages);
      setSelectedKey(current => current || query.data.messages[0]?.key || '');
    }
  }, [query.data]);
  const filtered = useMemo(() => draft.filter(row =>
    !search || `${row.key} ${row.rw} ${row.en} ${row.sw} ${row.fr}`.toLowerCase().includes(search.toLowerCase())),
  [draft, search]);
  const selected = draft.find(row => row.key === selectedKey) ?? filtered[0];
  const edit = (value: string) => {
    if (!selected) return;
    setDraft(rows => rows.map(row => row.key === selected.key ? { ...row, [locale]: value } : row));
    setNotice('');
  };
  const persist = async () => {
    if (!query.data || save.isPending || draft.length === 0) return;
    setNotice('');
    try {
      const result = await save.mutateAsync({ data: { version: query.data.version, messages: draft } });
      qc.setQueryData(queryKey, result);
      await qc.invalidateQueries({ queryKey });
      setNotice('Customer messages saved.');
    } catch (error) {
      setNotice(errorText(error));
    }
  };

  return <section className="admin-section admin-report-section" id="admin-utility-chat-copy" data-testid="admin-utility-chat-copy">
    <div className="admin-section-heading">
      <div><div className="eyebrow">CUSTOMER CHAT</div><h2>Edit WhatsApp and USSD messages</h2>
        <p>Edit customer utility messages in four languages. Required placeholders stay protected.</p>
      </div>
      <button type="button" className="button button-gold small-button" onClick={() => void persist()} disabled={!query.data || save.isPending || !draft.length}>
        {save.isPending ? <LoaderCircle className="spin" size={14}/> : <Save size={14}/>} Save messages
      </button>
    </div>
    {query.isLoading ? <div className="report-state"><LoaderCircle className="spin"/> Loading messages…</div>
      : query.isError ? <div className="report-state report-error" role="alert">Messages could not be loaded. <button className="text-button" onClick={() => void query.refetch()}>Retry</button></div>
      : <>
        <div className="report-filters">
          <label className="report-search"><span>Find a message</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search text or key"/></label>
          <label className="field"><span>Language</span><select value={locale} onChange={event => setLocale(event.target.value as Locale)}>{LOCALES.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        </div>
        <div className="report-table-wrap">
          <table className="report-table">
            <thead><tr><th>Message</th><th>Current text</th></tr></thead>
            <tbody>{filtered.map(row => <tr key={row.key} className={selected?.key === row.key ? 'is-selected' : ''} onClick={() => setSelectedKey(row.key)} tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') setSelectedKey(row.key); }}>
              <td><strong>{labelFor(row.key)}</strong><small>{row.key}</small></td>
              <td>{row[locale]}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {selected && <label className="field">
          <span>Edit {labelFor(selected.key)} · {LOCALES.find(item => item.key === locale)?.label}</span>
          <textarea value={selected[locale]} rows={4} maxLength={1200} onChange={event => edit(event.target.value)} data-testid="textarea-monetix-chat-copy"/>
          <small>Keep placeholders such as {'{amount}'} and {'{id}'} unchanged.</small>
        </label>}
      </>}
    {notice && <p className="report-footnote" role="status">{notice}</p>}
    {query.data?.updatedAt && <p className="report-footnote">Version {query.data.version} · saved {new Date(query.data.updatedAt).toLocaleString()}</p>}
  </section>;
}
