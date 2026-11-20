import { useState } from 'react';
import { useGetQtoneCurrentUser, useGetQtoneUtilityPurchases, getGetQtoneUtilityPurchasesQueryKey } from '@workspace/api-client-react';
export function UtilityPurchaseHistory({ onSelect }: { onSelect: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const member = useGetQtoneCurrentUser();
  const history = useGetQtoneUtilityPurchases({ query: {
    queryKey: [...getGetQtoneUtilityPurchasesQueryKey(), member.data?.memberId],
    enabled: open && member.data?.signedIn === true, refetchInterval: open ? 30_000 : false,
  } });
  return <section aria-label="Utility purchase history">
    <button className="ut-btn alt" type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} data-testid="button-utility-purchases">My purchases</button>
    {open && <div className="ut-alert">
      {history.isLoading ? <p>Loading purchases…</p> : history.isError ? <p role="alert">Could not load purchases. <button onClick={() => void history.refetch()}>Retry</button></p> :
        !history.data?.items.length ? <p>No purchases yet.</p> : <>
          <small>Latest 50 purchases. Select one for its token, receipt and invoice.</small>
          {history.data.items.map(order => <button key={order.id} type="button" className="ut-claim-ref" style={{ display: 'block', maxWidth: '100%', whiteSpace: 'normal', textAlign: 'left', marginTop: 8 }}
            onClick={() => onSelect(order.id)} data-testid={`purchase-${order.id}`}>
            {order.serviceName} · {order.amount?.toLocaleString()} RWF · {order.status.replaceAll('_', ' ')}<br/>
            <small>{new Date(order.createdAt).toLocaleDateString()} · {order.id.slice(0, 8)}</small>
          </button>)}
        </>}
    </div>}
  </section>;
}
