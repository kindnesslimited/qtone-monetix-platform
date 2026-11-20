import { useEffect, useState, type ReactNode } from 'react';

export function CompactUtilityReceipt({ receiptId }: { receiptId: string }) {
  let orderId = '';
  const token = window.location.hash.slice(1);
  try {
    if (!/^[A-Za-z0-9_-]{22}$/.test(receiptId) || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) throw new Error();
    const bytes = atob(receiptId.replaceAll('-', '+').replaceAll('_', '/') + '==');
    if (bytes.length !== 16) throw new Error();
    const hex = [...bytes].map(byte => byte.charCodeAt(0).toString(16).padStart(2, '0')).join('');
    orderId = `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  } catch { return <section className="ut"><h1>Receipt link unavailable</h1><p>Open your original SMS link, or sign in and select My purchases in Utilities.</p></section>; }
  return <SharedUtilityReceiptDownload orderId={orderId} receiptToken={token}/>;
}
export function SharedUtilityReceiptEntry({ children }: { children: ReactNode }) {
  const orderId = new URLSearchParams(window.location.search).get('orderId') ?? '';
  const token = new URLSearchParams(window.location.hash.slice(1)).get('receiptToken') ?? '';
  return /^[a-f0-9-]{36}$/i.test(orderId) && /^[A-Za-z0-9_-]{40,60}$/.test(token)
    ? <SharedUtilityReceiptDownload orderId={orderId} receiptToken={token}/> : <>{children}</>;
}

export async function fetchUtilityReceiptPdf(orderId: string, receiptToken?: string): Promise<Blob> {
  const response = await fetch(`/api/qtone/utilities/orders/${encodeURIComponent(orderId)}/receipt.pdf`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/pdf' },
    body: JSON.stringify(receiptToken ? { receiptToken } : {}),
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/pdf')) {
    throw new Error('The PDF receipt is not available yet. Check that payment and delivery are confirmed, then try again.');
  }
  return response.blob();
}

export function SharedUtilityReceiptDownload({ orderId, receiptToken }: { orderId: string; receiptToken: string }) {
  const [downloadUrl, setDownloadUrl] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const cleanUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(window.history.state, '', cleanUrl);
    let cancelled = false;
    let objectUrl = '';
    setDownloadUrl('');
    setError('');
    void fetchUtilityReceiptPdf(orderId, receiptToken).then(pdf => {
      if (cancelled) return;
      objectUrl = URL.createObjectURL(pdf);
      setDownloadUrl(objectUrl);
    }).catch(cause => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'The PDF receipt could not be loaded.');
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attempt, orderId, receiptToken]);

  return <main className="ut" data-testid="shared-utility-receipt">
    <section className="ut-card">
      <div className="eyebrow">QTONE · SECURE SERVICE RECEIPT</div>
      <h1>Your receipt</h1>
      <p>The receipt is prepared only after payment and service delivery are confirmed.</p>
      {!downloadUrl && !error && <p role="status">Preparing your PDF receipt…</p>}
      {error && <div className="ut-alert bad" role="alert">
        <p>{error}</p>
        <button className="ut-btn alt" type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button>
      </div>}
      {downloadUrl && <a className="ut-btn" href={downloadUrl} download={`QTONE-utility-receipt-${orderId}.pdf`}>
        Download PDF receipt
      </a>}
      <p><small>Keep your receipt and service token in a safe place.</small></p>
    </section>
  </main>;
}
