import { pgTable, text, integer, boolean, timestamp, uuid, jsonb, index } from "drizzle-orm/pg-core";

export const companyPaymentSettingsTable = pgTable("company_payment_settings", {
  id: text("id").primaryKey(),
  version: integer("version").notNull().default(0),
  active: boolean("active").notNull().default(false),
  configCipher: text("config_cipher").notNull(),
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
});
export const companyPaymentProposalsTable = pgTable("company_payment_proposals", {
  id: uuid("id").primaryKey(),
  scope: text("scope").notNull(),
  actorId: text("actor_id").notNull(),
  emailHash: text("email_hash").notNull(),
  baseVersion: integer("base_version").notNull(),
  configCipher: text("config_cipher").notNull(),
  codeHash: text("code_hash").notNull(),
  status: text("status").notNull(),
  attempts: integer("attempts").notNull().default(0),
  ip: text("ip").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [index("company_payment_proposal_actor_date_idx").on(table.actorId, table.createdAt)]);
export const companyFinanceAuditTable = pgTable("company_finance_audit", {
  id: uuid("id").primaryKey().defaultRandom(),
  scope: text("scope").notNull(),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  ip: text("ip").notNull(),
  detailsCipher: text("details_cipher").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const companyFinanceOutboxTable = pgTable("company_finance_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  messageCipher: text("message_cipher").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const companyUtilityLedgerTable = pgTable("company_utility_ledger", {
  orderId: uuid("order_id").primaryKey(),
  policyVersion: integer("policy_version").notNull(),
  category: text("category").notNull(),
  serviceAmount: integer("service_amount").notNull(),
  collectedAmount: integer("collected_amount").notNull(),
  supplierCost: integer("supplier_cost"),
  costReference: text("cost_reference"),
  amounts: jsonb("amounts").$type<Record<string, string>>().notNull(),
  status: text("status").notNull(),
  collectionReference: text("collection_reference").notNull(),
  deliveryReference: text("delivery_reference").notNull(),
  policyCipher: text("policy_cipher").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const companySettlementsTable = pgTable("company_settlements", {
  id: uuid("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  policyVersion: integer("policy_version").notNull(),
  approvedBy: text("approved_by").notNull(),
  amount: integer("amount").notNull(),
  amounts: jsonb("amounts").$type<Record<string, number>>().notNull(),
  payerLast4: text("payer_last4").notNull(),
  snapshotCipher: text("snapshot_cipher").notNull(),
  evidence: jsonb("evidence").$type<Record<string, {
    state: string; reference: string | null; recordedAt?: string | null; confirmedAt?: string | null;
    recipientWalletConfirmed?: boolean;
    providerDisbursementConfirmed?: boolean;
  }>>().notNull().default({}),
  status: text("status").notNull(),
  providerReference: text("provider_reference"),
  failureCode: text("failure_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
