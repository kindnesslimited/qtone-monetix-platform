import { createInsertSchema } from "drizzle-zod";
import { index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { qtoneUtilityOrdersTable } from "./qtone-utilities";

export const monetixCashbackPoliciesTable = pgTable("monetix_cashback_policies", {
  version: serial("version").primaryKey(),
  rates: jsonb("rates").$type<Record<string, number>>().notNull(),
  actorId: text("actor_id").notNull(),
  notificationStatus: text("notification_status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertMonetixCashbackPolicySchema = createInsertSchema(monetixCashbackPoliciesTable);
export type MonetixCashbackPolicy = typeof monetixCashbackPoliciesTable.$inferSelect;

export const monetixCashbackApprovalsTable = pgTable("monetix_cashback_approvals", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: text("actor_id").notNull(),
  emailHash: text("email_hash").notNull(),
  baseVersion: integer("base_version").notNull(),
  rates: jsonb("rates").$type<Record<string, number>>().notNull(),
  codeHash: text("code_hash").notNull(),
  status: text("status").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [index("monetix_cashback_approval_actor_date").on(table.actorId, table.createdAt)]);
export const insertMonetixCashbackApprovalSchema = createInsertSchema(monetixCashbackApprovalsTable);

export const monetixCashbackEventsTable = pgTable("monetix_cashback_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id").notNull().references(() => qtoneUtilityOrdersTable.id),
  fingerprint: text("fingerprint").notNull(),
  paymentStatus: text("payment_status").notNull(),
  disbursementStatus: text("disbursement_status").notNull(),
  detailCipher: text("detail_cipher").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("monetix_cashback_event_unique").on(table.orderId, table.fingerprint),
  index("monetix_cashback_event_order_date").on(table.orderId, table.createdAt),
]);
export const insertMonetixCashbackEventSchema = createInsertSchema(monetixCashbackEventsTable);

/** One provider credit can settle only one order. Historical unproven flags never enter this table. */
export const monetixCashbackCreditsTable = pgTable("monetix_cashback_credits", {
  orderId: uuid("order_id").primaryKey().references(() => qtoneUtilityOrdersTable.id),
  transferId: text("transfer_id").notNull(),
  networkReference: text("network_reference").notNull(),
  amount: integer("amount").notNull(),
  recipientCipher: text("recipient_cipher").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("monetix_cashback_transfer_unique").on(table.transferId),
  uniqueIndex("monetix_cashback_network_reference_unique").on(table.networkReference),
]);
export const insertMonetixCashbackCreditSchema = createInsertSchema(monetixCashbackCreditsTable);
