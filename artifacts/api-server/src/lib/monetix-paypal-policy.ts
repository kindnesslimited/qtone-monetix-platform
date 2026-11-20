export interface PaypalOrder {
  id: string;
  status: string;
  intent?: string;
  links?: { rel: string; href: string }[];
  purchase_units?: {
    reference_id?: string;
    custom_id?: string;
    invoice_id?: string;
    amount?: { currency_code: string; value: string };
    payments?: { captures?: PaypalCapture[] };
  }[];
}

export interface PaypalCapture {
  id: string;
  status: string;
  amount: { currency_code: string; value: string };
  seller_receivable_breakdown?: {
    net_amount?: { currency_code: string; value: string };
    paypal_fee?: { currency_code: string; value: string };
  };
}

export function validPaypalOrder(order: PaypalOrder, passId: string, providerId: string, amountMinor = 100) {
  const unit = order.purchase_units?.[0];
  return order.id === providerId && order.intent === "CAPTURE"
    && order.purchase_units?.length === 1
    && unit?.reference_id === passId
    && unit.custom_id === `monetix:${passId}`
    && unit.invoice_id === passId
    && [50, 100].includes(amountMinor)
    && unit.amount?.currency_code === "EUR" && unit.amount.value === (amountMinor / 100).toFixed(2);
}

export function completedPaypalCapture(order: PaypalOrder, amountMinor = 100) {
  const captures = order.purchase_units?.[0]?.payments?.captures;
  if (order.status !== "COMPLETED" || captures?.length !== 1) return null;
  const capture = captures[0];
  return capture.status === "COMPLETED"
    && [50, 100].includes(amountMinor)
    && capture.amount.currency_code === "EUR" && capture.amount.value === (amountMinor / 100).toFixed(2)
    ? capture : null;
}

export function paypalApprovalUrl(order: PaypalOrder) {
  const href = order.links?.find(link => link.rel === "payer-action" || link.rel === "approve")?.href;
  if (!href) return null;
  const url = new URL(href);
  if (url.protocol !== "https:" || !["www.paypal.com", "www.sandbox.paypal.com"].includes(url.hostname)) {
    throw new Error("Unexpected PayPal approval address.");
  }
  return url.href;
}

// Absence of verified fee/net evidence must never create spendable fund money.
export function paypalNetMinor(capture: PaypalCapture, grossMinor: number): number | null {
  const net = capture.seller_receivable_breakdown?.net_amount;
  const fee = capture.seller_receivable_breakdown?.paypal_fee;
  if (!net || !fee || net.currency_code !== "EUR" || fee.currency_code !== "EUR" ||
    !/^\d+\.\d{2}$/.test(net.value) || !/^\d+\.\d{2}$/.test(fee.value)) return null;
  const amount = Number(net.value.replace(".", "")), charge = Number(fee.value.replace(".", ""));
  return Number.isSafeInteger(amount) && Number.isSafeInteger(charge) && amount >= 0 &&
    charge >= 0 && amount + charge === grossMinor ? amount : null;
}
