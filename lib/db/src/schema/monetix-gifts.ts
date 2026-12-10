import { index, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const monetixAdminGiftsTable = pgTable(
  "monetix_admin_gifts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    giftName: text("gift_name").notNull(),
    amount: numeric("amount", { precision: 20, scale: 6 }).notNull(),
    countryCode: text("country_code").notNull(),
    currencyCode: text("currency_code").notNull(),
    provider: text("provider").notNull(),
    debitMethod: text("debit_method").notNull(),
    creditMethod: text("credit_method").notNull(),
    payerPhoneCipher: text("payer_phone_cipher").notNull(),
    recipientPhoneCipher: text("recipient_phone_cipher").notNull(),
    maskedPayerPhone: text("masked_payer_phone").notNull(),
    maskedRecipientPhone: text("masked_recipient_phone").notNull(),
    status: text("status")
      .$type<"draft" | "starting" | "awaiting_payer" | "processing" | "paid" | "failed" | "review">()
      .notNull()
      .default("draft"),
    idempotencyKey: text("idempotency_key").notNull(),
    providerTransactionId: text("provider_transaction_id"),
    providerStatus: text("provider_status"),
    debitReference: text("debit_reference"),
    creditReference: text("credit_reference"),
    failureCode: text("failure_code"),
    requestedBy: text("requested_by").notNull(),
    startedBy: text("started_by"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("monetix_admin_gift_idempotency_uidx").on(table.idempotencyKey),
    index("monetix_admin_gift_status_date_idx").on(table.status, table.requestedAt),
  ],
);
