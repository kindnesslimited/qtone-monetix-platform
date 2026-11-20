import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useRetryQtoneUtilityDelivery, useGetQtoneUtilityReceiptMessage,
  getGetQtoneUtilityOrderQueryKey, getGetQtoneUtilityReceiptMessageQueryKey,
  useSendQtoneUtilityReceiptSms,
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
  const sendSms = useSendQtoneUtilityReceiptSms({ mutation: { retry: false } });
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfError, setPdfError] = useState('');
  const [pdfPending, setPdfPending] = useState(false);
  const delivered = order.status === 'delivered' && order.paymentStatus === 'succeeded' &&
    order.deliveryStatus === 'succeeded';
  const receipt = useGetQtoneUtilityReceiptMessage(order.id, {
    query: {
      queryKey: getGetQtoneUtilityReceiptMessageQueryKey(order.id), enabled: delivered, retry: false,
      refetchInterval: current => {
        const data = current.state.data;
        return data && ((data.smsAvailable && ['not_requested', 'sending'].includes(data.smsStatus)) ||
          (data.smsStatus === 'failed' && data.unavailableReason?.includes('one minute'))) ? 3000 : false;
      },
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
      <p role="status"><small>{receipt.data?.statusMessage ?? 'Preparing the automatic receipt SMS…'}</small></p>
      {receipt.data?.unavailableReason && <p><small>{receipt.data.unavailableReason}</small></p>}
      <div className="ut-row">
        {!pdfUrl && <button type="button" className="ut-btn alt" disabled={pdfPending} onClick={() => void preparePdf()}>
          {pdfPending ? 'Preparing PDF…' : 'Prepare PDF receipt'}
        </button>}
        {pdfUrl && <a className="ut-btn alt" href={pdfUrl} download={`QTONE-utility-receipt-${order.id}.pdf`}>Download PDF receipt</a>}
        <button type="button" className="ut-btn alt" onClick={() => setReceiptOpen(open => !open)}
          aria-expanded={receiptOpen}>{receiptOpen ? 'Hide receipt details' : 'View receipt details'}</button>
      </div>
      {pdfError && <p className="ut-alert bad" role="alert">{pdfError}</p>}
      {receipt.data?.smsStatus === 'failed' && receipt.data.smsAvailable &&
        <button type="button" className="ut-btn alt" disabled={sendSms.isPending}
          onClick={() => sendSms.mutate({ orderId: order.id }, {
            onSuccess: result => {
              client.setQueryData(getGetQtoneUtilityReceiptMessageQueryKey(order.id), result);
              setNotice(result.statusMessage);
            },
            onError: () => {
              setNotice('The SMS could not be confirmed. Check the receipt status before trying again.');
              void client.invalidateQueries({ queryKey: getGetQtoneUtilityReceiptMessageQueryKey(order.id) });
            },
          })}>{sendSms.isPending ? 'Retrying SMS…' : 'Retry failed SMS'}</button>}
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
        {receipt.data.smsMessage && <p><small>{receipt.data.smsCharacters}/160 SMS characters. Receipt details are preserved in full.</small></p>}
        <div className="ut-row">
          <button type="button" className="ut-btn" onClick={() => void copyReceipt()}>Copy receipt</button>
        </div>
        <p><small>Sender: {receipt.data.senderId} · {receipt.data.provider === 'galaxy' ? 'Galaxy' : 'Swiftcome'}. Sends to the Mobile Money number used for this purchase.</small></p>
        <p role="status"><small>{receipt.data.statusMessage}</small></p>
        {receipt.data.unavailableReason && <p role="status"><small>{receipt.data.unavailableReason}</small></p>}
      </>}
    </section>}
    {notice && <p role="status" className="ut-alert">{notice}</p>}
  </div>;
}
