import { sql } from "drizzle-orm";
import { check, integer, pgSequence, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// Keep receipt allocation in the schema source so Publish preserves existing receipts.
// Allocation explicitly calls nextval; the column intentionally has no default.
export const monetixReceiptNumberSequence = pgSequence("monetix_receipt_number_seq", {
  increment: 1,
  minValue: 1,
  maxValue: 99_999,
  startWith: 1,
  cache: 1,
  cycle: false,
});

export const monetixReceiptNumbersTable = pgTable("monetix_receipt_numbers", {
  transactionKey: text("transaction_key").primaryKey(),
  receiptNumber: integer("receipt_number").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  check("monetix_receipt_numbers_receipt_number_check",
    sql`${table.receiptNumber} BETWEEN 1 AND 99999`),
]);
