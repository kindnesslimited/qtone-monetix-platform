import { brandName } from '@/lib/platform-brand';
import { useState } from 'react';
import {
  getGetQtoneAdminContentViewsQueryKey,
  getGetQtoneAdminUtilityReportQueryKey,
  getGetQtoneUtilitySettlementsQueryKey,
  getQtoneAdminContentViews,
  getQtoneAdminUtilityReport,
  useCancelQtoneUtilitySettlement,
  useCreateQtoneUtilitySettlement,
  useGetQtoneAdminContentViews,
  useGetQtoneAdminUtilityReport,
  useGetQtoneUtilitySettlements,
  useRefreshQtoneUtilitySettlement,
  useStartQtoneUtilitySettlement,
  useReconcileQtoneUtilityOrderManually,
} from '@workspace/api-client-react';
import {
  AlertCircle, BarChart3, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3,
  CircleDollarSign, Download, Eye, FileVideo2, LoaderCircle, RefreshCw, Search, ShieldCheck, XCircle,
} from 'lucide-react';

const PAGE_SIZE = 25;
const EXPORT_PAGE_SIZE = 100;

function localDateValue(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function thirtyDaysAgo(): string {
  const date = new Date();
  date.setDate(date.getDate() - 29);
  return localDateValue(date);
}

function csvCell(value: string | number | null | undefined): string {
  let text = value == null ? '' : String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadCsv(filename: string, columns: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const csv = [columns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function reportDateRange(from: string, to: string): string {
  return `${new Date(`${from}T00:00:00`).toLocaleDateString()} – ${new Date(`${to}T00:00:00`).toLocaleDateString()}`;
}

function PageControls({ page, totalPages, setPage }: { page: number; totalPages: number; setPage: (page: number) => void }) {
  return <div className="report-pagination">
    <span>Page {page} of {totalPages}</span>
    <div>
      <button type="button" className="button button-outline small-button" onClick={() => setPage(Math.max(1, page - 1))} disabled={page <= 1} aria-label="Previous report page" data-testid="button-report-previous"><ChevronLeft size={15}/> Previous</button>
      <button type="button" className="button button-outline small-button" onClick={() => setPage(Math.min(totalPages, page + 1))} disabled={page >= totalPages} aria-label="Next report page" data-testid="button-report-next">Next <ChevronRight size={15}/></button>
    </div>
  </div>;
}

export function AdminContentViews() {
  const [from, setFrom] = useState(thirtyDaysAgo);
  const [to, setTo] = useState(() => localDateValue(new Date()));
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const params = { from, to, search: appliedSearch || undefined, page, pageSize: PAGE_SIZE };
  const report = useGetQtoneAdminContentViews(params, {
    query: { queryKey: getGetQtoneAdminContentViewsQueryKey(params), staleTime: 30_000, enabled: Boolean(from && to) },
  });
  const data = report.data;

  const applySearch = (event: React.FormEvent) => {
    event.preventDefault();
    setAppliedSearch(search.trim());
    setPage(1);
  };

  const exportReport = async () => {
    if (!data || exporting) return;
    setExporting(true);
    setExportError('');
    try {
      const rows: NonNullable<typeof data>['rows'] = [];
      const exportPages = Math.ceil(data.totalContent / EXPORT_PAGE_SIZE);
      for (let currentPage = 1; currentPage <= exportPages; currentPage += 1) {
        const pageData = await getQtoneAdminContentViews({
          from, to, search: appliedSearch || undefined, page: currentPage, pageSize: EXPORT_PAGE_SIZE,
        });
        rows.push(...pageData.rows);
      }
      downloadCsv(`qtone-content-views-${from}-to-${to}.csv`, [
        'Content', 'Creator', 'Handle', 'Type', 'Category', 'Playback starts', 'Qualified plays',
      ], rows.map(row => [
        row.title, row.creatorName, `@${row.creatorHandle}`, row.contentType, row.category, row.views, row.qualifiedViews,
      ]));
    } catch {
      setExportError('The report export failed. Retry once the connection is available.');
    } finally {
      setExporting(false);
    }
  };

  return <section className="admin-section admin-report-section" id="admin-content-reports" data-testid="admin-content-reports">
    <div className="admin-section-heading">
      <div><div className="eyebrow">CONTENT PERFORMANCE</div><h2>Views & qualified plays</h2><p>Only aggregated {brandName} playback data is shown. A qualified play follows the configured watch-time rules.</p></div>
      <button type="button" className="button button-outline small-button report-export" onClick={() => void exportReport()} disabled={!data || exporting || report.isFetching} data-testid="button-export-content-report">
        {exporting ? <LoaderCircle className="spin" size={15}/> : <Download size={15}/>} Export CSV
      </button>
    </div>
    <div className="report-kpis">
      <div className="report-kpi"><span><Eye size={15}/> Playback starts</span><strong>{data?.totalViews.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><CheckCircle2 size={15}/> Qualified plays</span><strong>{data?.qualifiedViews.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><FileVideo2 size={15}/> Published works</span><strong>{data?.totalContent.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><CalendarDays size={15}/> Report period</span><strong className="report-kpi-range">{reportDateRange(from, to)}</strong></div>
    </div>
    <form className="report-filters" onSubmit={applySearch}>
      <label className="report-search"><span>Search content or creator</span><div><Search size={15}/><input value={search} maxLength={100} onChange={event => setSearch(event.target.value)} placeholder="Title, creator name or handle" data-testid="input-content-report-search"/></div></label>
      <label className="field"><span>From</span><input type="date" required value={from} max={to} onChange={event => { setFrom(event.target.value); setPage(1); }} data-testid="input-content-report-from"/></label>
      <label className="field"><span>To</span><input type="date" required value={to} min={from} max={localDateValue(new Date())} onChange={event => { setTo(event.target.value); setPage(1); }} data-testid="input-content-report-to"/></label>
      <button type="submit" className="button button-gold report-apply" data-testid="button-search-content-report">Apply search</button>
    </form>
    {!from || !to ? <div className="report-state">Choose both dates to load the report.</div>
      : report.isLoading ? <div className="report-state"><LoaderCircle className="spin"/> Loading content performance…</div>
      : report.isError ? <div className="report-state report-error" role="alert">The content report could not be loaded. <button className="text-button" onClick={() => void report.refetch()}>Retry</button></div>
        : data?.rows.length ? <>
          <div className="report-table-wrap"><table className="report-table">
            <thead><tr><th>Content & creator</th><th>Type</th><th>Views in period</th><th>Qualified plays</th></tr></thead>
            <tbody>{data.rows.map(row => <tr key={row.contentId} data-testid={`row-content-report-${row.contentId}`}>
              <td><strong>{row.title}</strong><small>{row.creatorName} · @{row.creatorHandle}</small></td>
              <td><span className="report-type">{row.contentType.replaceAll('_', ' ')}</span><small>{row.category}</small></td>
              <td>{row.views.toLocaleString()}</td>
              <td><strong>{row.qualifiedViews.toLocaleString()}</strong></td>
            </tr>)}</tbody>
          </table></div>
          <PageControls page={data.page} totalPages={data.totalPages} setPage={setPage}/>
        </> : <div className="report-state"><BarChart3 size={19}/><strong>No published works match this report.</strong><span>Change the date range or search terms.</span></div>}
    {exportError && <p className="report-error" role="alert">{exportError}</p>}
    <p className="report-footnote"><ShieldCheck size={14}/> Views are reported from signed-in playback sessions. This report does not identify individual members or represent a payment amount.</p>
  </section>;
}

export function AdminUtilityPayments() {
  const [from, setFrom] = useState(thirtyDaysAgo);
  const [to, setTo] = useState(() => localDateValue(new Date()));
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'paid' | 'delivered' | 'failed' | 'pending' | 'review'>('all');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const params = { from, to, search: appliedSearch || undefined, status, page, pageSize: PAGE_SIZE };
  const report = useGetQtoneAdminUtilityReport(params, {
    query: { queryKey: getGetQtoneAdminUtilityReportQueryKey(params), staleTime: 15_000, enabled: Boolean(from && to) },
  });
  const data = report.data;
  const settlementReport = useGetQtoneUtilitySettlements({
    query: { queryKey: getGetQtoneUtilitySettlementsQueryKey(), staleTime: 15_000 },
  });
  const createSettlement = useCreateQtoneUtilitySettlement();
  const startSettlement = useStartQtoneUtilitySettlement();
  const refreshSettlement = useRefreshQtoneUtilitySettlement();
  const cancelSettlement = useCancelQtoneUtilitySettlement();
  const manualReconcile = useReconcileQtoneUtilityOrderManually();
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settlementActionError, setSettlementActionError] = useState('');
  const [startingSettlementId, setStartingSettlementId] = useState('');
  const [confirmPayerLast4, setConfirmPayerLast4] = useState('');
  const [confirmPayeeLast4, setConfirmPayeeLast4] = useState('');
  const [manualNotes, setManualNotes] = useState<Record<string, string>>({});
  const [manualReferences, setManualReferences] = useState<Record<string, string>>({});
  const [manualMessage, setManualMessage] = useState('');

  const applySearch = (event: React.FormEvent) => {
    event.preventDefault();
    setAppliedSearch(search.trim());
    setPage(1);
  };

  const prepareSettlement = async (event: React.FormEvent) => {
    event.preventDefault();
    setSettlementActionError('');
    try {
      await createSettlement.mutateAsync({ data: { amount: Number(settlementAmount) } });
      setSettlementAmount('');
      await settlementReport.refetch();
    } catch {
      setSettlementActionError('Could not reserve that amount. Check the available collection balance and try again.');
    }
  };

  const startReservedSettlement = async (event: React.FormEvent) => {
    event.preventDefault();
    setSettlementActionError('');
    try {
      await startSettlement.mutateAsync({
        settlementId: startingSettlementId,
        data: { confirmPayerLast4, confirmPayeeLast4 },
      });
      setStartingSettlementId('');
      setConfirmPayerLast4('');
      setConfirmPayeeLast4('');
      await settlementReport.refetch();
    } catch {
      setSettlementActionError('The transfer could not be started. Review the settlement status before taking any further action.');
    }
  };

  const refreshReservedSettlement = async (settlementId: string) => {
    setSettlementActionError('');
    try {
      await refreshSettlement.mutateAsync({ settlementId });
      await settlementReport.refetch();
    } catch {
      setSettlementActionError('Could not refresh this transfer. Do not start a second transfer.');
    }
  };

  const cancelReservedSettlement = async (settlementId: string) => {
    setSettlementActionError('');
    try {
      await cancelSettlement.mutateAsync({ settlementId });
      await settlementReport.refetch();
    } catch {
      setSettlementActionError('Only a draft that has not started can be cancelled.');
    }
  };

  const manuallyReconcileOrder = async (
    orderId: string,
    decision: 'payment_confirmed' | 'no_payment' | 'keep_review',
  ) => {
    setManualMessage('');
    const note = (manualNotes[orderId] ?? '').trim();
    const providerReference = (manualReferences[orderId] ?? '').trim();
    if (note.length < 5) { setManualMessage('Add a support note before saving a decision.'); return; }
    if (decision === 'payment_confirmed' && providerReference.length < 3) {
      setManualMessage('Enter the verified Mobile Money reference before confirming payment.');
      return;
    }
    if (decision === 'payment_confirmed' && !window.confirm('Confirm that provider evidence shows this payment was received? QTONE will start the existing utility delivery.')) return;
    try {
      await manualReconcile.mutateAsync({
        orderId,
        data: { decision, note, ...(providerReference ? { providerReference } : {}) },
      });
      await report.refetch();
      setManualMessage(`Order ${orderId.slice(0, 8).toUpperCase()} updated.`);
    } catch {
      setManualMessage('Could not save the support decision. Refresh the report and check the order again.');
    }
  };

  const exportReport = async () => {
    if (!data || exporting) return;
    setExporting(true);
    setExportError('');
    try {
      const rows: NonNullable<typeof data>['orders'] = [];
      const exportPages = Math.ceil(data.totalRows / EXPORT_PAGE_SIZE);
      for (let currentPage = 1; currentPage <= exportPages; currentPage += 1) {
        const pageData = await getQtoneAdminUtilityReport({
          from, to, search: appliedSearch || undefined, status, page: currentPage, pageSize: EXPORT_PAGE_SIZE,
        });
        rows.push(...pageData.orders);
      }
      downloadCsv(`qtone-utility-payments-${from}-to-${to}.csv`, [
        'Order ID', 'Service', 'Delivery provider', 'Amount', 'Currency', 'Order status', 'Payment status', 'Delivery status',
        'Collection provider', 'Provider-reported collected amount', 'Provider payment status', 'Collection confirmed',
        'Masked payer', 'Masked service account', 'Payment reference', 'Created at',
      ], rows.map(row => [
        row.id, row.serviceName, row.providerName, row.amount, row.currencyCode, row.status, row.paymentStatus,
        row.deliveryStatus, row.collectionProvider, row.collectedAmount, row.collectionProviderStatus,
        row.collectionConfirmed ? 'yes' : 'no', row.maskedPaymentPhone, row.maskedServiceAccount, row.paymentReference, row.createdAt,
      ]));
    } catch {
      setExportError('The payment export failed. Retry once the connection is available.');
    } finally {
      setExporting(false);
    }
  };

  return <section className="admin-section admin-report-section" id="admin-payment-reports" data-testid="admin-payment-reports">
    <div className="admin-section-heading">
      <div><div className="eyebrow">{brandName} SERVICE COLLECTIONS</div><h2>Utility payment report</h2><p>Rwanda orders, PlayPawa collection status and provider-reported amounts. Search and dates update the cards; status narrows the table and export. Payer and service-account numbers stay masked.</p></div>
      <button type="button" className="button button-outline small-button report-export" onClick={() => void exportReport()} disabled={!data || exporting || report.isFetching} data-testid="button-export-payment-report">
        {exporting ? <LoaderCircle className="spin" size={15}/> : <Download size={15}/>} Export CSV
      </button>
    </div>
    <div className="report-kpis payment-kpis">
      <div className="report-kpi"><span><CircleDollarSign size={15}/> Order amount paid (RWF)</span><strong>{data?.grossPaidRwf.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><CircleDollarSign size={15}/> Provider-confirmed collected (RWF)</span><strong>{data?.confirmedCollectedRwf.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><CheckCircle2 size={15}/> Paid orders</span><strong>{data?.paidOrders.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><ShieldCheck size={15}/> Delivered</span><strong>{data?.deliveredOrders.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><AlertCircle size={15}/> Failed</span><strong>{data?.failedOrders.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><Clock3 size={15}/> Pending</span><strong>{data?.pendingOrders.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><AlertCircle size={15}/> Needs review</span><strong>{data?.reviewOrders.toLocaleString() ?? '—'}</strong></div>
      <div className="report-kpi"><span><CalendarDays size={15}/> Orders in period</span><strong>{data?.totalOrders.toLocaleString() ?? '—'}</strong></div>
    </div>
    <form className="report-filters payment-report-filters" onSubmit={applySearch}>
      <label className="report-search"><span>Search orders</span><div><Search size={15}/><input value={search} maxLength={100} onChange={event => setSearch(event.target.value)} placeholder="Order, service, provider, reference" data-testid="input-payment-report-search"/></div></label>
      <label className="field"><span>From</span><input type="date" required value={from} max={to} onChange={event => { setFrom(event.target.value); setPage(1); }} data-testid="input-payment-report-from"/></label>
      <label className="field"><span>To</span><input type="date" required value={to} min={from} max={localDateValue(new Date())} onChange={event => { setTo(event.target.value); setPage(1); }} data-testid="input-payment-report-to"/></label>
      <label className="field"><span>Status</span><select value={status} onChange={event => { setStatus(event.target.value as typeof status); setPage(1); }} data-testid="select-payment-report-status"><option value="all">All orders</option><option value="paid">Paid</option><option value="delivered">Delivered</option><option value="pending">Pending</option><option value="review">Needs review</option><option value="failed">Failed</option></select></label>
      <button type="submit" className="button button-gold report-apply" data-testid="button-search-payment-report">Apply search</button>
    </form>
    {!from || !to ? <div className="report-state">Choose both dates to load the report.</div>
      : report.isLoading ? <div className="report-state"><LoaderCircle className="spin"/> Loading payment report…</div>
      : report.isError ? <div className="report-state report-error" role="alert">The payment report could not be loaded. <button className="text-button" onClick={() => void report.refetch()}>Retry</button></div>
        : data?.orders.length ? <>
          <div className="report-table-wrap"><table className="report-table payments-table">
            <thead><tr><th>Date & service</th><th>Requested</th><th>Collection</th><th>Payment / delivery</th><th>Customer</th><th>Reference</th><th>Support & manual check</th></tr></thead>
            <tbody>{data.orders.map(order => <tr key={order.id} data-testid={`row-payment-report-${order.id}`}>
              <td><strong>{new Date(order.createdAt).toLocaleString()}</strong><small>{order.serviceName} · {order.providerName}</small></td>
              <td><strong>{order.amount.toLocaleString()} {order.currencyCode}</strong></td>
              <td><strong>{order.collectedAmount == null ? '—' : `${order.collectedAmount.toLocaleString()} ${order.currencyCode}`}</strong><small>{order.collectionProvider} · {order.collectionProviderStatus ?? 'awaiting status'}{order.collectionConfirmed ? ' · confirmed' : ''}</small></td>
              <td><span className={`report-status report-status-${order.status}`}>{order.status.replaceAll('_', ' ')}</span><small>Payment {order.paymentStatus} · delivery {order.deliveryStatus}</small></td>
              <td><span>{order.maskedPaymentPhone}</span><small>Service account {order.maskedServiceAccount}</small></td>
              <td>{order.paymentReference ?? '—'}{order.collectionTransactionReference && <small>{order.collectionTransactionReference}</small>}{order.transfers?.map((transfer, index) =>
                <small key={transfer.id ?? index}>Credit {transfer.id ?? 'unconfirmed'} · {transfer.transactionId ?? 'awaiting reference'} · {transfer.state}</small>
              )}</td>
              <td className="utility-support-cell">
                {order.supportClaimStatus === 'open' && <div className="utility-customer-claim">
                  <strong>Customer claim</strong>
                  <p>{order.supportClaimNote || 'No details entered.'}</p>
                  {order.supportClaimReference && <small>Customer reference: {order.supportClaimReference}</small>}
                </div>}
                {order.adminSupportNote && <small>Last admin note: {order.adminSupportNote}</small>}
                {['payment_pending', 'payment_failed'].includes(order.status) && order.paymentStatus !== 'succeeded' && <details>
                  <summary>Review / set manually</summary>
                  <label><span>Admin support note</span><textarea value={manualNotes[order.id] ?? ''} maxLength={500} onChange={event => setManualNotes({ ...manualNotes, [order.id]: event.target.value })} placeholder="What evidence did you check?"/></label>
                  <label><span>Verified provider reference</span><input value={manualReferences[order.id] ?? ''} maxLength={120} onChange={event => setManualReferences({ ...manualReferences, [order.id]: event.target.value })} placeholder="Required to confirm payment"/></label>
                  <div className="utility-manual-actions">
                    <button type="button" disabled={manualReconcile.isPending} onClick={() => void manuallyReconcileOrder(order.id, 'payment_confirmed')}>Confirm paid & deliver</button>
                    <button type="button" disabled={manualReconcile.isPending} onClick={() => void manuallyReconcileOrder(order.id, 'no_payment')}>Confirm no debit</button>
                    {order.status === 'payment_pending' && <button type="button" disabled={manualReconcile.isPending} onClick={() => void manuallyReconcileOrder(order.id, 'keep_review')}>Keep checking</button>}
                  </div>
                </details>}
              </td>
            </tr>)}</tbody>
          </table></div>
          <PageControls page={data.page} totalPages={data.totalPages} setPage={setPage}/>
        </> : <div className="report-state"><CircleDollarSign size={19}/><strong>No utility orders match these filters.</strong><span>Adjust the date range, status or search terms.</span></div>}
    {exportError && <p className="report-error" role="alert">{exportError}</p>}
    {manualMessage && <p className="report-footnote" role="status">{manualMessage}</p>}
    <p className="report-footnote"><ShieldCheck size={14}/> This report reflects {brandName} utility orders only. A successful payment does not confirm a creator payout or wallet settlement.</p>
    <section className="utility-settlement-panel" aria-labelledby="utility-settlement-heading" data-testid="utility-settlement-panel">
      <div className="admin-section-heading">
        <div><div className="eyebrow">ADMIN SETTLEMENTS</div><h3 id="utility-settlement-heading">Utility collections settlement</h3>
          <p>Drafts reserve confirmed collections. Starting a transfer sends a BeSoft mobile-money debit prompt to the configured payer and credits {brandName}’s settlement number; it does not withdraw from PlayPawa.</p>
        </div>
      </div>
      {settlementReport.isError ? <div className="report-state report-error" role="alert">Settlement totals could not be loaded. <button className="text-button" onClick={() => void settlementReport.refetch()}>Retry</button></div>
        : settlementReport.isLoading ? <div className="report-state"><LoaderCircle className="spin"/> Loading settlement totals…</div>
          : settlementReport.data && <>
            <div className="report-kpis settlement-kpis">
              <div className="report-kpi"><span><CircleDollarSign size={15}/> Legacy collections eligible for manual transfer</span><strong>{settlementReport.data.confirmedCollectedRwf.toLocaleString()} RWF</strong><small>New debit-and-credit purchases already route funds to the configured business account and are excluded to prevent a second transfer.</small></div>
              <div className="report-kpi"><span><CheckCircle2 size={15}/> Paid out</span><strong>{settlementReport.data.paidOutRwf.toLocaleString()} RWF</strong></div>
              <div className="report-kpi"><span><Clock3 size={15}/> Reserved</span><strong>{settlementReport.data.reservedRwf.toLocaleString()} RWF</strong></div>
              <div className="report-kpi"><span><ShieldCheck size={15}/> Available for draft</span><strong>{settlementReport.data.availableRwf.toLocaleString()} RWF</strong></div>
            </div>
            <div className="settlement-route-note">
              <span>Funding number <strong>{settlementReport.data.maskedPayerPhone}</strong></span>
              <span>Recipient number <strong>{settlementReport.data.maskedPayeePhone}</strong></span>
              <span>Gross collections are not net profit; account for eFashe service costs and any provider fees.</span>
            </div>
            {!settlementReport.data.canRequestSettlement && (settlementReport.data.maskedPayerPhone === 'not configured' || settlementReport.data.maskedPayeePhone === 'not configured')
              && <p className="report-error" role="status">Settlement is not configured. Add a valid Rwanda recipient in Replit Secrets and confirm the BeSoft Rwanda collection and disbursement routes before preparing a transfer.</p>}
            <form className="settlement-create-form" onSubmit={prepareSettlement}>
              <label className="field"><span>Amount to reserve (RWF)</span><input type="number" min="1" step="1" max={settlementReport.data.availableRwf} value={settlementAmount} onChange={event => setSettlementAmount(event.target.value)} required data-testid="input-utility-settlement-amount"/></label>
              <button type="submit" className="button button-gold" disabled={!settlementReport.data.canRequestSettlement || createSettlement.isPending || !settlementAmount} data-testid="button-prepare-utility-settlement">
                {createSettlement.isPending ? <LoaderCircle className="spin" size={15}/> : <CircleDollarSign size={15}/>} Prepare transfer
              </button>
            </form>
            {settlementActionError && <p className="report-error" role="alert">{settlementActionError}</p>}
            <div className="report-table-wrap">
              <table className="report-table settlement-table">
                <thead><tr><th>Requested</th><th>Amount</th><th>Numbers</th><th>Status</th><th>BeSoft reference</th><th>Action</th></tr></thead>
                <tbody>{settlementReport.data.settlements.map(settlement => <tr key={settlement.id} data-testid={`row-utility-settlement-${settlement.id}`}>
                  <td><strong>{new Date(settlement.requestedAt).toLocaleString()}</strong></td>
                  <td><strong>{settlement.amount.toLocaleString()} {settlement.currencyCode}</strong></td>
                  <td><small>From {settlement.maskedPayerPhone}</small><small>To {settlement.maskedPayeePhone}</small></td>
                  <td><span className={`report-status report-status-${settlement.status}`}>{settlement.status.replaceAll('_', ' ')}</span><small>{settlement.providerStatus ?? settlement.failureCode ?? 'awaiting transfer'}</small></td>
                  <td>{settlement.providerTransactionId ?? '—'}</td>
                  <td className="settlement-actions">
                    {settlement.status === 'requested' && <>
                      <button type="button" className="button button-outline small-button" onClick={() => { setStartingSettlementId(settlement.id); setSettlementActionError(''); }} data-testid={`button-start-utility-settlement-${settlement.id}`}>Start transfer</button>
                      <button type="button" className="text-button" disabled={cancelSettlement.isPending} onClick={() => void cancelReservedSettlement(settlement.id)} data-testid={`button-cancel-utility-settlement-${settlement.id}`}><XCircle size={14}/> Cancel draft</button>
                    </>}
                    {['awaiting_debit', 'processing', 'review'].includes(settlement.status) && settlement.providerTransactionId && <button type="button" className="button button-outline small-button" disabled={refreshSettlement.isPending} onClick={() => void refreshReservedSettlement(settlement.id)} data-testid={`button-refresh-utility-settlement-${settlement.id}`}><RefreshCw size={14}/> Refresh</button>}
                    {(settlement.status === 'starting' || (settlement.status === 'review' && !settlement.providerTransactionId)) && <small>Check with BeSoft; do not retry this transfer.</small>}
                  </td>
                </tr>)}</tbody>
              </table>
            </div>
            {!settlementReport.data.settlements.length && <div className="report-state">No utility settlements have been prepared.</div>}
            {startingSettlementId && <form className="settlement-confirmation" onSubmit={startReservedSettlement} data-testid="form-confirm-utility-settlement">
              <strong>Confirm before starting</strong>
              <p>BeSoft will request a debit from {settlementReport.data.maskedPayerPhone} and credit {settlementReport.data.maskedPayeePhone}. Check the amount and numbers carefully. This transfer is not a withdrawal from PlayPawa.</p>
              <div className="settlement-confirm-fields">
                <label className="field"><span>Last four digits of funding number</span><input inputMode="numeric" autoComplete="off" maxLength={4} pattern="[0-9]{4}" value={confirmPayerLast4} onChange={event => setConfirmPayerLast4(event.target.value.replace(/\D/g, '').slice(0, 4))} required data-testid="input-utility-settlement-payer-last4"/></label>
                <label className="field"><span>Last four digits of recipient number</span><input inputMode="numeric" autoComplete="off" maxLength={4} pattern="[0-9]{4}" value={confirmPayeeLast4} onChange={event => setConfirmPayeeLast4(event.target.value.replace(/\D/g, '').slice(0, 4))} required data-testid="input-utility-settlement-payee-last4"/></label>
              </div>
              <div className="settlement-confirm-actions">
                <button type="submit" className="button button-gold" disabled={startSettlement.isPending || confirmPayerLast4.length !== 4 || confirmPayeeLast4.length !== 4} data-testid="button-confirm-start-utility-settlement">
                  {startSettlement.isPending ? <LoaderCircle className="spin" size={15}/> : <RefreshCw size={15}/>} Confirm debit and credit
                </button>
                <button type="button" className="button button-outline small-button" onClick={() => { setStartingSettlementId(''); setConfirmPayerLast4(''); setConfirmPayeeLast4(''); }}>Close</button>
              </div>
            </form>}
          </>}
    </section>
  </section>;
}
