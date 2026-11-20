import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { QtoneSocialLinkRecord } from "./qtone";

export const qtoneCreatorIdentitiesTable = pgTable(
  "qtone_creator_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    method: text("method").$type<"email" | "phone">().notNull(),
    identityHash: text("identity_hash").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_creator_identity_method_hash_uidx").on(table.method, table.identityHash),
    index("qtone_creator_identity_user_idx").on(table.userId),
  ],
);

export const qtoneAuthChallengesTable = pgTable(
  "qtone_auth_challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    method: text("method").$type<"email" | "phone">().notNull(),
    identifier: text("identifier").notNull(),
    identifierHash: text("identifier_hash").notNull(),
    deliveryChannel: text("delivery_channel").$type<"sms" | "whatsapp">().notNull().default("sms"),
    codeHash: text("code_hash").notNull(),
    status: text("status")
      .$type<"awaiting_payment" | "awaiting_otp" | "sending_sms" | "verified" | "failed">()
      .notNull(),
    attempts: integer("attempts").notNull().default(0),
    providerTransactionId: text("provider_transaction_id"),
    feePaymentId: uuid("fee_payment_id"),
    linkUserId: text("link_user_id"),
    utilityOrderId: uuid("utility_order_id"),
    requestIpHash: text("request_ip_hash"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("qtone_auth_challenge_identifier_idx").on(table.method, table.identifierHash, table.createdAt),
    index("qtone_auth_challenge_expiry_idx").on(table.expiresAt),
  ],
);

export const qtoneCreatorSessionsTable = pgTable(
  "qtone_creator_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    sessionTokenHash: text("session_token_hash").notNull(),
    deviceHash: text("device_hash"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_creator_session_token_hash_uidx").on(table.sessionTokenHash),
    index("qtone_creator_session_user_expiry_idx").on(table.userId, table.expiresAt),
    index("qtone_creator_session_device_expiry_idx").on(table.deviceHash, table.expiresAt),
  ],
);

export const qtoneCreatorInvitationsTable = pgTable(
  "qtone_creator_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    handle: text("handle").notNull(),
    displayName: text("display_name").notNull(),
    bio: text("bio").notNull().default(""),
    countryCode: text("country_code").notNull(),
    primaryCategory: text("primary_category").notNull(),
    socialLinks: jsonb("social_links").$type<QtoneSocialLinkRecord[]>().notNull().default([]),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    status: text("status")
      .$type<"unclaimed" | "claimed" | "active" | "suspended">()
      .notNull()
      .default("unclaimed"),
    userId: text("user_id"),
    creatorId: uuid("creator_id"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("qtone_creator_invitation_handle_uidx").on(table.handle),
    uniqueIndex("qtone_creator_invitation_email_uidx").on(table.contactEmail),
    uniqueIndex("qtone_creator_invitation_phone_uidx").on(table.contactPhone),
    index("qtone_creator_invitation_status_created_idx").on(table.status, table.createdAt),
    index("qtone_creator_invitation_user_idx").on(table.userId),
  ],
);

export const qtoneCreatorFeePaymentsTable = pgTable(
  "qtone_creator_fee_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id"),
    challengeId: uuid("challenge_id"),
    feeType: text("fee_type").$type<"phone_login" | "payout_verification">().notNull(),
    countryCode: text("country_code").notNull(),
    currencyCode: text("currency_code").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    payerHash: text("payer_hash").notNull(),
    paymentMethod: text("payment_method").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    providerTransactionId: text("provider_transaction_id"),
    providerFeeMinor: integer("provider_fee_minor"),
    status: text("status").$type<"pending" | "succeeded" | "failed">().notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("qtone_creator_fee_idempotency_uidx").on(table.idempotencyKey),
    index("qtone_creator_fee_user_created_idx").on(table.userId, table.createdAt),
    index("qtone_creator_fee_status_created_idx").on(table.status, table.createdAt),
  ],
);

export const qtoneCreatorPayoutFeeRulesTable = pgTable(
  "qtone_creator_payout_fee_rules",
  {
    countryCode: text("country_code").primaryKey(),
    countryName: text("country_name").notNull(),
    currencyCode: text("currency_code").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currencyExponent: integer("currency_exponent").notNull().default(0),
    paymentMethod: text("payment_method").notNull().default(""),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
);

export const qtoneCreatorPayoutVerificationsTable = pgTable(
  "qtone_creator_payout_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    countryCode: text("country_code").notNull(),
    currencyCode: text("currency_code").notNull(),
    payoutMethod: text("payout_method").notNull(),
    phoneCiphertext: text("phone_ciphertext").notNull(),
    phoneHash: text("phone_hash").notNull(),
    feePaymentId: uuid("fee_payment_id").notNull(),
    status: text("status").$type<"pending" | "verified" | "failed">().notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("qtone_creator_payout_user_country_phone_uidx").on(
      table.userId,
      table.countryCode,
      table.phoneHash,
    ),
    index("qtone_creator_payout_user_status_idx").on(table.userId, table.status),
  ],
);
