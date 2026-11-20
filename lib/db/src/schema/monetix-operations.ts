import { createInsertSchema } from "drizzle-zod";
import {
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const radioOwnerApplicationsTable = pgTable(
  "radio_owner_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactName: text("contact_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    stationName: text("station_name").notNull(),
    mediaType: text("media_type")
      .$type<"radio" | "tv" | "both">()
      .notNull()
      .default("radio"),
    country: text("country").notNull(),
    website: text("website"),
    message: text("message"),
    status: text("status")
      .$type<"pending" | "approved" | "rejected" | "suspended">()
      .notNull()
      .default("pending"),
    stationSlug: text("station_slug"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("radio_owner_applications_status_created_idx").on(table.status, table.createdAt),
    index("radio_owner_applications_email_idx").on(table.email),
  ],
);

export const siteContentTable = pgTable("site_content", {
  key: text("key").primaryKey(),
  page: text("page").notNull(),
  label: text("label").notNull(),
  value: text("value").notNull(),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const supportConversationsTable = pgTable(
  "support_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contactName: text("contact_name").notNull(),
    contactEmail: text("contact_email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    status: text("status").$type<"open" | "closed">().notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("support_conversations_status_last_message_idx").on(table.status, table.lastMessageAt),
  ],
);

export const supportMessagesTable = pgTable(
  "support_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => supportConversationsTable.id, { onDelete: "cascade" }),
    sender: text("sender").$type<"visitor" | "admin">().notNull(),
    senderId: text("sender_id"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (table) => [
    index("support_messages_conversation_created_idx").on(table.conversationId, table.createdAt),
    index("support_messages_conversation_unread_idx").on(table.conversationId, table.readAt),
  ],
);

export const insertRadioOwnerApplicationSchema = createInsertSchema(
  radioOwnerApplicationsTable,
).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSiteContentSchema = createInsertSchema(siteContentTable).omit({
  updatedAt: true,
});
export const insertSupportConversationSchema = createInsertSchema(
  supportConversationsTable,
).omit({ id: true, createdAt: true, lastMessageAt: true });
export const insertSupportMessageSchema = createInsertSchema(supportMessagesTable).omit({
  id: true,
  createdAt: true,
});

export type RadioOwnerApplication = typeof radioOwnerApplicationsTable.$inferSelect;
export type InsertRadioOwnerApplication = z.infer<typeof insertRadioOwnerApplicationSchema>;
export type SiteContent = typeof siteContentTable.$inferSelect;
export type InsertSiteContent = z.infer<typeof insertSiteContentSchema>;
export type SupportConversation = typeof supportConversationsTable.$inferSelect;
export type SupportMessage = typeof supportMessagesTable.$inferSelect;
