import { brandText } from '@/lib/platform-brand';
import { useEffect, useRef } from "react";
import { Link } from "wouter";
import {
  getGetMonetixPaypalConfigQueryKey, useGetMonetixPaypalConfig,
  useCreateMonetixPaypalCheckout, useConfirmMonetixPaypalCheckout,
} from "@workspace/api-client-react";

function paymentErrorRaw(error: unknown) {
  return (error as { data?: { error?: string } })?.data?.error
    ?? "Payment could not be confirmed. Please check again; do not pay twice.";
}
export function usePaypalConfig() {
  return useGetMonetixPaypalConfig({ query: {
    queryKey: getGetMonetixPaypalConfigQueryKey(), staleTime: 30_000, refetchInterval: 30_000,
  } });
}
export function PaypalAccessOption({ disabled = false, onPending }: { disabled?: boolean; onPending?: (pending: boolean) => void }) {
  const config = usePaypalConfig();
  const checkout = useCreateMonetixPaypalCheckout();
  useEffect(() => { onPending?.(checkout.isPending || checkout.data?.status === "pending"); }, [checkout.isPending, checkout.data?.status, onPending]);
  useEffect(() => {
    if (checkout.data?.status === "paid") window.dispatchEvent(new Event("qtone:access-updated"));
  }, [checkout.data]);
  if (!config.data?.available) return null;
  function pay() {
    checkout.mutate(undefined, { onSuccess: result => {
      if (!result.checkoutUrl) return;
      const url = new URL(result.checkoutUrl);
      if (url.protocol !== "https:" || url.hostname !== "www.paypal.com") return;
      try {
        if (window.top && window.top.location.origin === window.location.origin) {
          window.top.location.assign(url.href);
          return;
        }
      } catch { /* Cross-origin preview: navigate the current frame. */ }
      window.location.assign(url.href);
    } });
  }
  return <div className="field">
    <button className="button button-outline" disabled={disabled || checkout.isPending} onClick={pay} data-testid="button-paypal-approve">
      {checkout.isPending ? "Opening PayPal…" : `Pay with PayPal · ${new Intl.NumberFormat("en", { style: "currency", currency: config.data.currency }).format(config.data.amountMinor / 100)}`}
    </button>
    {checkout.isError && <p role="alert">{paymentError(checkout.error)}</p>}
    {checkout.data?.status === "pending" && !checkout.data.checkoutUrl && <p>Check your existing payment before paying again.</p>}
  </div>;
}

export function PaypalReturn({ orderId, signedIn }: { orderId: string; signedIn: boolean }) {
  const confirm = useConfirmMonetixPaypalCheckout();
  const started = useRef(false);
  const validId = /^[A-Z0-9]{8,32}$/.test(orderId);
  const paid = confirm.data?.status === "paid" && !!confirm.data.accessExpiresAt
    && Date.parse(confirm.data.accessExpiresAt) > Date.now();
  useEffect(() => {
    if (signedIn && validId && !started.current) {
      started.current = true;
      confirm.mutate({ orderId });
    }
  }, [signedIn, validId, orderId, confirm.mutate]);
  useEffect(() => {
    if (paid) window.dispatchEvent(new Event("qtone:access-updated"));
  }, [paid]);
  if (!validId) return <p role="alert">Invalid PayPal payment reference.</p>;
  return <div className="field" data-testid="paypal-return">
    {paid ? <>
      <p>Your PayPal payment is confirmed. Your 30-day access is active.</p>
      <Link href="/" className="button button-gold">Keep watching</Link>
    </> : <>
      <p>{confirm.isPending ? "Confirming your PayPal payment…" : "Check your PayPal payment. Do not pay again."}</p>
      {confirm.isError && <p role="alert">{paymentError(confirm.error)}</p>}
      {confirm.data?.status === "refunded" && <p>This payment was refunded. Access has ended.</p>}
      <button className="button button-outline" disabled={confirm.isPending} onClick={() => confirm.mutate({ orderId })} data-testid="button-paypal-confirm">Check payment</button>
    </>}
  </div>;
}

const paymentError = (...args: Parameters<typeof paymentErrorRaw>): string => brandText(paymentErrorRaw(...args));
