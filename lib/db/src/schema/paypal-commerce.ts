import { pgTable, uuid, text, integer, timestamp, jsonb, uniqueIndex, index } from "drizzle-orm/pg-core";

/** Provider evidence is retained separately from local utility settlement amounts. */
export const paypalCommerceTable = pgTable("paypal_commerce", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull(),
  market: text("market").notNull(),
  kind: text("kind").$type<"utility" | "subscription">().notNull(),
  subjectId: text("subject_id").notNull(),
  providerId: text("provider_id"),
  status: text("status").notNull().default("quoted"),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull().default("USD"),
  localAmount: integer("local_amount"),
  approvalUrl: text("approval_url"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
  evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("paypal_commerce_provider_idx").on(t.providerId),
  index("paypal_commerce_subject_idx").on(t.kind, t.subjectId),
  index("paypal_commerce_status_idx").on(t.status, t.updatedAt),
]);
