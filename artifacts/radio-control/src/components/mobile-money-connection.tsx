import { getGetMobileMoneyConnectionQueryKey, useGetMobileMoneyConnection } from '@workspace/api-client-react';
import { Check, CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react';

export function MobileMoneyConnectionPanel() {
  const q = useGetMobileMoneyConnection({
    query: { queryKey: getGetMobileMoneyConnectionQueryKey(), staleTime: 30_000, refetchInterval: 60_000, retry: false },
  });
  const data = q.data;
  const connected = data?.status === 'connected';
  return <section className="panel mobile-money-panel" aria-labelledby="mobile-money-heading">
    <div className="panel-heading">
      <div><span className="section-index">PAYMENTS · BESOFT</span><h2 id="mobile-money-heading">Mobile money</h2></div>
      <button type="button" className="button button-secondary button-small" onClick={() => q.refetch()} disabled={q.isFetching}>
        {q.isFetching ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} Check connection
      </button>
    </div>
    {q.isLoading && <p className="gate-note" role="status">Verifying the merchant connection…</p>}
    {q.isError && <p className="inline-error" role="alert"><CircleAlert size={16} /> Connection status could not be loaded. Try again.</p>}
    {data && <>
      <p className={connected ? 'inline-success' : 'inline-error'} role="status">
        {connected ? <Check size={16} /> : <CircleAlert size={16} />}
        {connected ? data.billingEnabled ? 'API connected · paid listener checkouts are configured' : 'API connected · no complete station payment route is ready' : 'API connection needs attention'}
      </p>
      <p className="gate-note">{data.message}</p>
      <div className="mobile-money-blockers">
        <h3>B&amp;B KIGALI FM launch settings</h3>
        <p className="gate-note"><strong>{data.launchPlan.priceRwf.toLocaleString()} RWF for {data.launchPlan.accessDays} days.</strong> No automatic renewal.</p>
        <p className="gate-note">Reported provider fee: {data.launchPlan.reportedProviderFeePercent}% (not yet verified with BeSoft).</p>
        <p className="gate-note">At that fee: {data.launchPlan.ownerAllocationRwf.toLocaleString()} RWF to B&amp;B and {data.launchPlan.monetixAllocationRwf.toLocaleString()} RWF to Monetix. This is an allocation plan, not money already paid.</p>
        <ul>
          <li>B&amp;B payout number: {!data.launchPlan.ownerPayoutConfigured ? 'not configured' : data.launchPlan.ownerNumberFormatValid ? 'saved securely · Rwanda number format valid' : 'saved · number format needs correction'}.</li>
          <li>Monetix payout number: {!data.launchPlan.monetixPayoutConfigured ? 'not configured' : data.launchPlan.monetixNumberFormatValid ? 'saved securely · Rwanda number format valid' : 'saved · number format needs correction'}.</li>
          <li>RWF payout route: {data.launchPlan.payoutRouteAdvertised ? 'advertised by BeSoft; recipient eligibility unverified' : 'not confirmed in the current provider catalogue'}.</li>
        </ul>
        {data.launchPlan.samePayoutWallets && (data.launchPlan.sharedWalletApproved
          ? <p className="gate-note"><strong>Shared wallet approved for B&amp;B.</strong> Both shares will use the same destination. The owner and Monetix allocations remain separate; this is not proof that either share has been paid.</p>
          : <p className="inline-error" role="alert"><CircleAlert size={16} /> Both shares currently use the same payout number. Confirm the intended recipients before implementing payouts.</p>)}
        <p className="gate-note">Wallet ownership and network have not been verified. No money has been sent.</p>
      </div>
      {data.methods.length > 0 && <div className="mobile-money-routes">
        <h3>Advertised mobile-money routes</h3>
        <ul>{data.methods.map(m => <li key={`${m.code}-${m.country}-${m.currency}-${m.direction}`}>
          <strong>{m.provider}</strong><span>{m.country} · {m.currency} · {m.direction === 'debit' ? 'Collection' : 'Payout'}</span>
        </li>)}</ul>
        <p className="gate-note">Availability in this list does not confirm this merchant can settle payments to every recipient.</p>
      </div>}
      <div className="mobile-money-blockers">
        <h3>EFM Tanzania launch settings</h3>
        <p className="gate-note"><strong>500 TZS for 30 days.</strong> Collection uses Azam Pesa. The split is 70% to EFM and 30% to Monetix after provider fees. Checkout is {data.efmCheckoutEnabled ? 'ready' : 'paused until both distinct Tanzania payout wallets are valid'}.</p>
      </div>
      <div className="mobile-money-blockers">
        <h3>Items to verify</h3>
        <p className="gate-note">The payment flow uses the owner-reported 0% BeSoft fee. BeSoft must confirm the actual merchant fee; if it differs, its debit-credit validation will reject the split rather than issue listening access.</p>
        <ul>{data.blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>
      </div>
      <p className="gate-note">Last checked: {new Date(data.checkedAt).toLocaleString()}. This status check is read-only and does not charge anyone. A customer receives access only after BeSoft confirms payment; no settlement has been verified yet.</p>
    </>}
  </section>;
}
