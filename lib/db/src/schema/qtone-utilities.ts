import { sql } from "drizzle-orm";
import {
  index,
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export type QtoneUtilityAmountChoice = {
  amount: number;
  currencyCode: string;
  label?: string;
  bundleId?: string;
  category?: string;
  duration?: string;
  description?: string;
  extraInfoKey?: string;
  selected?: boolean;
};

export type QtoneUtilityReceipt = {
  whatsappReceiptStatus?: "sending" | "accepted" | "failed" | "failed_pdf" | "unknown";
  whatsappReceiptUpdatedAt?: string;
  whatsappReceiptMessageId?: string;
  whatsappReceiptAttemptCount?: number;
  ebmInvoice?: {
    invoiceNumber: string | null; signature: string | null; sdcId: string | null;
    mrc: string | null; tin: string | null; issuedAt: string | null; verificationUrl: string | null;
  } | null;
  ebmCheckedAt?: string;
  accountName: string | null;
  voucher: string | null;
  receiptNumber: string | null;
  units: string | null;
  unitsWorth: number | null;
};

export const qtoneUtilityOrdersTable = pgTable(
  "qtone_utility_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id"),
    market: text("market").$type<"qtone" | "monetix">().notNull().default("qtone"),
    cashbackEvidence: jsonb("cashback_evidence").$type<{
      amount: number; collectionAmount: number; state: "pending" | "paid" | "review";
      reference: string | null;
      mobileMoneyTransactionId?: string | null;
      rewardDestination?: "cashback" | "ejoheza";
      providerTransferState?: "pending" | "succeeded" | "failed" | "review" | null;
      providerTransferReference?: string | null;
      providerDisbursementConfirmed?: boolean;
      recipientWalletConfirmed?: boolean;
      recordedAt?: string;
      confirmedAt?: string | null;
    }>(),
    receiptTokenHash: text("receipt_token_hash").notNull(),
    status: text("status")
      .$type<
        | "quoted"
        | "cancelled"
        | "payment_pending"
        | "fulfilling"
        | "delivered"
        | "payment_failed"
        | "delivery_failed"
      >()
      .notNull()
      .default("quoted"),
    paymentStatus: text("payment_status")
      .$type<"pending" | "succeeded" | "failed" | "review">()
      .notNull()
      .default("pending"),
    collectionProvider: text("collection_provider")
      .$type<"besoft" | "playpawa" | "paypal" | "stripe">()
      .notNull()
      .default("besoft"),
    collectionProviderStatus: text("collection_provider_status"),
    playpawaEvidenceCipher: text("playpawa_evidence_cipher"),
    collectionConfirmed: boolean("collection_confirmed").notNull().default(false),
    collectedAmount: integer("collected_amount"),
    customerChargeAmount: integer("customer_charge_amount"),
    companyPolicyCipher: text("company_policy_cipher"),
    cashbackNextCheckAt: timestamp("cashback_next_check_at", { withTimezone: true }),
    cashbackCheckAttempts: integer("cashback_check_attempts").notNull().default(0),
    cashbackLastError: text("cashback_last_error"),
    supportClaimStatus: text("support_claim_status")
      .$type<"none" | "open" | "resolved">()
      .notNull()
      .default("none"),
    supportClaimNote: text("support_claim_note"),
    supportClaimReference: text("support_claim_reference"),
    supportClaimedAt: timestamp("support_claimed_at", { withTimezone: true }),
    adminSupportNote: text("admin_support_note"),
    adminSupportBy: text("admin_support_by"),
    adminSupportAt: timestamp("admin_support_at", { withTimezone: true }),
    adminEvidenceReference: text("admin_evidence_reference"),
    deliveryStatus: text("delivery_status")
      .$type<"pending" | "succeeded" | "failed">()
      .notNull()
      .default("pending"),
    verticalId: text("vertical_id").notNull(),
    serviceName: text("service_name").notNull(),
    providerName: text("provider_name").notNull(),
    productId: text("product_id").notNull(),
    productName: text("product_name").notNull(),
    deliveryMethodId: text("delivery_method_id").notNull(),
    pricingType: text("pricing_type").$type<"fixed" | "flexible">().notNull(),
    minAmount: integer("min_amount").notNull(),
    maxAmount: integer("max_amount").notNull(),
    availableTrxBalance: integer("available_trx_balance").notNull().default(0),
    amountOptions: jsonb("amount_options")
      .$type<QtoneUtilityAmountChoice[]>()
      .notNull()
      .default([]),
    amount: integer("amount"),
    currencyCode: text("currency_code").notNull().default("RWF"),
    serviceAccountCipher: text("service_account_cipher").notNull(),
    recipientNameCipher: text("recipient_name_cipher"),
    maskedServiceAccount: text("masked_service_account").notNull(),
    payerPhoneCipher: text("payer_phone_cipher"),
    maskedPaymentPhone: text("masked_payment_phone").notNull().default(""),
    efasheTransactionId: text("efashe_transaction_id").notNull(),
    efashePollEndpoint: text("efashe_poll_endpoint"),
    efasheExecutionStartedAt: timestamp("efashe_execution_started_at", {
      withTimezone: true,
    }),
    providerPaymentTransactionId: text("provider_payment_transaction_id"),
    providerFeeAmount: integer("provider_fee_amount"),
    providerNetAmount: integer("provider_net_amount"),
    deliveryReceiptCipher: text("delivery_receipt_cipher"),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
    quoteExpiresAt: timestamp("quote_expires_at", { withTimezone: true }).notNull(),
    paymentStartedAt: timestamp("payment_started_at", { withTimezone: true }),
    paymentConfirmedAt: timestamp("payment_confirmed_at", { withTimezone: true }),
    deliveryCompletedAt: timestamp("delivery_completed_at", { withTimezone: true }),
    lastProviderCheckAt: timestamp("last_provider_check_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("qtone_utility_receipt_hash_uidx").on(table.receiptTokenHash),
    uniqueIndex("qtone_utility_efashe_trx_uidx").on(table.efasheTransactionId),
    uniqueIndex("monetix_cashback_collection_unique")
      .on(table.providerPaymentTransactionId)
      .where(sql`${table.market} = 'monetix' AND ${table.collectionProvider} = 'playpawa' AND ${table.providerPaymentTransactionId} IS NOT NULL`),
    index("qtone_utility_status_created_idx").on(table.status, table.createdAt),
    index("qtone_utility_payment_status_created_idx").on(
      table.paymentStatus,
      table.createdAt,
    ),
    index("qtone_utility_access_expiry_idx").on(table.accessExpiresAt),
  ],
);

