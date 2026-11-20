import { createInsertSchema } from "drizzle-zod";
import { boolean, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { qtoneCreatorsTable } from "./qtone";

export const qtoneCreatorCommunicationPreferencesTable = pgTable("qtone_creator_communication_preferences", {
  creatorId: uuid("creator_id").primaryKey().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().unique(),
  whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(false),
  whatsappConsentedAt: timestamp("whatsapp_consented_at", { withTimezone: true }),
  smsOptIn: boolean("sms_opt_in").notNull().default(false),
  smsConsentedAt: timestamp("sms_consented_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const qtoneAdminCommunicationCampaignsTable = pgTable("qtone_admin_communication_campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  channels: text("channels").array().$type<Array<"email" | "whatsapp" | "sms">>().notNull(),
  status: text("status").$type<"queued" | "sending" | "complete" | "partial" | "blocked">().notNull().default("queued"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  index("qtone_admin_communication_campaign_status_idx").on(table.status, table.createdAt),
]);

export const qtoneAdminCommunicationDeliveriesTable = pgTable("qtone_admin_communication_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => qtoneAdminCommunicationCampaignsTable.id, { onDelete: "cascade" }),
  creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
  channel: text("channel").$type<"email" | "whatsapp" | "sms">().notNull(),
  status: text("status").$type<"queued" | "sending" | "accepted" | "failed">().notNull().default("queued"),
  providerMessageId: text("provider_message_id"),
  failureCode: text("failure_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("qtone_admin_communication_delivery_campaign_creator_channel_uidx").on(table.campaignId, table.creatorId, table.channel),
  index("qtone_admin_communication_delivery_campaign_channel_status_idx").on(table.campaignId, table.channel, table.status),
]);

export const insertQtoneCreatorCommunicationPreferencesSchema = createInsertSchema(qtoneCreatorCommunicationPreferencesTable).omit({ updatedAt: true });
export const insertQtoneAdminCommunicationCampaignSchema = createInsertSchema(qtoneAdminCommunicationCampaignsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertQtoneAdminCommunicationDeliverySchema = createInsertSchema(qtoneAdminCommunicationDeliveriesTable).omit({ id: true, createdAt: true, updatedAt: true });

export type QtoneCreatorCommunicationPreferences = typeof qtoneCreatorCommunicationPreferencesTable.$inferSelect;
export type QtoneAdminCommunicationCampaign = typeof qtoneAdminCommunicationCampaignsTable.$inferSelect;
export type QtoneAdminCommunicationDelivery = typeof qtoneAdminCommunicationDeliveriesTable.$inferSelect;
