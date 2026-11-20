import { pgTable, uuid, text, integer, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

export const monetixCardPassesTable = pgTable("monetix_card_passes", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull(),
  countryCode: text("country_code").notNull(),
  checkoutSessionId: text("checkout_session_id"),
  paymentIntentId: text("payment_intent_id"),
  status: text("status").$type<"pending" | "paid" | "expired" | "refunded">().notNull().default("pending"),
  amountMinor: integer("amount_minor").notNull().default(100),
  currency: text("currency").notNull().default("eur"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("monetix_card_checkout_unique").on(table.checkoutSessionId),
  index("monetix_card_user_expiry_idx").on(table.userId, table.accessExpiresAt),
]);

export const monetixStripeWebhooksTable = pgTable("monetix_stripe_webhooks", {
  url: text("url").primaryKey(),
  stripeAccountId: text("stripe_account_id").notNull(),
  endpointId: text("endpoint_id").notNull(),
  secretCipher: text("secret_cipher").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertMonetixCardPassSchema = createInsertSchema(monetixCardPassesTable).omit({ id: true, createdAt: true });
export type MonetixCardPass = typeof monetixCardPassesTable.$inferSelect;

export const monetixFreeTrialsTable = pgTable("monetix_free_trials", {
  userId: text("user_id").primaryKey(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
