/** Read-only diagnostics: never debit, credit, vend, or print customer/token data. */
import { and, desc, eq } from "drizzle-orm";
import { db, pool, qtoneUtilityOrdersTable as orders } from "@workspace/db";
import { getEfasheVendStatus } from "../src/lib/qtone-utilities-provider";
async function main() {
  const transactionIndex = process.argv.indexOf("--transaction");
  const transaction = transactionIndex >= 0 ? process.argv[transactionIndex + 1] : undefined;
  const amountIndex = process.argv.indexOf("--amount");
  const amount = amountIndex >= 0 ? Number(process.argv[amountIndex + 1]) : NaN;
  if (transaction && (!/^[a-z0-9-]{1,150}$/i.test(transaction) || !Number.isSafeInteger(amount) || amount <= 0)) throw new Error("Invalid read-only check arguments.");
  const rows = transaction ? [{ trx: transaction, amount }] : await db.select({ trx: orders.efasheTransactionId, amount: orders.amount })
    .from(orders).where(and(eq(orders.verticalId, "electricity"), eq(orders.status, "delivered")))
    .orderBy(desc(orders.createdAt)).limit(3);
  const results: object[] = [];
  for (const row of rows) {
    if (!row.trx) continue;
    try {
      const status = await getEfasheVendStatus(row.trx);
      results.push({
        verifiedOriginalPurchase: status.trxId === row.trx && status.amount === row.amount && status.trxStatusId === "successful",
        tokenProvided: Boolean(status.spVendInfo.voucher), supplierReceiptProvided: Boolean(status.spVendInfo.receiptNo),
        ebmInvoiceProvided: Boolean(status.ebmInvoice),
      });
    } catch { results.push({ statusCheckUnavailable: true }); }
  }
  console.log(JSON.stringify({ deliveredElectricityPurchasesChecked: results.length, results }));
}
main().catch(() => { console.error("Read-only electricity invoice check unavailable."); process.exitCode = 1; })
  .finally(() => pool.end());
