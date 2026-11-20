export const QTONE_MEMBERSHIP_AMOUNT_RWF = 1500;
export const QTONE_MEMBERSHIP_DAYS = 30;
export const QTONE_MEMBERSHIP_MS = QTONE_MEMBERSHIP_DAYS * 86_400_000;
export const QTONE_MEMBERSHIP_PRODUCT = "qtone_member_30d";

export function validMembershipStripePayment(
  session: { id: string; livemode?: boolean; mode?: string | null; status?: string | null;
    payment_status?: string; amount_total?: number | null; currency?: string | null;
    client_reference_id?: string | null; metadata?: Record<string, string> | null },
  row: { id: string; userId: string; providerId: string | null; amountMinor: number; currency: string },
) {
  return session.id === row.providerId && session.livemode === true &&
    session.mode === "payment" && session.status === "complete" && session.payment_status === "paid" &&
    session.amount_total === row.amountMinor && session.currency?.toUpperCase() === row.currency &&
    session.client_reference_id === row.userId &&
    session.metadata?.product === QTONE_MEMBERSHIP_PRODUCT && session.metadata?.membershipOrderId === row.id;
}

export function validMembershipPaypalOrder(
  order: { id: string; purchase_units?: { reference_id?: string; custom_id?: string;
    amount?: { currency_code: string; value: string } }[] },
  row: { id: string; userId: string; providerId: string | null; amountMinor: number; currency: string },
) {
  const unit = order.purchase_units?.[0];
  return order.id === row.providerId && order.purchase_units?.length === 1 &&
    unit?.reference_id === row.id && unit.custom_id === row.userId &&
    unit.amount?.currency_code === row.currency &&
    unit.amount.value === (row.amountMinor / 100).toFixed(2);
}
