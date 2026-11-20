import { pgTable, text, uuid, timestamp, integer, uniqueIndex, index, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { qtoneUtilityOrdersTable } from "./qtone-utilities";

export const qtoneSmsSettingsTable = pgTable("qtone_sms_settings", {
  id: text("id").primaryKey(),
  senderId: text("sender_id").$type<"IZERE" | "BEPAY">().notNull().default("IZERE"),
  phoneOtpSmsEnabled: boolean("phone_otp_sms_enabled").notNull().default(true),
  phoneOtpWhatsAppEnabled: boolean("phone_otp_whatsapp_enabled").notNull().default(true),
  phoneOtpSmsTemplate: text("phone_otp_sms_template").notNull()
    .default("QTONE code: {{code}}. Expires in 10 minutes. Do not share this code."),
  emailOtpSubject: text("email_otp_subject").notNull().default("Your QTONE sign-in code"),
  emailOtpTemplate: text("email_otp_template").notNull()
    .default("Your QTONE sign-in code is {{code}}. It expires in 10 minutes. Do not share it. If you did not request it, ignore this message."),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const qtoneReceiptSmsTable = pgTable("qtone_receipt_sms", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id").notNull().references(() => qtoneUtilityOrdersTable.id),
  senderId: text("sender_id").$type<"IZERE" | "BEPAY">().notNull(),
  provider: text("provider").$type<"galaxy" | "swiftcome">().notNull().default("galaxy"),
  status: text("status").$type<"sending" | "submitted" | "failed" | "unknown">().notNull(),
  messageHash: text("message_hash").notNull(),
  attempts: integer("attempts").notNull().default(1),
  httpStatus: integer("http_status"),
  failureCode: text("failure_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("qtone_receipt_sms_order_uidx").on(table.orderId),
  index("qtone_receipt_sms_status_updated_idx").on(table.status, table.updatedAt),
]);
export const insertQtoneSmsSettingsSchema = createInsertSchema(qtoneSmsSettingsTable);
export const insertQtoneReceiptSmsSchema = createInsertSchema(qtoneReceiptSmsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type QtoneSmsSettings = typeof qtoneSmsSettingsTable.$inferSelect;
export type QtoneReceiptSms = typeof qtoneReceiptSmsTable.$inferSelect;
