import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { qtoneCreatorsTable, qtoneContentTable, qtoneUsersTable } from "./qtone";

export const qtonePlatformRulesTable = pgTable("qtone_platform_rules", {
  id: text("id").primaryKey().default("global"),
  minimumWatchSeconds: integer("minimum_watch_seconds").notNull().default(30),
  repeatViewLimit: integer("repeat_view_limit").notNull().default(1),
  repeatWindowDays: integer("repeat_window_days").notNull().default(1),
  excludeKnownBots: boolean("exclude_known_bots").notNull().default(true),
  undistributedPolicy: text("undistributed_policy")
    .$type<"carry_forward" | "hold_for_review">()
    .notNull()
    .default("hold_for_review"),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const qtoneRewardRulesTable = pgTable(
  "qtone_reward_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    countryCode: text("country_code").notNull(),
    currencyCode: text("currency_code").notNull(),
    currencyExponent: integer("currency_exponent").notNull().default(0),
    supplierCode: text("supplier_code").notNull(),
    productCode: text("product_code").notNull(),
    productLabel: text("product_label").notNull(),
    allocationBasis: text("allocation_basis")
      .$type<"eligible_sales" | "confirmed_commission">()
      .notNull(),
    supplierCommissionBps: integer("supplier_commission_bps").notNull().default(0),
    customerCashbackBps: integer("customer_cashback_bps").notNull().default(200),
    creatorPoolBps: integer("creator_pool_bps").notNull().default(200),
    qtoneRevenueBps: integer("qtone_revenue_bps").notNull().default(100),
    enabled: boolean("enabled").notNull().default(false),
    createdBy: text("created_by").notNull(),
    updatedBy: text("updated_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_reward_rules_market_supplier_product_uidx")
      .on(table.countryCode, table.supplierCode, table.productCode),
    index("qtone_reward_rules_enabled_market_idx").on(table.enabled, table.countryCode),
  ],
);

export const qtoneEligibleSalesTable = pgTable(
  "qtone_eligible_sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    countryCode: text("country_code").notNull(),
    currencyCode: text("currency_code").notNull(),
    supplierCode: text("supplier_code").notNull(),
    productCode: text("product_code").notNull(),
    providerTransactionId: text("provider_transaction_id").notNull(),
    saleAmountMinor: bigint("sale_amount_minor", { mode: "number" }).notNull(),
    commissionAmountMinor: bigint("commission_amount_minor", { mode: "number" }).notNull().default(0),
    companyPolicyVersion: integer("company_policy_version"),
    creatorAllocationBps: integer("creator_allocation_bps"),
    saleStatus: text("sale_status")
      .$type<"pending" | "eligible" | "reversed" | "refunded">()
      .notNull()
      .default("pending"),
    commissionStatus: text("commission_status")
      .$type<"pending" | "confirmed" | "reversed" | "refunded">()
      .notNull()
      .default("pending"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    commissionConfirmedAt: timestamp("commission_confirmed_at", { withTimezone: true }),
    sourceReference: text("source_reference"),
    adminNote: text("admin_note"),
    createdBy: text("created_by").notNull(),
    updatedBy: text("updated_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_eligible_sales_supplier_tx_uidx").on(table.supplierCode, table.providerTransactionId),
    index("qtone_eligible_sales_market_date_idx").on(table.countryCode, table.occurredAt),
    index("qtone_eligible_sales_status_date_idx").on(table.saleStatus, table.commissionStatus, table.occurredAt),
  ],
);

export const qtonePlaybackSessionsTable = pgTable(
  "qtone_playback_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    viewId: uuid("view_id").notNull(),
    contentId: uuid("content_id").notNull().references(() => qtoneContentTable.id, { onDelete: "cascade" }),
    creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    viewerUserId: text("viewer_user_id").notNull().references(() => qtoneUsersTable.clerkUserId, { onDelete: "cascade" }),
    viewerCountryCode: text("viewer_country_code").notNull(),
    playbackSeconds: integer("playback_seconds").notNull().default(0),
    isPlaying: boolean("is_playing").notNull().default(true),
    qualificationStatus: text("qualification_status")
      .$type<"started" | "qualified" | "rejected">()
      .notNull()
      .default("started"),
    rejectionReason: text("rejection_reason"),
    policySnapshot: jsonb("policy_snapshot").$type<Record<string, unknown>>().notNull().default({}),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }).notNull().defaultNow(),
    qualifiedAt: timestamp("qualified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_playback_sessions_view_uidx").on(table.viewId),
    index("qtone_playback_sessions_creator_qualified_idx").on(table.creatorId, table.qualificationStatus, table.qualifiedAt),
    index("qtone_playback_sessions_viewer_content_idx").on(table.viewerUserId, table.contentId, table.startedAt),
    index("qtone_playback_sessions_country_qualified_idx").on(table.viewerCountryCode, table.qualificationStatus, table.qualifiedAt),
  ],
);

