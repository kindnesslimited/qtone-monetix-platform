import { brandName, brandText } from '@/lib/platform-brand';
import { useState } from 'react';
import { getListQtoneFacebookPagesQueryKey, useListQtoneFacebookPages, useSelectQtoneFacebookPage } from '@workspace/api-client-react';

function message(error: unknown, fallback: string): string {
  const data = (error as { data?: { error?: unknown } } | null)?.data;
  return typeof data?.error === 'string' ? brandText(data.error) : fallback;
}

export function FacebookPagePicker({ connectionId, onSelected }: {
  connectionId: string;
  onSelected: (id: string) => void;
}) {
  const pages = useListQtoneFacebookPages(connectionId, { query: { queryKey: getListQtoneFacebookPagesQueryKey(connectionId), retry: false } });
  const selectPage = useSelectQtoneFacebookPage();
  const [pageId, setPageId] = useState('');

  return <div className="facebook-page-picker" data-testid={`facebook-page-picker-${connectionId}`}>
    <strong>Choose the Facebook Page to connect</strong>
    <p>Your Facebook login is authorized. Select one of the Pages you granted {brandName} access to. No personal Facebook timeline is imported.</p>
    {pages.isLoading ? <p role="status">Loading your Pages…</p>
      : pages.isError ? <div role="alert"><p>{message(pages.error, 'Pages could not be loaded. Reconnect Facebook and grant Page access.')}</p><button type="button" className="text-button" onClick={() => void pages.refetch()}>Retry Page list</button></div>
      : pages.data?.length ? <>
        <label className="field"><span>Facebook Page</span><select value={pageId} onChange={event => setPageId(event.target.value)} disabled={selectPage.isPending} data-testid="select-facebook-page">
          <option value="">Select a Page</option>
          {pages.data.map(page => <option key={page.id} value={page.id}>{page.name}{page.category ? ` · ${page.category}` : ''} ({page.id})</option>)}
        </select></label>
        <button type="button" className="button button-gold small-button" disabled={!pageId || selectPage.isPending} onClick={() => selectPage.mutate({ connectionId, data: { pageId } }, { onSuccess: account => onSelected(account.id) })} data-testid="button-connect-facebook-page">
          {selectPage.isPending ? 'Connecting Page…' : 'Connect Page and import posts'}
        </button>
        {selectPage.isError && <p role="alert">{message(selectPage.error, 'Page connection failed. Reconnect Facebook and retry.')}</p>}
      </> : <p role="status">No eligible Pages were returned. Check that your Facebook account manages the Page, then reconnect and grant access to it.</p>}
    <small>Selection expires after 10 minutes. Connect again to choose another Page. Tokens remain encrypted on {brandName}’s server.</small>
  </div>;
}
