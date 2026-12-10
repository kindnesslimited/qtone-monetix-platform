export type QtoneUtilityPdfData = {
  brand?: "QTONE" | "MONETIX" | "BEPAY POCHI APP";
  language?: "en" | "rw";
  cashback?: {
    amount: number;
    state: "pending" | "paid" | "review";
    mobileMoneyTransactionId?: string | null;
    recipientWalletConfirmed?: boolean;
    providerDisbursementConfirmed?: boolean;
    providerReference?: string | null;
    rewardDestination?: "cashback" | "ejoheza";
    destinationPhone?: string | null;
  } | null;
  ebmInvoice?: import("./qtone-electricity-invoice").EfasheEbmInvoice | null;
  orderId: string;
  date: string;
  serviceName: string;
  productName: string;
  maskedServiceAccount: string;
  maskedPaymentPhone: string;
  paymentMethod?: "Bank card" | "PayPal" | "Mobile Money";
  value: number;
  totalPaid: number;
  paymentStartedAt?: string | null;
  paymentConfirmedAt?: string | null;
  deliveryCompletedAt?: string | null;
  durationSeconds?: number | null;
  providerFeeAmount?: number | null;
  providerNetAmount?: number | null;
  paypalAmountMinor?: number;
  serviceCharge: number;
  paymentReference: string;
  accountName: string | null;
  voucher: string | null;
  receiptNumber: string | null;
  businessReceiptNumber?: string | null;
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
  const brand = data.brand ?? "QTONE";
  const language = data.language ?? "en";
  const rw = language === "rw";
  const label = (english: string, kinyarwanda: string) => rw ? kinyarwanda : english;
  const pageStreams: string[][] = [];
  let stream: string[] = [];
  let y = 695;
  const newPage = () => {
    stream = [
    brand !== "QTONE" ? "q 0.03 0.22 0.15 rg 0 742 595 100 re f Q" : "q 0.17 0.03 0.09 rg 0 742 595 100 re f Q",
    `BT /F1 26 Tf 48 790 Td 1 1 1 rg (${brand}) Tj ET`,
    `BT /F1 11 Tf 48 770 Td 1 1 1 rg (${rw ? "IKIMENYETSO CY'UBWISHYU BW'IBIKORWA BYO MU RWANDA" : "RWANDA UTILITY PAYMENT RECEIPT"}) Tj ET`,
    ...(brand === "BEPAY POCHI APP"
      ? ["BT /F1 10 Tf 48 752 Td 1 1 1 rg (PARTNERSHIP WITH EJOHEZA) Tj ET"]
      : []),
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
  add(label("Payment status", "Imiterere y'ubwishyu"), label("PAID - SERVICE DELIVERED", "YISHYUWE - SERIVISI YATANZWE"), true);
  if (data.businessReceiptNumber) add(label("Receipt number", "Nomero y'inyemezabwishyu"), data.businessReceiptNumber, true);
  add(label("Service", "Serivisi"), data.serviceName, true);
  add(label("Product", "Igicuruzwa"), data.productName);
  add(label("Purchased", "Byaguzwe ku"), data.date);
  add(label("Service account", "Konti ya serivisi"), data.maskedServiceAccount);
  if (data.accountName) add(label("Recipient name", "Amazina y'uwakiriye"), data.accountName);
  const paymentMethod = data.paymentMethod ?? (data.paypalAmountMinor !== undefined ? "PayPal" : "Mobile Money");
  const localizedPaymentMethod = rw
    ? paymentMethod === "Bank card" ? "Ikarita ya banki"
        : paymentMethod === "PayPal" ? "PayPal" : "Mobile Money"
    : paymentMethod;
  add(label("Payment method", "Uburyo bwo kwishyura"), localizedPaymentMethod);
  if (data.maskedPaymentPhone && data.paymentMethod !== "Bank card") {
    add(data.paypalAmountMinor !== undefined ? label("Contact phone", "Telefoni yo kuvugana") : label("Paid from", "Yishyuwe na"),
      data.paypalAmountMinor !== undefined ? data.maskedPaymentPhone : `Mobile Money ${data.maskedPaymentPhone}`);
  }
  add(label("Service value", "Agaciro ka serivisi"), `${data.value.toLocaleString("en-US")} RWF`);
  if (data.serviceCharge > 0) add(label("Service charge", "Amafaranga ya serivisi"), `${data.serviceCharge.toLocaleString("en-US")} RWF`);
  if (data.paypalAmountMinor !== undefined) {
    add(label("Local service total", "Igiteranyo cya serivisi"), `${data.totalPaid.toLocaleString("en-US")} RWF`);
    add(label("Paid with PayPal", "Yishyuwe na PayPal"), `USD ${(data.paypalAmountMinor / 100).toFixed(2)}`, true);
  } else add(label("Total paid", "Amafaranga yose yishyuwe"), `${data.totalPaid.toLocaleString("en-US")} RWF`, true);
  if (data.providerFeeAmount !== null && data.providerFeeAmount !== undefined) {
    add(label("Payment processing fee", "Ikiguzi cyo gutunganya ubwishyu"), `${data.providerFeeAmount.toLocaleString("en-US")} RWF`);
  }
  if (data.providerNetAmount !== null && data.providerNetAmount !== undefined) {
    add(label("Net credit after fees", "Amafaranga yageze kuri konti nyuma y'ibiguzi"), `${data.providerNetAmount.toLocaleString("en-US")} RWF`, true);
  }
  if (data.paymentStartedAt) add(label("Payment started", "Kwishyura byatangiye"), data.paymentStartedAt);
  if (data.paymentConfirmedAt) add(label("Payment confirmed", "Ubwishyu bwemejwe"), data.paymentConfirmedAt);
  if (data.deliveryCompletedAt) add(label("Service completed", "Serivisi yarangiye"), data.deliveryCompletedAt);
  if (data.durationSeconds !== null && data.durationSeconds !== undefined) {
    const minutes = Math.floor(data.durationSeconds / 60);
    const seconds = data.durationSeconds % 60;
    add(label("Payment-to-delivery time", "Igihe kuva wishyuye kugeza serivisi itanzwe"), rw
      ? `${minutes} min ${seconds} sec` : `${minutes} min ${seconds} sec`);
  }
  add(label("Payment reference", "Nomero y'ubwishyu"), data.paymentReference);
  if (data.cashback) {
    const isMonetix = data.brand === "MONETIX" || data.brand === "BEPAY POCHI APP";
    const verifiedId = data.cashback.state === "paid" &&
      data.cashback.recipientWalletConfirmed === true
      ? data.cashback.mobileMoneyTransactionId?.trim() : null;
    const providerReference = data.cashback.providerDisbursementConfirmed === true
      ? data.cashback.providerReference?.trim() : null;
    const savings = data.cashback.rewardDestination === "ejoheza";
    const status = verifiedId
      ? savings
        ? label("received for savings collection", "yakiriwe yo kwizigamira")
        : label("wallet receipt verified", "byemejwe ko yageze kuri Mobile Money")
      : providerReference
      ? label("provider-confirmed disbursement; wallet receipt not independently verified",
        "utanga serivisi yemeje kohereza; ntibyemejwe ukwabyo ko yageze kuri konti")
      : isMonetix && data.cashback.state === "review"
      ? label("under review; provider has not confirmed the transfer",
        "biracyagenzurwa; utanga serivisi ntiyemeje kohereza")
      : savings
      ? verifiedId ? label("received for savings collection", "yakiriwe yo kwizigamira")
        : label("being sent for savings collection", "arimo koherezwa yo kwizigamira")
      : verifiedId
      ? label("sent to Mobile Money", "yoherejwe kuri Mobile Money")
      : label("being sent to Mobile Money", "birimo koherezwa kuri Mobile Money");
    add(savings ? label("Ejoheza savings", "Ayo kwizigamira muri EjoHeza") : label("Cashback", "Ayasubijwe"), `${data.cashback.amount.toLocaleString("en-US")} RWF - ${status}`);
    if (data.cashback.destinationPhone) {
      add(savings ? label("Savings destination", "Nomero yo kwizigamiraho") : label("Cashback transfer destination", "Nomero yo koherezaho cashback"),
        `Mobile Money ${data.cashback.destinationPhone}`);
    }
    if (providerReference) add(
      savings
        ? label("Provider savings-transfer reference", "Kode y'iyohereza ry'ayo kwizigamira yatanzwe na API")
        : label("Provider cashback-transfer reference", "Kode y'iyohereza rya cashback yatanzwe na API"),
      providerReference,
    );
    if (verifiedId) add(
      savings
        ? label("Savings Mobile Money transaction reference", "Kode y'ikorwa ryo kwizigamira muri Mobile Money")
        : label("Cashback Mobile Money transaction reference", "Kode y'ikorwa rya cashback muri Mobile Money"),
      verifiedId,
    );
    if (savings) add(label("Note", "Icyitonderwa"), label("Collected funds are not confirmed official Ejoheza account credits.", "Ayo yegeranyijwe si icyemezo ko yageze kuri konti ya EjoHeza."));
  }
  if (data.ebmInvoice) {
    const fiscal = data.ebmInvoice;
    if (fiscal.invoiceNumber) add(label("eFashe EBM invoice", "Inyemezabwishyu ya EBM ya eFashe"), fiscal.invoiceNumber, true);
    if (fiscal.tin) add(label("Supplier TIN", "TIN y'utanga serivisi"), fiscal.tin);
    if (fiscal.issuedAt) add(label("EBM issued", "EBM yatanzwe ku"), fiscal.issuedAt);
    if (fiscal.sdcId) add("SDC ID", fiscal.sdcId);
    if (fiscal.mrc) add("MRC", fiscal.mrc);
    if (fiscal.signature) add("EBM signature", fiscal.signature);
    if (fiscal.verificationUrl) add("EBM verification", fiscal.verificationUrl);
    add(label("Fiscal note", "Icyitonderwa cy'umusoro"), rw
      ? `Aya makuru ya EBM yatanzwe n'utanga serivisi. Iyi nyemezabwishyu ya ${brand} si inyemezabuguzi nshya y'umusoro.`
      : `These are supplier-returned EBM details. This ${brand} receipt does not issue a new tax invoice.`);
  }
  if (data.receiptNumber) add(label("Supplier receipt", "Nomero y'inyemezabwishyu y'utanga serivisi"), data.receiptNumber);
  if (data.units) add(label("Units", "Ingano"), data.units);
  if (data.unitsWorth !== null) add(label("Units value", "Agaciro k'ingano"), `${data.unitsWorth.toLocaleString("en-US")} RWF`);
  if (data.voucher) add(label("Complete service token", "Kode yuzuye ya serivisi"), data.voucher);
  add(label(`${brand} support order`, "Nomero yo gusabiraho ubufasha"), data.orderId);
  stream.push(
    "0.68 0.53 0.25 RG 48 40 m 547 40 l S",
    `BT /F1 9 Tf 50 25 Td (${rw ? `Bika iyi nyemezabwishyu nk'ikimenyetso cy'ubwishyu bwawe bwa ${brand} bwemejwe.` : `Keep this receipt as proof of your confirmed ${brand} utility purchase.`}) Tj ET`,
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
  objects.push(`<< /Title (${brand} Utility Receipt) /Producer (${brand}) >>`);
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
