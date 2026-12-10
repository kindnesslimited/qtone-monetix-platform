import { createInsertSchema } from "drizzle-zod";
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const listenerPurchasesTable = pgTable(
  "listener_purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    idempotencyKey: text("idempotency_key").notNull(),
    stationSlug: text("station_slug").notNull(),
    payerHash: text("payer_hash").notNull(),
    payerEmail: text("payer_email"),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    country: text("country").notNull(),
    collectionMethod: text("collection_method").notNull(),
    collectionProvider: text("collection_provider").$type<"besoft" | "playpawa">().notNull().default("besoft"),
    ownerAllocationMinor: integer("owner_allocation_minor").notNull(),
    monetixAllocationMinor: integer("monetix_allocation_minor").notNull(),
    providerFeeMinor: integer("provider_fee_minor"),
    providerTransactionId: text("provider_transaction_id"),
    providerTransferId: text("provider_transfer_id"),
    providerTransferReference: text("provider_transfer_reference"),
    status: text("status")
      .$type<"pending" | "succeeded" | "failed">()
      .notNull()
      .default("pending"),
    settlementStatus: text("settlement_status")
      .$type<"pending" | "processing" | "paid" | "failed" | "review">()
      .notNull()
      .default("pending"),
    checkoutTokenHash: text("checkout_token_hash").notNull(),
    accessCodeHash: text("access_code_hash"),
    accessCodeCipher: text("access_code_cipher"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("listener_purchases_idempotency_key_uidx").on(table.idempotencyKey),
    uniqueIndex("listener_purchases_provider_transaction_id_uidx").on(table.providerTransactionId),
    index("listener_purchases_station_status_idx").on(table.stationSlug, table.status),
    index("listener_purchases_expiry_idx").on(table.expiresAt),
    index("listener_purchases_recovery_idx").on(table.payerEmail, table.payerHash, table.expiresAt),
  ],
);

export const listenerAccessRecoveryChallengesTable = pgTable(
  "listener_access_recovery_challenges",
  {
    id: uuid("id").primaryKey(),
    email: text("email").notNull(),
    payerHash: text("payer_hash").notNull(),
    otpHash: text("otp_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("listener_access_recovery_expiry_idx").on(table.expiresAt),
    index("listener_access_recovery_email_idx").on(table.email, table.createdAt),
  ],
);

export const listenerSessionsTable = pgTable(
  "listener_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => listenerPurchasesTable.id, { onDelete: "cascade" }),
    sessionTokenHash: text("session_token_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("listener_sessions_purchase_id_uidx").on(table.purchaseId),
    uniqueIndex("listener_sessions_token_hash_uidx").on(table.sessionTokenHash),
    index("listener_sessions_expiry_idx").on(table.expiresAt),
  ],
);

export const listenerAuthNoncesTable = pgTable(
  "listener_auth_nonces",
  {
    nonce: text("nonce").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("listener_auth_nonces_expiry_idx").on(table.expiresAt)],
);

export const insertListenerPurchaseSchema = createInsertSchema(
  listenerPurchasesTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertListenerPurchase = z.infer<typeof insertListenerPurchaseSchema>;
export type ListenerPurchase = typeof listenerPurchasesTable.$inferSelect;
export const insertListenerAccessRecoveryChallengeSchema = createInsertSchema(
  listenerAccessRecoveryChallengesTable,
).omit({ createdAt: true });
export type InsertListenerAccessRecoveryChallenge = z.infer<typeof insertListenerAccessRecoveryChallengeSchema>;
export type ListenerAccessRecoveryChallenge = typeof listenerAccessRecoveryChallengesTable.$inferSelect;
export type ListenerSession = typeof listenerSessionsTable.$inferSelect;
