import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const monetixPlayPawaTestsTable = pgTable(
  "monetix_playpawa_tests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    phoneCipher: text("phone_cipher").notNull(),
    maskedPhone: text("masked_phone").notNull(),
    requestKey: text("request_key").notNull(),
    status: text("status")
      .$type<"starting" | "awaiting_payer" | "processing" | "paid" | "failed" | "review">()
      .notNull()
      .default("starting"),
    providerStatus: text("provider_status"),
    collectionId: text("collection_id"),
    collectionReference: text("collection_reference"),
    collectionStatus: text("collection_status"),
    collectionTransferId: text("collection_transfer_id"),
    collectionTransferReference: text("collection_transfer_reference"),
    collectionTransferStatus: text("collection_transfer_status"),
    collectionNetworkReference: text("collection_network_reference"),
    cashbackTransferId: text("cashback_transfer_id"),
    cashbackTransferReference: text("cashback_transfer_reference"),
    cashbackTransferStatus: text("cashback_transfer_status"),
    cashbackNetworkReference: text("cashback_network_reference"),
    failureCode: text("failure_code"),
    requestedBy: text("requested_by").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("monetix_playpawa_tests_request_key_uidx").on(table.requestKey),
    index("monetix_playpawa_tests_status_date_idx").on(table.status, table.requestedAt),
  ],
);
