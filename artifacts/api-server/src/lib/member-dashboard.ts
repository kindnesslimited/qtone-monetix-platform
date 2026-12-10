import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { initMonetixMobilePasses } from "./monetix-mobile-passes";

export type MemberTransactionRow = {
  id: string; kind: string; label: string; amount: number; currency: string; method: string;
  status: string; reference: string; createdAt: Date | string; expiresAt: Date | string | null;
};

/** A single union is paginated AFTER combining sources, never separately per provider. */
export function memberTransactionsSql(userId: string, market: "qtone" | "monetix") {
  const fees = sql`SELECT id::text, 'verification'::text kind, 'Creator verification'::text label,
    CASE WHEN currency_code='RWF' THEN amount_minor::numeric ELSE amount_minor::numeric/100 END amount,
    currency_code currency, payment_method method, status,
    coalesce(provider_transaction_id,id::text) reference, created_at, NULL::timestamptz expires_at
    FROM qtone_creator_fee_payments WHERE user_id=${userId}
    AND ${market === "qtone" ? sql`country_code='RW'` : sql`country_code<>'RW'`}`;
  return market === "qtone" ? sql`
    SELECT id::text, 'utility'::text kind, concat_ws(' - ', service_name, product_name) label,
      coalesce(customer_charge_amount,amount)::numeric amount, currency_code currency,
      collection_provider method,
      CASE WHEN status='delivered' AND payment_status='succeeded' THEN 'paid'
        WHEN payment_status='succeeded' THEN concat('paid_',delivery_status)
        ELSE status END status,
      coalesce(provider_payment_transaction_id,id::text) reference, created_at, access_expires_at expires_at
    FROM qtone_utility_orders WHERE user_id=${userId} AND status<>'quoted'
    UNION ALL
    SELECT id::text, 'membership', '30-day membership',
      CASE WHEN upper(currency)='RWF' THEN amount_minor::numeric ELSE amount_minor::numeric/100 END,
      upper(currency),method,status,coalesce(capture_id,provider_id,id::text),created_at,access_expires_at
    FROM qtone_membership_orders WHERE user_id=${userId}
    UNION ALL ${fees}` : sql`
    SELECT id::text, 'card'::text kind, '30-day membership'::text label,
      CASE WHEN upper(currency)='RWF' THEN amount_minor::numeric ELSE amount_minor::numeric/100 END amount,
      upper(currency) currency,
      CASE WHEN checkout_session_id LIKE 'paypal:%' THEN 'paypal' ELSE 'stripe' END method,
      CASE WHEN status='expired' AND paid_at IS NOT NULL THEN 'paid' ELSE status END status,
      coalesce(payment_intent_id,checkout_session_id,id::text) reference,
      coalesce(paid_at,created_at) created_at,access_expires_at expires_at
    FROM monetix_card_passes WHERE user_id=${userId}
    UNION ALL
    SELECT id::text, 'mobile', '30-day membership',amount::numeric,upper(currency),
      'Mobile Money',status,
      coalesce(provider_transaction_id,id::text),coalesce(paid_at,created_at) created_at,access_expires_at
    FROM monetix_mobile_passes WHERE user_id=${userId}
    UNION ALL ${fees}`;
}

export async function memberTransactionPage(userId: string, market: "qtone" | "monetix", offset: number, limit: number,
  reader: Pick<typeof db, "execute"> = db) {
  if (market === "monetix") await initMonetixMobilePasses();
  const source = memberTransactionsSql(userId, market);
  const [rows, totals] = await Promise.all([
    reader.execute(sql`WITH activity AS (${source}) SELECT id,kind,label,amount::float8,currency,method,status,reference,
      created_at AS "createdAt",expires_at AS "expiresAt" FROM activity
      ORDER BY created_at DESC,id DESC LIMIT ${limit} OFFSET ${offset}`),
    reader.execute(sql`WITH activity AS (${source}) SELECT count(*)::int total FROM activity`),
  ]);
  return { rows: rows.rows as MemberTransactionRow[], total: Number(totals.rows[0]?.total ?? 0) };
}

export const isConfirmedMemberPayment = (status: string) => ["paid", "succeeded", "completed"].includes(status);

function receiptTimestamp(value: Date | string, rwandaBepay: boolean): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  if (!rwandaBepay) return date.toISOString();
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kigali", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date).replace(",", "");
}

/** Payment receipt, not a fiscal/tax invoice. Utility fiscal invoices use the existing eFashe flow. */
export function makeMemberPaymentReceipt(brand: string, row: MemberTransactionRow, receiptNumber?: string): Buffer {
  const rwandaBepay = brand === "BEPAY POCHI APP";
  const lines = [
    brand + (rwandaBepay ? " - Inyemezabwishyu y'ubwishyu" : " - Payment receipt"),
    ...(rwandaBepay ? ["Partnership with EJOHEZA"] : []),
    ...(receiptNumber ? [`Receipt number: ${receiptNumber}`] : []),
    row.label,
    rwandaBepay ? "Imiterere: Yemejwe" : "Status: Confirmed",
    rwandaBepay ? `Amafaranga: ${row.amount} ${row.currency}` : `Amount: ${row.amount} ${row.currency}`,
    rwandaBepay ? `Uburyo: ${row.method}` : `Method: ${row.method}`,
    `${rwandaBepay ? "Itariki n'isaha (Kigali)" : "Date (UTC)"}: ${receiptTimestamp(row.createdAt, rwandaBepay)}`,
    `${rwandaBepay ? "Nomero y'ubwishyu" : "Reference"}: ${row.reference}`,
    ...(row.expiresAt ? [`${rwandaBepay ? "Irangira (UTC)" : "Access expires (UTC)"}: ${new Date(row.expiresAt).toISOString()}`] : []),
    rwandaBepay
      ? "Iyi ni inyemezabwishyu y'ubwishyu, ntabwo ari inyemezabuguzi y'umusoro ya EBM."
      : "This payment receipt is not a fiscal tax invoice.",
  ];
  const escape = (text: string) => text.normalize("NFKD").replace(/[^\x20-\x7e]/g, "?")
    .replace(/[\\()]/g, "\\$&");
  const stream = "BT /F1 12 Tf 48 760 Td " + lines.map((s, i) => `${i ? "0 -28 Td " : ""}(${escape(s)}) Tj`).join("\n") + " ET";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let pdf = "%PDF-1.4\n"; const offsets = [0];
  objects.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n` + offsets.slice(1).map(n => `${String(n).padStart(10, "0")} 00000 n \n`).join("");
  return Buffer.from(pdf + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}