export const qtoneUtilitySettlementsTable = pgTable(
  "qtone_utility_settlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    amount: integer("amount").notNull(),
    currencyCode: text("currency_code").notNull().default("RWF"),
    status: text("status")
      .$type<"requested" | "starting" | "awaiting_debit" | "processing" | "paid" | "failed" | "review" | "cancelled">()
      .notNull()
      .default("requested"),
    idempotencyKey: text("idempotency_key").notNull(),
    providerIdempotencyKey: text("provider_idempotency_key").notNull(),
    providerTransactionId: text("provider_transaction_id"),
    providerStatus: text("provider_status"),
    payerPhoneCipher: text("payer_phone_cipher").notNull(),
    payeePhoneCipher: text("payee_phone_cipher").notNull(),
    maskedPayerPhone: text("masked_payer_phone").notNull(),
    maskedPayeePhone: text("masked_payee_phone").notNull(),
    requestedBy: text("requested_by").notNull(),
    approvedBy: text("approved_by"),
    failureCode: text("failure_code"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("qtone_utility_settlement_idempotency_uidx").on(table.idempotencyKey),
    uniqueIndex("qtone_utility_settlement_provider_key_uidx").on(table.providerIdempotencyKey),
    index("qtone_utility_settlement_status_date_idx").on(table.status, table.requestedAt),
  ],
);
