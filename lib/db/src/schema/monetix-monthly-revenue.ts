import { pgTable, uuid, text, bigint, jsonb, timestamp, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// Approved statements and manual transfer evidence are append-only. No route
// updates/deletes them; provider reconciliation changes block further payment.
export const monetixMonthlyStatementsTable = pgTable("monetix_monthly_statements", {
  month: text("month").primaryKey(),
  statementHash: text("statement_hash").notNull(),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
  approvedBy: text("approved_by").notNull(),
  approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
});
export const monetixMonthlyPaymentsTable = pgTable("monetix_monthly_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  month: text("month").notNull().references(() => monetixMonthlyStatementsTable.month),
  recipientKey: text("recipient_key").notNull(),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  reference: text("reference").notNull().unique(),
  evidenceNote: text("evidence_note").notNull(),
  recordedBy: text("recorded_by").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("monetix_monthly_payments_month_idx").on(t.month)]);
export const monetixOtherIncomeTable = pgTable("monetix_other_income", {
  id: uuid("id").primaryKey().defaultRandom(),
  countryCode: text("country_code").notNull(),
  currency: text("currency").notNull(),
  category: text("category").notNull(),
  paymentMethod: text("payment_method").notNull(),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  reference: text("reference").notNull().unique(),
  evidenceNote: text("evidence_note").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  recordedBy: text("recorded_by").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertMonetixOtherIncomeSchema = createInsertSchema(monetixOtherIncomeTable).omit({ id: true, recordedAt: true });
