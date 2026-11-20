import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

async function read<T>(url: string, method = 'GET'): Promise<T> {
  const response = await fetch(url, { method, credentials: 'include' });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? 'This service is unavailable.');
  return body;
}
type Allocation = { orderId: string; beneficiary: string; amountRwf: number; status: string; receiptReference: string | null; method: string };
export function AdminMemberServices({ monetix: monetixMarket }: { monetix: boolean }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [showFunds, setShowFunds] = useState(false);
  const otp = useQuery({
    queryKey: ['member-phone-options'], queryFn: () => read<{whatsappAvailable: boolean; whatsappReason: string | null}>('/api/qtone/auth/phone/options'),
    refetchInterval: 30_000,
  });
  const funds = useQuery({
    queryKey: ['membership-allocation-report'], enabled: showFunds && !monetixMarket,
    queryFn: () => read<{items: Allocation[]}>('/api/qtone/admin/membership-allocations'), refetchInterval: showFunds ? 30_000 : false,
  });
  return <aside className="admin-section" style={{ background: 'hsl(var(--card))', color: 'hsl(var(--card-foreground))', padding: 16 }}>
    <h3>Member services</h3>
    <p role="status">{otp.data?.whatsappAvailable ? 'WhatsApp OTP: ready' : otp.data?.whatsappReason ?? 'Checking WhatsApp OTP…'}</p>
    <button type="button" className="button button-outline" disabled={busy} data-testid="button-prepare-whatsapp-otp"
      onClick={async () => {
        setBusy(true); setNotice('');
        try { const result = await read<{status: string; name: string}>('/api/qtone/admin/accounts/whatsapp-template', 'POST');
          setNotice(`Approved authentication template confirmed: ${result.name}.`); void otp.refetch();
        } catch (error) { setNotice(error instanceof Error ? error.message : 'WhatsApp setup is unavailable.'); }
        finally { setBusy(false); }
      }}>{busy ? 'Checking…' : 'Check WhatsApp OTP'}</button>
    {notice && <p role="status">{notice}</p>}
    {!monetixMarket && <>
      <button type="button" className="button button-outline" style={{ margin: 8 }} onClick={() => setShowFunds(value => !value)}
        aria-expanded={showFunds} data-testid="button-membership-allocation-report">Membership allocations</button>
      {showFunds && <div style={{ overflowX: 'auto' }}>
        <p>Latest paid membership allocations. Card and PayPal allocations await verified local funding; they are not received RWF.</p>
        {funds.isLoading ? <p>Loading…</p> : funds.isError ? <p role="alert">Could not load allocations. <button onClick={() => void funds.refetch()}>Retry</button></p> :
          !funds.data?.items.length ? <p>No new membership allocations yet.</p> :
            <table><thead><tr><th>Order</th><th>Share</th><th>RWF</th><th>Status</th><th>Receipt</th></tr></thead>
              <tbody>{funds.data.items.map(row => <tr key={`${row.orderId}:${row.beneficiary}`}>
                <td>{row.orderId.slice(0, 8)}</td><td>{row.beneficiary === 'creator' ? 'Creator Fund' : row.beneficiary === 'siga' ? 'SIGA ART' : 'BESOFT'}</td>
                <td>{row.amountRwf}</td><td>{row.status === 'allocated' ? 'Awaiting funds' : row.status}</td><td>{row.receiptReference ?? '—'}</td>
              </tr>)}</tbody></table>}
      </div>}
    </>}
  </aside>;
}
