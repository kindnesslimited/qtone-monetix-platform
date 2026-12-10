/** GSM-7 extension characters consume two of a single SMS's 160 units. */
export function gsmSmsLength(message: string): number | null {
  const basic = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
  const extended = "^{}\\[~]|€";
  let units = 0;
  for (const character of message) {
    if (basic.includes(character)) units++;
    else if (extended.includes(character)) units += 2;
    else return null;
  }
  return units;
}

export function utilityReceiptMessage(input: {
  brand?: "QTONE" | "MONETIX";
  orderId: string; verticalId: string; serviceName: string; amount: number; totalAmount?: number; createdAt: Date;
  receipt: { voucher: string | null; receiptNumber: string | null; units: string | null };
}) {
  const services: Record<string, string> = { electricity: "Electricity", airtime: "Airtime", ers: "Bundle", rra: "RRA payment" };
  const service = services[input.verticalId] ?? input.serviceName;
  const brand = input.brand ?? "QTONE";
  // Never truncate a token or supplier reference to force a single SMS.
  const fullMessage = [
    `${brand} receipt`, `${service} ${input.amount} RWF`, input.createdAt.toISOString().slice(0, 10),
    input.totalAmount !== undefined && input.totalAmount > input.amount ? `Total paid: ${input.totalAmount} RWF` : "",
    input.receipt.voucher ? `Token: ${input.receipt.voucher}` : "",
    input.receipt.units ? `Units: ${input.receipt.units}` : "",
    `Ref: ${input.receipt.receiptNumber || input.orderId}`,
  ].filter(Boolean).join("; ");
  const units = gsmSmsLength(fullMessage);
  const limit = input.verticalId === "electricity" ? 150 : 160;
  return { fullMessage, smsMessage: units !== null && units <= limit ? fullMessage : null, smsCharacters: units };
}

export function utilityDeliveryRecoveryAllowed(order: {
  paymentStatus: string; status: string; executionStarted: boolean;
}) {
  return order.paymentStatus === "succeeded" &&
    (order.status === "fulfilling" || (order.status === "delivery_failed" && order.executionStarted));
}

export function utilityReceiptAvailable(order: {
  status: string; paymentStatus: string; deliveryStatus: string;
}) {
  return order.status === "delivered" && order.paymentStatus === "succeeded" &&
    order.deliveryStatus === "succeeded";
}

export function receiptSmsState(
  attempt: { status: "sending" | "submitted" | "failed" | "unknown"; updatedAt: Date } | undefined,
  ready: boolean, fits: boolean, now = Date.now(),
) {
  const smsStatus = attempt?.status ?? "not_requested";
  let reason: string | null = null;
  if (!fits) reason = "The complete receipt SMS is not available or exceeds its length limit. Open the receipt details or PDF.";
  else if (!ready) reason = "Receipt SMS is not configured yet. You can copy and save this receipt.";
  else if (smsStatus === "sending") reason = "Your SMS request is in progress. Please wait.";
  else if (smsStatus === "submitted") reason = "SMS request submitted. Delivery has not been independently confirmed. Do not resend.";
  else if (smsStatus === "unknown") reason = "The SMS outcome is unknown. Contact support before requesting another message.";
  else if (smsStatus === "failed" && attempt!.updatedAt.getTime() > now - 60_000) {
    reason = "The gateway rejected the SMS request. Please wait one minute before trying again.";
  }
  return {
    smsStatus, smsAvailable: reason === null, unavailableReason: reason,
    statusMessage: smsStatus === "not_requested" ? "No SMS has been requested for this receipt."
      : smsStatus === "failed" ? "The SMS request was rejected. No delivery is confirmed."
      : smsStatus === "submitted" ? "Request submitted to the gateway; delivery is not confirmed."
      : smsStatus === "sending" ? "SMS request in progress." : "SMS outcome unknown. Do not resend.",
  };
}
