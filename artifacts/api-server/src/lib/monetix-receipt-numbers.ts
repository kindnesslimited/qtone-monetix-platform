import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

export function formatMonetixReceiptNumber(value: number): string {
  if (!Number.isSafeInteger(value) || value < 1 || value > 99_999) {
    throw new RangeError("Receipt numbers must be five digits.");
  }
  return String(value).padStart(5, "0");
}

export async function monetixReceiptNumber(transactionKey: string): Promise<string> {
  if (!/^(?:utility|membership|mobile|card|creator-fee):[0-9a-f-]{36}$/i.test(transactionKey)) {
    throw new RangeError("A valid Monetise transaction reference is required.");
  }
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${transactionKey}))`);
    const existing = await tx.execute(sql`
      SELECT receipt_number FROM monetix_receipt_numbers WHERE transaction_key = ${transactionKey} LIMIT 1
    `);
    if (existing.rows[0]) return formatMonetixReceiptNumber(Number(existing.rows[0].receipt_number));
    const created = await tx.execute(sql`
      INSERT INTO monetix_receipt_numbers (transaction_key, receipt_number)
      VALUES (${transactionKey}, nextval('monetix_receipt_number_seq'))
      RETURNING receipt_number
    `);
    const receiptNumber = Number(created.rows[0]?.receipt_number);
    return formatMonetixReceiptNumber(receiptNumber);
  });
}
