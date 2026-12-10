import { useEffect } from "react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetMonetixMobileConfig, useGetMonetixMobilePass, useCreateMonetixMobilePass,
  getGetMonetixMobilePassQueryKey, getGetMonetixMobileConfigQueryKey,
} from "@workspace/api-client-react";

export function MonetixMobileAccessOption({ countryCode, disabled, onPending }: {
  countryCode: string; disabled: boolean; onPending: (pending: boolean) => void;
}) {
  const [phone, setPhone] = useState("");
  const [provider, setProvider] = useState<"playpawa" | "besoft">(countryCode === "RW" ? "playpawa" : "besoft");
  const supported = countryCode === "RW" || countryCode === "TZ";
  const country = countryCode === "RW" ? "RW" as const : "TZ" as const;
  const currency = country === "RW" ? "RWF" : "TZS";
  const countryName = country === "RW" ? "Rwanda" : "Tanzania";
  const client = useQueryClient();
  const config = useGetMonetixMobileConfig({ country }, { query: { queryKey: getGetMonetixMobileConfigQueryKey({ country }), enabled: supported, staleTime: 30_000, refetchInterval: 30_000 } });
  const pass = useGetMonetixMobilePass({ query: {
    queryKey: getGetMonetixMobilePassQueryKey(),
    enabled: supported, retry: false,
    refetchInterval: query => query.state.data?.status === "pending" ? 10_000 : false,
  } });
  const start = useCreateMonetixMobilePass();
  useEffect(() => {
    if (!config.data) return;
    if (provider === "besoft" && !config.data.besoftAvailable && config.data.mopayAvailable) setProvider("playpawa");
    if (provider === "playpawa" && !config.data.mopayAvailable && config.data.besoftAvailable) setProvider("besoft");
  }, [provider, config.data]);
  const pending = pass.data?.status === "pending" || start.isPending;
  const paid = pass.data?.status === "paid" && !!pass.data.accessExpiresAt &&
    Date.parse(pass.data.accessExpiresAt) > Date.now();
  useEffect(() => { onPending(pending); }, [pending, onPending]);
  useEffect(() => {
    if (paid) window.dispatchEvent(new Event("qtone:access-updated"));
  }, [paid]);
  if (!supported) return <p className="fine-note">Mobile Money supports Rwanda and Tanzania. Other countries can use card or PayPal.</p>;
  const amount = config.data?.amount;
  const error = start.error as { data?: { error?: string } } | null;
  return <section className="mobile-pass-option" data-testid="mobile-money-access">
    <h2>Mobile Money <span>{countryName}</span></h2>
    {paid ? <p role="status">Payment confirmed. Your 30-day access is active.</p> : pending ? <>
      <p role="status">{pass.data?.message || "Sending your payment request. Do not pay twice."}</p>
      {pass.data?.amount && <strong>{pass.data.amount.toLocaleString()} {pass.data.currency} · 30 days</strong>}
      <button className="button button-outline" disabled={pass.isFetching || start.isPending}
        onClick={() => pass.refetch()} data-testid="button-mobile-check">Check payment</button>
    </> : <>
      <p>{amount ? `${amount.toLocaleString()} ${currency} for 30 days. Approve on your phone. No automatic renewal.` :
        "The pass price is unavailable. No payment will be requested."}</p>
      <label className="field"><span>Pay with</span>
        <select aria-label="Mobile Money provider" value={provider} onChange={event => setProvider(event.target.value as "playpawa" | "besoft")}>
          {config.data?.mopayAvailable && <option value="playpawa">M Mobile Money</option>}
          {config.data?.besoftAvailable && <option value="besoft">B Mobile Money</option>}
          {!config.data?.besoftAvailable && !config.data?.mopayAvailable && <option value={provider}>Mobile Money unavailable</option>}
        </select>
      </label>
      <label className="field"><span>{countryName} mobile-money number</span>
        <input type="tel" inputMode="tel" autoComplete="tel" placeholder={country === "RW" ? "+250…" : "+255…"} value={phone}
          onChange={e => setPhone(e.target.value)} maxLength={24} data-testid="input-mobile-pass-phone" />
      </label>
      {pass.data?.status === "failed" && <p role="status">{pass.data.message}</p>}
      {pass.isError && <p role="alert">Your latest payment could not be checked. Check again before starting a payment.</p>}
      {start.isError && <p role="alert">{error?.data?.error || "Payment could not be started. Check your latest payment before retrying."}</p>}
      <button className="button button-gold" disabled={disabled || !config.data?.available || pass.isLoading || pass.isError || phone.trim().length < 10}
        data-testid="button-mobile-approve" onClick={() => start.mutate({ data: { phone, provider } }, {
          onSuccess: result => { client.setQueryData(getGetMonetixMobilePassQueryKey(), result); void pass.refetch(); },
        })}>{start.isPending ? "Sending request…" : `Pay with ${provider === "playpawa" ? "M" : "B"} Mobile Money${amount ? ` · ${amount.toLocaleString()} ${currency}` : ""}`}</button>
      {config.isError && <p role="alert">Mobile Money availability could not be checked.</p>}
      {config.data && !config.data.providerAvailable && <p>Mobile Money in {countryName} is temporarily unavailable.</p>}
    </>}
  </section>;
}
