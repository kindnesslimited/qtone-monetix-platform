// Navigate only to an allowlisted PayPal approval page. Returns false if refused.
export function isPaypalApprovalUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'www.paypal.com';
  } catch { return false; }
}

export function redirectToPaypal(url: string | null | undefined): boolean {
  if (!isPaypalApprovalUrl(url)) return false;
  let target: Window = window;
  try {
    if (window.top && window.top !== window && window.top.location.origin === window.location.origin) target = window.top;
  } catch { target = window; }
  target.location.assign(url);
  return true;
}

export const usd = (minor: number) => `US$${(minor / 100).toFixed(2)}`;
