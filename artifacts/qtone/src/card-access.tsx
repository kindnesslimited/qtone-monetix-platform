import { brandText } from '@/lib/platform-brand';
import { useEffect, useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import {
  useCreateMonetixCardCheckout, useGetMonetixCardCheckout,
  useGetMonetixCardConfig, useGetQtoneCurrentUser,
  getGetMonetixCardConfigQueryKey, getGetMonetixCardCheckoutQueryKey, getGetQtoneCurrentUserQueryKey,
  useUpdateQtoneMemberCountry,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { QTONE_COUNTRIES, flagForCountry } from "@/lib/country-options";
import { PaypalReturn, PaypalAccessOption } from "./paypal-access";
import { MonetixMobileAccessOption } from "./mobile-access";

function errorMessageRaw(error: unknown) {
  const body = (error as { data?: { error?: string } })?.data;
  return body?.error || "Payment could not be checked. Please retry; do not pay again.";
}

export function MonetixCardOption() {
  return <Link href="/access" className="button button-gold" data-testid="button-monetix-card-option">Choose payment</Link>;
}

export function MonetixCardAccessPage({ accessActive, accessChecking, trialDays }: { accessActive: boolean; accessChecking: boolean; trialDays?: number }) {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const sessionId = params.get("checkout") ?? "";
  const paypalOrderId = params.get("paypal") === "1" ? params.get("token") ?? "" : "";
  const cancelled = params.get("cancelled") === "1";
  const user = useGetQtoneCurrentUser();
  const queryClient = useQueryClient();
  const [country, setCountry] = useState("");
  const [mobilePending, setMobilePending] = useState(false);
  const [paypalPending, setPaypalPending] = useState(false);
  const saveCountry = useUpdateQtoneMemberCountry();
  const config = useGetMonetixCardConfig({ query: { queryKey: getGetMonetixCardConfigQueryKey(), staleTime: 30_000, refetchInterval: 30_000 } });
  const checkout = useCreateMonetixCardCheckout();
  const check = useGetMonetixCardCheckout(sessionId, { query: {
    queryKey: getGetMonetixCardCheckoutQueryKey(sessionId),
    enabled: !!sessionId && !!user.data?.signedIn,
    retry: false,
    refetchInterval: query => query.state.data?.status === "pending" ? 3000 : false,
  } });
  const data = sessionId ? check.data : checkout.data;
  const verifiedPayment = data?.status === "paid" && !!data.accessExpiresAt && Date.parse(data.accessExpiresAt) > Date.now();
  const paid = accessActive || (!!sessionId && verifiedPayment);
  const notified = useRef(false);
  useEffect(() => {
    if (verifiedPayment && !notified.current) {
      notified.current = true;
      window.dispatchEvent(new Event("qtone:access-updated"));
    }
  }, [verifiedPayment]);
  function pay() {
    checkout.mutate(undefined, { onSuccess: result => {
      if (!result.checkoutUrl) return;
      const target = new URL(result.checkoutUrl);
      if (target.protocol !== "https:" || target.hostname !== "checkout.stripe.com") return;
      // Hosted card approval must not be trapped inside the app's hosting frame.
      try {
        if (window.top && window.top.location.origin === window.location.origin) {
          window.top.location.assign(target.href);
          return;
        }
      } catch { /* Use the current window if the parent has another origin. */ }
      window.location.assign(target.href);
    } });
  }
  if (user.isLoading || accessChecking) return <section className="form-panel"><p>Checking your access…</p><button className="text-button" onClick={() => window.dispatchEvent(new Event("qtone:access-updated"))}>Check again</button></section>;
  return <section className="form-panel card-access-page" data-testid="monetix-card-access">
    <div className="eyebrow">MONETIX · 30-DAY ACCESS</div>
    <h1>{paid ? "Your access is active." : "Choose payment. Enjoy 30 days."}</h1>
    {paid ? <>
      <p>{trialDays ? `${trialDays} ${trialDays === 1 ? "day" : "days"} remaining. No payment required. No automatic charge.` : data?.accessExpiresAt ? `Valid until ${new Date(data.accessExpiresAt).toLocaleString()}.` : "Your 30-day access is active."}</p>
      <Link href="/" className="button button-gold" data-testid="button-card-continue">Keep watching</Link>
    </> : !user.data?.signedIn ? <>
      <p>Sign in to see your available payment methods.</p>
      <Link href="/sign-in" className="button button-gold">Sign in to continue</Link>
    </> : paypalOrderId ? <PaypalReturn orderId={paypalOrderId} signedIn={!!user.data?.signedIn} /> : sessionId ? <>
      {check.isLoading && <p>Checking your payment…</p>}
      {check.isError && <p role="alert">{errorMessage(check.error)}</p>}
      {check.data?.status === "pending" && <p>Waiting for payment confirmation. Do not pay again.</p>}
      {check.data?.status === "refunded" && <p>This payment was refunded. Access has ended.</p>}
      {(check.data?.status === "expired" || (check.data?.status === "paid" && !paid)) && <p>Your access or checkout has expired.</p>}
      <button className="button button-outline" disabled={check.isFetching} onClick={() => check.refetch()} data-testid="button-card-check-payment">Check payment</button>
      {(check.data?.status === "expired" || check.data?.status === "refunded" || (check.data?.status === "paid" && !paid)) && <Link href="/access" className="button button-gold">Renew access</Link>}
    </> : <>
      <p>One-time payment. No automatic renewal.</p>
      {cancelled && <p>Checkout cancelled. Check your payment before trying again.</p>}
      {checkout.isError && <p role="alert">{errorMessage(checkout.error)}</p>}
      {data?.status === "pending" && !data.checkoutUrl && <p>Payment is being verified. Do not pay again.</p>}
      {!user.data.countryCode ? <div className="field card-access-country">
        <span>Your country</span>
        <select aria-label="Your country" value={country} onChange={event => setCountry(event.target.value)}>
          <option value="">Choose your country</option>
          {QTONE_COUNTRIES.map(option => <option key={option.code} value={option.code}>{flagForCountry(option.code)} {option.name}</option>)}
        </select>
        <button className="button button-outline" disabled={!country || saveCountry.isPending} onClick={() => saveCountry.mutate({ data: { countryCode: country } }, { onSuccess: result => { queryClient.setQueryData(getGetQtoneCurrentUserQueryKey(), result); void queryClient.invalidateQueries({ queryKey: getGetQtoneCurrentUserQueryKey() }); } })}>{saveCountry.isPending ? "Saving…" : "Save country"}</button>
        {saveCountry.isError && <p role="alert">{errorMessage(saveCountry.error)}</p>}
      </div> : <div className="field card-access-actions">
          <MonetixMobileAccessOption countryCode={user.data.countryCode} disabled={checkout.isPending || paypalPending} onPending={setMobilePending}/>
          {!mobilePending && <button className="button button-gold" disabled={!config.data?.available || checkout.isPending || paypalPending} onClick={pay} data-testid="button-card-approve">{checkout.isPending ? "Opening checkout…" : `Pay by card · ${new Intl.NumberFormat("en-US", { style: "currency", currency: config.data?.currency ?? "EUR" }).format((config.data?.amountMinor ?? 50) / 100)}`}</button>}
          {!mobilePending && <PaypalAccessOption disabled={checkout.isPending} onPending={setPaypalPending}/>}
        </div>}
      {!config.data?.available && <p>Card checkout is temporarily unavailable.</p>}
    </>}
    <Link href="/" className="text-button">Back to Discover</Link>
  </section>;
}

const errorMessage = (...args: Parameters<typeof errorMessageRaw>): string => brandText(errorMessageRaw(...args));