export const qtoneRewardPeriodsTable = pgTable(
  "qtone_reward_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    countryCode: text("country_code").notNull(),
    currencyCode: text("currency_code").notNull(),
    currencyExponent: integer("currency_exponent").notNull().default(0),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    status: text("status").$type<"preview" | "closed" | "paid" | "void">().notNull().default("preview"),
    eligibleSalesCount: integer("eligible_sales_count").notNull().default(0),
    eligibleSalesMinor: bigint("eligible_sales_minor", { mode: "number" }).notNull().default(0),
    estimatedCommissionMinor: bigint("estimated_commission_minor", { mode: "number" }).notNull().default(0),
    confirmedCommissionMinor: bigint("confirmed_commission_minor", { mode: "number" }).notNull().default(0),
    cashbackMinor: bigint("cashback_minor", { mode: "number" }).notNull().default(0),
    creatorPoolMinor: bigint("creator_pool_minor", { mode: "number" }).notNull().default(0),
    qtoneRetainedMinor: bigint("qtone_retained_minor", { mode: "number" }).notNull().default(0),
    unallocatedMinor: bigint("unallocated_minor", { mode: "number" }).notNull().default(0),
    carryForwardInMinor: bigint("carry_forward_in_minor", { mode: "number" }).notNull().default(0),
    undistributedMinor: bigint("undistributed_minor", { mode: "number" }).notNull().default(0),
    carriedForwardMinor: bigint("carried_forward_minor", { mode: "number" }).notNull().default(0),
    policySnapshot: jsonb("policy_snapshot").$type<Record<string, unknown>>().notNull().default({}),
    calculationNote: text("calculation_note"),
    createdBy: text("created_by").notNull(),
    closedBy: text("closed_by"),
    calculatedAt: timestamp("calculated_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_reward_periods_country_dates_uidx").on(table.countryCode, table.periodStart, table.periodEnd),
    index("qtone_reward_periods_market_dates_idx").on(table.countryCode, table.periodStart, table.periodEnd),
    index("qtone_reward_periods_status_idx").on(table.status, table.calculatedAt),
  ],
);

export const qtoneCreatorPeriodRewardsTable = pgTable(
  "qtone_creator_period_rewards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    periodId: uuid("period_id").notNull().references(() => qtoneRewardPeriodsTable.id, { onDelete: "cascade" }),
    creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    qualifiedViews: integer("qualified_views").notNull().default(0),
    shareBps: integer("share_bps").notNull().default(0),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull().default(0),
    status: text("status")
      .$type<"estimated" | "pending" | "confirmed" | "available" | "paid" | "void">()
      .notNull()
      .default("estimated"),
    updatedBy: text("updated_by"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_creator_period_rewards_period_creator_uidx").on(table.periodId, table.creatorId),
    index("qtone_creator_period_rewards_creator_status_idx").on(table.creatorId, table.status),
  ],
);

export const qtoneCashoutBatchesTable = pgTable("qtone_cashout_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  status: text("status").notNull(),
  snapshotCiphertext: text("snapshot_ciphertext").notNull(),
  payerLast4: text("payer_last4").notNull(),
  approvedBy: text("approved_by").notNull(),
  providerTransactionId: text("provider_transaction_id"),
  failureCode: text("failure_code"),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const qtoneCreatorCashoutRequestsTable = pgTable(
  "qtone_creator_cashout_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    payoutVerificationId: uuid("payout_verification_id").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currencyCode: text("currency_code").notNull().default("RWF"),
    status: text("status")
      .$type<"requested" | "starting" | "awaiting_debit" | "processing" | "paid" | "failed" | "review">()
      .notNull()
      .default("requested"),
    idempotencyKey: text("idempotency_key").notNull(),
    providerTransactionId: text("provider_transaction_id"),
    batchId: uuid("batch_id").references(() => qtoneCashoutBatchesTable.id),
    creditTransactionId: text("credit_transaction_id"),
    providerIdempotencyKey: text("provider_idempotency_key").notNull(),
    emailNotificationStatus: text("email_notification_status").notNull().default("queued"),
    whatsappNotificationStatus: text("whatsapp_notification_status").notNull().default("queued"),
    smsNotificationStatus: text("sms_notification_status").notNull().default("unavailable"),
    failureCode: text("failure_code"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_creator_cashout_idempotency_uidx").on(table.userId, table.idempotencyKey),
    index("qtone_creator_cashout_creator_status_idx").on(table.creatorId, table.status),
    index("qtone_creator_cashout_status_date_idx").on(table.status, table.requestedAt),
    index("qtone_cashout_requests_batch_idx").on(table.batchId),
  ],
);

export const qtoneCreatorCashoutAllocationsTable = pgTable(
  "qtone_creator_cashout_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cashoutRequestId: uuid("cashout_request_id")
      .notNull()
      .references(() => qtoneCreatorCashoutRequestsTable.id, { onDelete: "cascade" }),
    rewardId: uuid("reward_id")
      .notNull()
      .references(() => qtoneCreatorPeriodRewardsTable.id, { onDelete: "cascade" }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_cashout_allocations_request_reward_uidx").on(table.cashoutRequestId, table.rewardId),
    index("qtone_cashout_allocations_reward_idx").on(table.rewardId),
  ],
);
