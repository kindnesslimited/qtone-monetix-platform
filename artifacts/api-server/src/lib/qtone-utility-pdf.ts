export type QtoneUtilityPdfData = {
  ebmInvoice?: import("./qtone-electricity-invoice").EfasheEbmInvoice | null;
  orderId: string;
  date: string;
  serviceName: string;
  productName: string;
  maskedServiceAccount: string;
  maskedPaymentPhone: string;
  value: number;
  totalPaid: number;
  paypalAmountMinor?: number;
  serviceCharge: number;
  paymentReference: string;
  accountName: string | null;
  voucher: string | null;
  receiptNumber: string | null;
  units: string | null;
  unitsWorth: number | null;
};

function safePdfText(value: string): string {
  return value.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/[\\()]/g, "\\$&")
    .replace(/\s+/g, " ").trim();
}

function wrap(value: string, width = 72): string[] {
  const words = safePdfText(value).split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (word.length > width) {
      if (line) lines.push(line);
      for (let i = 0; i < word.length; i += width) lines.push(word.slice(i, i + width));
      line = "";
    } else if (!line) line = word;
    else if (`${line} ${word}`.length <= width) line += ` ${word}`;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** Build a small A4 receipt using the PDF standard Helvetica font (ASCII-safe). */
export function makeQtoneUtilityPdf(data: QtoneUtilityPdfData): Buffer {
  const pageStreams: string[][] = [];
  let stream: string[] = [];
  let y = 695;
  const newPage = () => {
    stream = [
    "q 0.17 0.03 0.09 rg 0 742 595 100 re f Q",
    "BT /F1 26 Tf 48 790 Td 1 1 1 rg (QTONE) Tj ET",
    "BT /F1 11 Tf 48 770 Td 1 1 1 rg (RWANDA UTILITY PAYMENT RECEIPT) Tj ET",
    "0.68 0.53 0.25 RG 48 724 m 547 724 l S",
    ];
    pageStreams.push(stream);
    y = 695;
  };
  newPage();
  const add = (label: string, value: string, emphasized = false) => {
    if (emphasized) stream.push("0.17 0.03 0.09 rg");
    for (const part of wrap(`${label}: ${value}`)) {
      if (y < 55) newPage();
      stream.push(`BT /F1 ${emphasized ? 12 : 10} Tf 50 ${y} Td (${part}) Tj ET`);
      y -= emphasized ? 20 : 16;
    }
    if (emphasized) stream.push("0.12 0.12 0.12 rg");
  };
  add("Payment status", "PAID — SERVICE DELIVERED", true);
  add("Service", data.serviceName, true);
  add("Product", data.productName);
  add("Purchased", data.date);
  add("Service account", data.maskedServiceAccount);
  if (data.accountName) add("Recipient name", data.accountName);
  add(data.paypalAmountMinor !== undefined ? "Contact phone" : "Paid from",
    data.paypalAmountMinor !== undefined ? data.maskedPaymentPhone : `Mobile Money ${data.maskedPaymentPhone}`);
  add("Service value", `${data.value.toLocaleString("en-US")} RWF`);
  if (data.serviceCharge > 0) add("Service charge", `${data.serviceCharge.toLocaleString("en-US")} RWF`);
  if (data.paypalAmountMinor !== undefined) {
    add("Local service total", `${data.totalPaid.toLocaleString("en-US")} RWF`);
    add("Paid with PayPal", `USD ${(data.paypalAmountMinor / 100).toFixed(2)}`, true);
  } else add("Total paid", `${data.totalPaid.toLocaleString("en-US")} RWF`, true);
  add("Payment reference", data.paymentReference);
  if (data.receiptNumber) add("Supplier receipt", data.receiptNumber);
  if (data.ebmInvoice) {
    const fiscal = data.ebmInvoice;
    if (fiscal.invoiceNumber) add("eFashe EBM invoice", fiscal.invoiceNumber, true);
    if (fiscal.tin) add("Supplier TIN", fiscal.tin);
    if (fiscal.issuedAt) add("EBM issued", fiscal.issuedAt);
    if (fiscal.sdcId) add("SDC ID", fiscal.sdcId);
    if (fiscal.mrc) add("MRC", fiscal.mrc);
    if (fiscal.signature) add("EBM signature", fiscal.signature);
    if (fiscal.verificationUrl) add("EBM verification", fiscal.verificationUrl);
    add("Fiscal note", "These are supplier-returned EBM details. This QTONE receipt does not issue a new tax invoice.");
  }
  if (data.units) add("Units", data.units);
  if (data.unitsWorth !== null) add("Units value", `${data.unitsWorth.toLocaleString("en-US")} RWF`);
  if (data.voucher) add("Complete service token", data.voucher);
  add("QTONE support order", data.orderId);
  stream.push(
    "0.68 0.53 0.25 RG 48 40 m 547 40 l S",
    "BT /F1 9 Tf 50 25 Td (Keep this receipt as proof of your confirmed QTONE utility purchase.) Tj ET",
  );
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageStreams.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pageStreams.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  for (const [index, page] of pageStreams.entries()) {
    const pageObject = 4 + index * 2;
    const contents = `${page.join("\n")}\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageObject + 1} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(contents, "ascii")} >>\nstream\n${contents}endstream`);
  }
  const infoObject = objects.length + 1;
  objects.push("<< /Title (QTONE Utility Receipt) /Producer (QTONE) >>");
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoObject} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}
