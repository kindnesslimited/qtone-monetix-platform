import { pgTable, uuid, text, timestamp, boolean, integer, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { qtoneCreatorsTable } from "./qtone";

export const creatorApiAccountsTable = pgTable("creator_api_accounts", {
  creatorId: uuid("creator_id").primaryKey().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
  billingAttemptId: text("billing_attempt_id"),
  checkoutSessionId: text("checkout_session_id"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const creatorApiAppsTable = pgTable("creator_api_apps", {
  id: uuid("id").primaryKey().defaultRandom(),
  creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
  market: text("market").notNull(),
  name: text("name").notNull(),
  websiteUrl: text("website_url").notNull(),
  webhookUrl: text("webhook_url"),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("creator_api_apps_owner_idx").on(t.creatorId)]);
export const creatorApiKeysTable = pgTable("creator_api_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  appId: uuid("app_id").notNull().references(() => creatorApiAppsTable.id, { onDelete: "cascade" }),
  environment: text("environment").$type<"sandbox" | "live">().notNull(),
  keyHash: text("key_hash").notNull(),
  prefix: text("prefix").notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex("creator_api_key_hash_unique").on(t.keyHash)]);
export const creatorApiPaymentsTable = pgTable("creator_api_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  appId: uuid("app_id").notNull().references(() => creatorApiAppsTable.id, { onDelete: "cascade" }),
  environment: text("environment").notNull().default("sandbox"),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull(),
  method: text("method").notNull(),
  reference: text("reference").notNull(),
  countryCode: text("country_code"),
  provider: text("provider"),
  providerTransactionId: text("provider_transaction_id"),
  providerStatus: text("provider_status"),
  providerAttemptedAt: timestamp("provider_attempted_at", { withTimezone: true }),
  providerCheckedAt: timestamp("provider_checked_at", { withTimezone: true }),
  status: text("status").$type<"pending" | "succeeded" | "failed" | "refunded">().notNull().default("pending"),
  idempotencyKey: text("idempotency_key").notNull(),
  requestHash: text("request_hash").notNull(),
  webhookStatus: text("webhook_status").notNull().default("not_sent"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("creator_api_payment_idempotency").on(t.appId, t.environment, t.idempotencyKey),
  index("creator_api_payments_app_date").on(t.appId, t.createdAt),
]);
export const creatorApiAuditTable = pgTable("creator_api_audit", {
  id: uuid("id").primaryKey().defaultRandom(),
  appId: uuid("app_id").notNull().references(() => creatorApiAppsTable.id, { onDelete: "cascade" }),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("creator_api_audit_date_idx").on(t.appId, t.createdAt)]);

export const insertCreatorApiAppSchema = createInsertSchema(creatorApiAppsTable).omit({ id: true, createdAt: true });
export type CreatorApiApp = typeof creatorApiAppsTable.$inferSelect;
export type CreatorApiPayment = typeof creatorApiPaymentsTable.$inferSelect;
