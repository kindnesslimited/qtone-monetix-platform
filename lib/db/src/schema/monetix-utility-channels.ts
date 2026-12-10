import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export type MonetixUtilityInteraction = {
  at: string;
  action: string;
  status?: string;
};

/** Versioned administrator-edited customer copy for the Monetise WhatsApp/USSD flow. */
export const monetixUtilityChatCopyTable = pgTable("monetix_utility_chat_copy", {
  version: serial("version").primaryKey(),
  messages: jsonb("messages").$type<Record<string, Record<string, string>>>().notNull(),
  actorId: text("actor_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const monetixUtilityChannelSessionsTable = pgTable(
  "monetix_utility_channel_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channel: text("channel").$type<"ussd" | "whatsapp">().notNull(),
    externalSessionId: text("external_session_id").notNull(),
    phoneHash: text("phone_hash").notNull(),
    phoneCipher: text("phone_cipher").notNull(),
    maskedPhone: text("masked_phone").notNull(),
    countryCode: text("country_code"),
    networkCode: text("network_code"),
    status: text("status")
      .$type<"active" | "payment_pending" | "completed" | "failed" | "cancelled" | "timed_out" | "support">()
      .notNull()
      .default("active"),
    step: text("step").notNull().default("menu"),
    selectedService: text("selected_service"),
    utilityOrderId: text("utility_order_id"),
    stateCipher: text("state_cipher"),
    interactionHistory: jsonb("interaction_history")
      .$type<MonetixUtilityInteraction[]>()
      .notNull()
      .default([]),
    billingStatus: text("billing_status")
      .$type<"non_billable" | "billable">()
      .notNull()
      .default("non_billable"),
    billingAmount: integer("billing_amount").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    lastInteractionAt: timestamp("last_interaction_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    billedAt: timestamp("billed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("monetix_utility_channel_session_key_uidx").on(table.channel, table.externalSessionId),
    index("monetix_utility_channel_session_status_date_idx").on(table.channel, table.status, table.startedAt),
    index("monetix_utility_channel_session_order_idx").on(table.utilityOrderId),
    index("monetix_utility_channel_session_phone_idx").on(table.phoneHash),
  ],
);

export const monetixUtilityChannelMessagesTable = pgTable(
  "monetix_utility_channel_messages",
  {
    providerMessageId: text("provider_message_id").primaryKey(),
    phoneHash: text("phone_hash").notNull(),
    phoneCipher: text("phone_cipher").notNull(),
    messageCipher: text("message_cipher").notNull(),
    responseCipher: text("response_cipher"),
    status: text("status")
      .$type<"pending" | "processing" | "processed" | "failed">()
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    failureCode: text("failure_code"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("monetix_utility_channel_message_queue_idx").on(table.status, table.receivedAt),
    index("monetix_utility_channel_message_phone_idx").on(table.phoneHash, table.receivedAt),
  ],
);

export const monetixUtilityChannelSupportTable = pgTable(
  "monetix_utility_channel_support",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channel: text("channel").$type<"ussd" | "whatsapp">().notNull(),
    sessionId: uuid("session_id").references(() => monetixUtilityChannelSessionsTable.id, { onDelete: "set null" }),
    phoneCipher: text("phone_cipher").notNull(),
    maskedPhone: text("masked_phone").notNull(),
    messageCipher: text("message_cipher").notNull(),
    status: text("status").$type<"open" | "resolved">().notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("monetix_utility_channel_support_status_date_idx").on(table.status, table.createdAt),
  ],
);

export const monetixUtilityChannelLocksTable = pgTable(
  "monetix_utility_channel_locks",
  {
    lockKey: text("lock_key").primaryKey(),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }).notNull(),
  },
);

export const insertMonetixUtilityChannelSessionSchema = createInsertSchema(monetixUtilityChannelSessionsTable)
  .omit({ id: true, createdAt: true, updatedAt: true });
export type InsertMonetixUtilityChannelSession = z.infer<typeof insertMonetixUtilityChannelSessionSchema>;
export type MonetixUtilityChannelSession = typeof monetixUtilityChannelSessionsTable.$inferSelect;

export const insertMonetixUtilityChannelMessageSchema = createInsertSchema(monetixUtilityChannelMessagesTable)
  .omit({ receivedAt: true, processedAt: true, updatedAt: true });
export type InsertMonetixUtilityChannelMessage = z.infer<typeof insertMonetixUtilityChannelMessageSchema>;
export type MonetixUtilityChannelMessage = typeof monetixUtilityChannelMessagesTable.$inferSelect;

export const insertMonetixUtilityChannelSupportSchema = createInsertSchema(monetixUtilityChannelSupportTable)
  .omit({ id: true, createdAt: true, updatedAt: true });
export type InsertMonetixUtilityChannelSupport = z.infer<typeof insertMonetixUtilityChannelSupportSchema>;
export type MonetixUtilityChannelSupport = typeof monetixUtilityChannelSupportTable.$inferSelect;
