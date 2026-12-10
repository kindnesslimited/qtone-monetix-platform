import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useRetryQtoneUtilityDelivery, useGetQtoneUtilityReceiptMessage,
  getGetQtoneUtilityOrderQueryKey, getGetQtoneUtilityReceiptMessageQueryKey,
} from '@workspace/api-client-react';
import type { QtoneUtilityOrderResponse } from '@workspace/api-client-react';
import { fetchUtilityReceiptPdf } from './utility-receipt-pdf';

function errorMessage(error: unknown, fallback: string) {
  const message = (error as { data?: { error?: unknown } } | null)?.data?.error;
  return typeof message === 'string' && message.length < 300 ? message : fallback;
}

export function UtilityOrderActions({ order }: { order: QtoneUtilityOrderResponse }) {
  const client = useQueryClient();
  const retry = useRetryQtoneUtilityDelivery();
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfError, setPdfError] = useState('');
  const [pdfPending, setPdfPending] = useState(false);
  const delivered = order.status === 'delivered' && order.paymentStatus === 'succeeded' &&
    order.deliveryStatus === 'succeeded';
  const whatsappReceiptMessage = order.receiptWhatsappStatus === 'accepted'
    ? 'WhatsApp accepted the PDF receipt for delivery.'
    : order.receiptWhatsappStatus === 'not_sent'
      ? 'WhatsApp PDF delivery is unavailable for this order; the receipt is available to download here.'
    : order.receiptWhatsappStatus === 'failed'
      ? 'WhatsApp could not accept the PDF receipt. No receipt SMS or link was sent; download the PDF here.'
      : order.receiptWhatsappStatus === 'unknown'
        ? 'WhatsApp could not confirm the PDF send. No receipt SMS or link was sent; download the PDF here.'
        : order.receiptWhatsappStatus === 'failed_pdf'
          ? 'Preparing the PDF for WhatsApp delivery.'
          : order.receiptWhatsappStatus === 'sending'
            ? 'Sending the PDF receipt to the payment number on WhatsApp.'
            : 'WhatsApp PDF delivery could not be started; download the receipt here.';
  const receipt = useGetQtoneUtilityReceiptMessage(order.id, {
    query: {
      queryKey: getGetQtoneUtilityReceiptMessageQueryKey(order.id), enabled: delivered, retry: false,
    },
  });
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);
  const canRetry = order.paymentStatus === 'succeeded' &&
    ['fulfilling', 'delivery_failed'].includes(order.status);
  const retryDelivery = () => {
    setNotice('');
    retry.mutate({ orderId: order.id }, {
      onSuccess: updated => {
        client.setQueryData(getGetQtoneUtilityOrderQueryKey(order.id), updated);
        setNotice(updated.status === 'delivered'
          ? 'Your service is confirmed delivered.'
          : 'Delivery status checked. No additional payment was requested.');
      },
      onError: error => setNotice(errorMessage(error,
        'The service network is unavailable. Please retry delivery later; do not pay again.')),
    });
  };
  const copyReceipt = async () => {
    if (!receipt.data) return;
    try {
      await navigator.clipboard.writeText(receipt.data.fullMessage);
      setNotice('Receipt copied.');
    } catch {
      setNotice('Select the receipt text below to copy it, or save a receipt file.');
    }
  };
  const preparePdf = async () => {
    setPdfPending(true);
    setPdfError('');
    try {
      setPdfUrl(URL.createObjectURL(await fetchUtilityReceiptPdf(order.id)));
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : 'The receipt PDF could not be prepared. Try again.');
    } finally {
      setPdfPending(false);
    }
  };
  return <div>
    {canRetry && <div className="ut-alert">
      <div className="ut-row"><button type="button" className="ut-btn"
        disabled={retry.isPending} onClick={retryDelivery}>{retry.isPending ? 'Checking delivery…' : 'Retry delivery'}</button></div>
      <small>Checks your existing paid service request. No extra payment.</small>
    </div>}
    {delivered && <section className="ut-alert" aria-label="Automatic receipt">
      <strong>Service delivered. Your PDF receipt is available.</strong>
      <p role="status"><small>{order.market === 'monetix'
        ? `${whatsappReceiptMessage} You can also download it here.`
        : 'Download or view the PDF receipt here.'}</small></p>
      <div className="ut-row">
        {!pdfUrl && <button type="button" className="ut-btn alt" disabled={pdfPending} onClick={() => void preparePdf()}>
          {pdfPending ? 'Preparing PDF…' : 'Prepare PDF receipt'}
        </button>}
        {pdfUrl && <a className="ut-btn alt" href={pdfUrl} download={`${order.market === 'monetix' ? 'MONETIX' : 'QTONE'}-utility-receipt-${order.id}.pdf`}>Download PDF receipt</a>}
        <button type="button" className="ut-btn alt" onClick={() => setReceiptOpen(open => !open)}
          aria-expanded={receiptOpen}>{receiptOpen ? 'Hide receipt details' : 'View receipt details'}</button>
      </div>
      {pdfError && <p className="ut-alert bad" role="alert">{pdfError}</p>}
    </section>}
    {receiptOpen && delivered && <section aria-label="Receipt message" className="ut-alert">
      <h3>Your receipt</h3>
      {receipt.isLoading && <p>Loading receipt…</p>}
      {receipt.isError && <><p role="alert">{errorMessage(receipt.error, 'Receipt unavailable. Please try again.')}</p>
        <button type="button" className="ut-btn alt" disabled={receipt.isFetching} onClick={() => void receipt.refetch()}>Load receipt again</button></>}
      {receipt.data && <>
        <label className="ut-field"><span>Confirmed service receipt</span>
          <textarea readOnly rows={5} value={receipt.data.fullMessage}
            style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', color: 'inherit', background: 'transparent', padding: 10, borderRadius: 8 }}/>
        </label>
        <div className="ut-row">
          <button type="button" className="ut-btn" onClick={() => void copyReceipt()}>Copy receipt</button>
        </div>
      </>}
    </section>}
    {notice && <p role="status" className="ut-alert">{notice}</p>}
  </div>;
}
