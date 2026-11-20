import { pgTable, uuid, text, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { qtoneCreatorsTable, qtoneContentTable } from "./qtone";

export const qtoneFollowsTable = pgTable("qtone_follows", {
  id: uuid("id").primaryKey().defaultRandom(),
  followerUserId: text("follower_user_id").notNull(),
  creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex("qtone_follow_unique").on(t.followerUserId, t.creatorId)]);

export const qtoneReactionsTable = pgTable("qtone_reactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull(),
  contentId: uuid("content_id").notNull().references(() => qtoneContentTable.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"like" | "save">().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex("qtone_reaction_unique").on(t.userId, t.contentId, t.kind)]);

export const qtoneCommentsTable = pgTable("qtone_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull(),
  contentId: uuid("content_id").notNull().references(() => qtoneContentTable.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("qtone_comment_content_idx").on(t.contentId, t.createdAt)]);

export const qtoneMessagesTable = pgTable("qtone_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  senderUserId: text("sender_user_id").notNull(),
  recipientUserId: text("recipient_user_id").notNull(),
  body: text("body").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index("qtone_message_recipient_idx").on(t.recipientUserId, t.createdAt),
  index("qtone_message_sender_idx").on(t.senderUserId, t.createdAt),
]);

export const qtoneWhatsAppSubscriptionsTable = pgTable("qtone_whatsapp_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
  subscriberUserId: text("subscriber_user_id").notNull(),
  phoneCiphertext: text("phone_ciphertext").notNull(),
  phoneHash: text("phone_hash").notNull(),
  consentedAt: timestamp("consented_at", { withTimezone: true }).notNull().defaultNow(),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, t => [
  uniqueIndex("qtone_whatsapp_subscription_creator_user_uidx").on(t.creatorId, t.subscriberUserId),
  index("qtone_whatsapp_subscription_creator_active_idx").on(t.creatorId, t.unsubscribedAt),
  index("qtone_whatsapp_subscription_phone_hash_idx").on(t.phoneHash),
]);

export const qtoneWhatsAppAnnouncementDeliveriesTable = pgTable("qtone_whatsapp_announcement_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  contentId: uuid("content_id").notNull().references(() => qtoneContentTable.id, { onDelete: "cascade" }),
  subscriptionId: uuid("subscription_id").notNull().references(() => qtoneWhatsAppSubscriptionsTable.id, { onDelete: "cascade" }),
  status: text("status").$type<"pending" | "accepted" | "failed">().notNull().default("pending"),
  providerMessageId: text("provider_message_id"),
  failureCode: text("failure_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, t => [
  uniqueIndex("qtone_whatsapp_delivery_content_subscription_uidx").on(t.contentId, t.subscriptionId),
  index("qtone_whatsapp_delivery_content_status_idx").on(t.contentId, t.status),
]);

export const insertQtoneFollowSchema = createInsertSchema(qtoneFollowsTable).omit({ id: true, createdAt: true });
export const insertQtoneReactionSchema = createInsertSchema(qtoneReactionsTable).omit({ id: true, createdAt: true });
export const insertQtoneCommentSchema = createInsertSchema(qtoneCommentsTable).omit({ id: true, createdAt: true });
export const insertQtoneMessageSchema = createInsertSchema(qtoneMessagesTable).omit({ id: true, createdAt: true });
export const insertQtoneWhatsAppSubscriptionSchema = createInsertSchema(qtoneWhatsAppSubscriptionsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type QtoneWhatsAppSubscription = typeof qtoneWhatsAppSubscriptionsTable.$inferSelect;
