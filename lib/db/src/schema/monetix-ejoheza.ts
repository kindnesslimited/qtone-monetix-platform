import { pgTable, uuid, text, integer, timestamp, serial, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { qtoneUtilityOrdersTable } from "./qtone-utilities";

/** Append-only settings versions: changing a receiver never redirects existing purchases. */
export const monetixEjohezaSettingsTable = pgTable("monetix_ejoheza_settings", {
  version: serial("version").primaryKey(),
  receiverCipher: text("receiver_cipher").notNull(),
  actorId: text("actor_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertMonetixEjohezaSettingsSchema = createInsertSchema(monetixEjohezaSettingsTable);
export type MonetixEjohezaSettings = typeof monetixEjohezaSettingsTable.$inferSelect;

/** One reward election per order; provider proof, not checkout acceptance, increases savings. */
export const monetixEjohezaLedgerTable = pgTable("monetix_ejoheza_ledger", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id").notNull().references(() => qtoneUtilityOrdersTable.id),
  payerHash: text("payer_hash").notNull(),
  payerCipher: text("payer_cipher").notNull(),
  customerNameCipher: text("customer_name_cipher"),
  receiverCipher: text("receiver_cipher").notNull(),
  settingsVersion: integer("settings_version").notNull(),
  amount: integer("amount").notNull(),
  status: text("status").$type<"pending" | "collected" | "failed" | "review">().notNull().default("pending"),
  mobileMoneyReference: text("mobile_money_reference"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("monetix_ejoheza_order_unique").on(table.orderId),
  index("monetix_ejoheza_payer_date").on(table.payerHash, table.createdAt),
]);
export const insertMonetixEjohezaLedgerSchema = createInsertSchema(monetixEjohezaLedgerTable);
export type MonetixEjohezaLedger = typeof monetixEjohezaLedgerTable.$inferSelect;

export const monetixEjohezaReportAccessTable = pgTable("monetix_ejoheza_report_access", {
  id: uuid("id").primaryKey().defaultRandom(),
  payerHash: text("payer_hash").notNull(),
  ipHash: text("ip_hash").notNull(),
  codeHash: text("code_hash").notNull(),
  tokenHash: text("token_hash"),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("monetix_ejoheza_report_phone").on(table.payerHash, table.createdAt),
  index("monetix_ejoheza_report_ip").on(table.ipHash, table.createdAt),
  uniqueIndex("monetix_ejoheza_report_token").on(table.tokenHash),
]);
export const insertMonetixEjohezaReportAccessSchema = createInsertSchema(monetixEjohezaReportAccessTable);
export type MonetixEjohezaReportAccess = typeof monetixEjohezaReportAccessTable.$inferSelect;
