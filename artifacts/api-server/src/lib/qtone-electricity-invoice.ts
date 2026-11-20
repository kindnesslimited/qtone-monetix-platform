export type EfasheEbmInvoice = {
  invoiceNumber: string | null; signature: string | null; sdcId: string | null;
  mrc: string | null; tin: string | null; issuedAt: string | null; verificationUrl: string | null;
};
const record = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
function text(...values: unknown[]): string | null {
  const value = values.find(v => typeof v === "string" && v.trim() && !/^(none|null|n\/?a)$/i.test(v.trim()));
  return typeof value === "string" ? value.trim().slice(0, 512) : null;
}
export function efasheFiscalUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password ||
      !["rra.gov.rw", "efashe.com"].some(host => u.hostname === host || u.hostname.endsWith(`.${host}`))) return null;
    if ([...u.searchParams.keys()].some(key => /^(access_token|api[_-]?key|password|secret|authorization)$/i.test(key))) return null;
    return u.toString();
  } catch { return null; }
}
/** A supplier receipt number or RRA tax-payment reference is NOT proof of an EBM invoice. */
export function readEfasheEbmInvoice(data: Record<string, unknown>, sp: Record<string, unknown>): EfasheEbmInvoice | null {
  const raw = record(data.ebmInvoice) ?? record(sp.ebmInvoice) ?? record(data.ebm_invoice) ??
    record(sp.ebm_invoice) ?? record(data.ebm) ?? record(sp.ebm) ?? {};
  const invoice: EfasheEbmInvoice = {
    invoiceNumber: text(raw.invoiceNumber, raw.invoiceNo, raw.invoice_number, raw.receiptNumber,
      data.ebmInvoiceNumber, sp.ebmInvoiceNumber, data.ebmInvoiceNo, sp.ebmInvoiceNo),
    signature: text(raw.signature, raw.receiptSignature, raw.receipt_signature),
    sdcId: text(raw.sdcId, raw.sdc_id), mrc: text(raw.mrc, raw.MRC),
    tin: text(raw.tin), issuedAt: text(raw.issuedAt, raw.timestamp, raw.date),
    verificationUrl: efasheFiscalUrl(raw.verificationUrl ?? raw.invoiceUrl ?? raw.qrCodeUrl),
  };
  return invoice.invoiceNumber || invoice.signature || invoice.verificationUrl ? invoice : null;
}
