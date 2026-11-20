import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useRefreshQtoneElectricityInvoice, getGetQtoneUtilityOrderQueryKey, getGetQtoneUtilityPurchasesQueryKey,
  type QtoneUtilityOrderResponse,
} from '@workspace/api-client-react';
export function UtilityElectricityInvoice({ order }: { order: QtoneUtilityOrderResponse }) {
  const refresh = useRefreshQtoneElectricityInvoice();
  const qc = useQueryClient();
  const [notice, setNotice] = useState('');
  const invoice = order.receipt?.ebmInvoice;
  return <section className="ut-alert" aria-label="Electricity EBM invoice" data-testid="electricity-ebm-invoice">
    <strong>eFashe EBM invoice</strong>
    {invoice ? <dl className="ut-details" style={{ overflowWrap: 'anywhere' }}>
      {invoice.invoiceNumber && <><dt>Invoice</dt><dd>{invoice.invoiceNumber}</dd></>}
      {invoice.tin && <><dt>TIN</dt><dd>{invoice.tin}</dd></>}
      {invoice.issuedAt && <><dt>Issued</dt><dd>{invoice.issuedAt}</dd></>}
      {invoice.sdcId && <><dt>SDC ID</dt><dd>{invoice.sdcId}</dd></>}
      {invoice.mrc && <><dt>MRC</dt><dd>{invoice.mrc}</dd></>}
      {invoice.signature && <><dt>Signature</dt><dd>{invoice.signature}</dd></>}
      {invoice.verificationUrl && <><dt>Verification</dt><dd><a href={invoice.verificationUrl} target="_blank" rel="noopener noreferrer">Open supplier invoice</a></dd></>}
    </dl> : <p>{order.receipt?.ebmCheckedAt ? 'No EBM invoice was returned by eFashe. Your token and supplier receipt remain available.' : 'EBM invoice not checked yet.'}</p>}
    {order.receipt?.ebmCheckedAt && <small>Last checked: {new Date(order.receipt.ebmCheckedAt).toLocaleString()}</small>}
    <div><button type="button" className="ut-btn alt" disabled={refresh.isPending} data-testid="button-check-ebm-invoice"
      onClick={async () => {
        setNotice('');
        try {
          const result = await refresh.mutateAsync({ orderId: order.id });
          qc.setQueryData(getGetQtoneUtilityOrderQueryKey(order.id), result);
          void qc.invalidateQueries({ queryKey: getGetQtoneUtilityPurchasesQueryKey() });
          setNotice(result.receipt?.ebmInvoice ? 'Supplier EBM details updated. Prepare a new PDF to include them.' : 'eFashe has not provided an EBM invoice for this purchase.');
        } catch { setNotice('Invoice check unavailable. Your payment, token and receipt have not changed.'); }
      }}>{refresh.isPending ? 'Checking…' : 'Check EBM invoice'}</button></div>
    {notice && <p role="status">{notice}</p>}
  </section>;
}
