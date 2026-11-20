import { sql } from "drizzle-orm";
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { qtoneCreatorsTable } from "./qtone";

export type MonetixWhatsAppRequestStatus =
  | "request_submitted"
  | "pending_admin_review"
  | "approved"
  | "registration_in_progress"
  | "awaiting_verification"
  | "pending_meta_approval"
  | "active"
  | "rejected"
  | "suspended"
  | "disconnected";

const openRequest = sql`status NOT IN ('rejected', 'disconnected')`;

export const monetixWhatsAppNumberRequestsTable = pgTable(
  "monetix_whatsapp_number_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    phoneCiphertext: text("phone_ciphertext").notNull(),
    phoneHash: text("phone_hash").notNull(),
    countryCode: text("country_code").notNull(),
    businessDisplayName: text("business_display_name").notNull(),
    businessDescription: text("business_description").notNull(),
    additionalInfo: text("additional_info"),
    status: text("status")
      .$type<MonetixWhatsAppRequestStatus>()
      .notNull()
      .default("request_submitted"),
    statusMessage: text("status_message"),
    adminNote: text("admin_note"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("monetix_wa_open_creator_uidx").on(table.creatorId).where(openRequest),
    uniqueIndex("monetix_wa_open_phone_hash_uidx").on(table.phoneHash).where(openRequest),
    index("monetix_wa_status_created_idx").on(table.status, table.createdAt),
    index("monetix_wa_creator_created_idx").on(table.creatorId, table.createdAt),
  ],
);

export const monetixWhatsAppNumberRequestEventsTable = pgTable(
  "monetix_whatsapp_number_request_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => monetixWhatsAppNumberRequestsTable.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").notNull(),
    actorRole: text("actor_role").$type<"creator" | "admin" | "system">().notNull(),
    action: text("action").$type<"request_submitted" | "status_changed" | "review_updated">().notNull(),
    fromStatus: text("from_status").$type<MonetixWhatsAppRequestStatus>(),
    toStatus: text("to_status").$type<MonetixWhatsAppRequestStatus>().notNull(),
    internalNote: text("internal_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("monetix_wa_request_events_idx").on(table.requestId, table.createdAt)],
);
