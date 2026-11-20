import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { qtoneCreatorsTable } from "./qtone";
import { monetixWhatsAppNumberRequestsTable } from "./monetix-whatsapp-requests";

export const monetixWhatsAppNumbersTable = pgTable("monetix_whatsapp_numbers", {
  id: uuid("id").primaryKey().defaultRandom(),
  creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id),
  requestId: uuid("request_id").notNull().references(() => monetixWhatsAppNumberRequestsTable.id),
  wabaId: text("waba_id").notNull(),
  phoneNumberId: text("phone_number_id").notNull(),
  phoneCiphertext: text("phone_ciphertext").notNull(),
  businessDisplayName: text("business_display_name").notNull(),
  status: text("status").$type<"active" | "suspended" | "disconnected">().notNull(),
  providerStatus: text("provider_status").notNull(),
  qualityRating: text("quality_rating"),
  lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }).notNull(),
  assignedBy: text("assigned_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("monetix_wa_number_provider_uidx").on(table.phoneNumberId),
  uniqueIndex("monetix_wa_number_request_uidx").on(table.requestId),
  uniqueIndex("monetix_wa_number_open_creator_uidx").on(table.creatorId).where(sql`status <> 'disconnected'`),
  index("monetix_wa_number_creator_idx").on(table.creatorId),
]);

export const insertMonetixWhatsAppNumberSchema = createInsertSchema(monetixWhatsAppNumbersTable).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type MonetixWhatsAppNumber = typeof monetixWhatsAppNumbersTable.$inferSelect;
