import { pgTable, uuid, text, integer, timestamp, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

/** Application entitlements, not a duplicate provider product catalog. */
export const qtoneMembershipOrdersTable = pgTable("qtone_membership_orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull(),
  idempotencyKey: uuid("idempotency_key").notNull(),
  method: text("method").$type<"besoft" | "playpawa" | "stripe" | "paypal">().notNull(),
  status: text("status").$type<"pending" | "paid" | "failed" | "refunded" | "review">().notNull().default("pending"),
  localAmountRwf: integer("local_amount_rwf").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull(),
  providerId: text("provider_id"),
  captureId: text("capture_id"),
  approvalUrl: text("approval_url"),
  phoneCipher: text("phone_cipher"),
  evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("qtone_membership_idempotency_idx").on(t.userId, t.idempotencyKey),
  uniqueIndex("qtone_membership_provider_idx").on(t.method, t.providerId),
  index("qtone_membership_user_expiry_idx").on(t.userId, t.accessExpiresAt),
]);
export const insertQtoneMembershipOrderSchema = createInsertSchema(qtoneMembershipOrdersTable)
  .omit({ id: true, createdAt: true, updatedAt: true });
