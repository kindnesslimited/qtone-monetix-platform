import { pgTable, uuid, text, integer, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

export const monetixMobilePassesTable = pgTable("monetix_mobile_passes", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull(),
  countryCode: text("country_code").notNull(),
  amount: integer("amount").notNull(),
  currency: text("currency").notNull(),
  phoneCipher: text("phone_cipher").notNull(),
  collectionProvider: text("collection_provider").$type<"besoft" | "playpawa">().notNull().default("besoft"),
  status: text("status").$type<"pending" | "paid" | "failed">().notNull().default("pending"),
  providerTransactionId: text("provider_transaction_id"),
  playpawaEvidenceCipher: text("playpawa_evidence_cipher"),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("monetix_mobile_transaction_unique").on(table.providerTransactionId),
  index("monetix_mobile_user_status_idx").on(table.userId, table.status),
]);

export const insertMonetixMobilePassSchema = createInsertSchema(monetixMobilePassesTable).omit({ id: true, createdAt: true });
export type MonetixMobilePass = typeof monetixMobilePassesTable.$inferSelect;
