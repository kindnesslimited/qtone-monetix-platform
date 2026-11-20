import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

// One immutable routing snapshot per logical collection. Never reuse an old
// collect-only attempt to submit a new debit-and-credit request.
export const besoftCollectionsTable = pgTable("besoft_collections", {
  requestKey: text("request_key").primaryKey(),
  routingCipher: text("routing_cipher").notNull(),
  debitReference: text("debit_reference"),
  creditReference: text("credit_reference"),
  debitStatus: text("debit_status").notNull().default("pending"),
  creditStatus: text("credit_status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
}, t => [uniqueIndex("besoft_collection_debit_reference_idx").on(t.debitReference)]);
