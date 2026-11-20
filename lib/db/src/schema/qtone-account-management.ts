import { pgTable, text, timestamp, uuid, integer, uniqueIndex, index } from "drizzle-orm/pg-core";

export const qtoneAccountRemovalsTable = pgTable("qtone_account_removals", {
  userId: text("user_id").primaryKey(),
  actorId: text("actor_id").notNull(),
  reason: text("reason").notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
});
export const qtoneMemberProfilesTable = pgTable("qtone_member_profiles", {
  userId: text("user_id").primaryKey(),
  displayName: text("display_name").notNull().default(""),
  bio: text("bio").notNull().default(""),
  avatarUrl: text("avatar_url"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const qtoneMembershipAllocationsTable = pgTable("qtone_membership_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id").notNull(),
  beneficiary: text("beneficiary").$type<"creator" | "besoft" | "siga">().notNull(),
  amountRwf: integer("amount_rwf").notNull(),
  destinationCipher: text("destination_cipher").notNull(),
  status: text("status").$type<"allocated" | "received" | "refunded">().notNull().default("allocated"),
  receiptReference: text("receipt_reference"),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("qtone_membership_beneficiary_idx").on(t.orderId, t.beneficiary),
  index("qtone_membership_receipts_idx").on(t.beneficiary, t.status),
]);
