import { createInsertSchema } from "drizzle-zod";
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
import { z } from "zod/v4";

export type QtoneSocialLinkRecord = {
  platform: "youtube" | "tiktok" | "instagram" | "facebook" | "x" | "snapchat" | "website" | "other" | "vimeo" | "dailymotion" | "spotify" | "apple_music" | "youtube_music" | "amazon_music" | "deezer" | "soundcloud" | "tidal" | "pandora" | "audiomack";
  url: string;
  /** Server-managed review data. Never accepted from public profile input. */
  directoryReview?: {
    status: "pending" | "approved" | "rejected" | "revoked";
    evidence?: string;
    note?: string;
    approvedUrl?: string;
    reviewedAt?: string;
  };
};

export type QtoneCreatorProfileDraft = {
  handle: string;
  displayName: string;
  bio: string;
  countryCode: string;
  primaryCategory: string;
  avatarUrl: string | null;
  socialLinks: QtoneSocialLinkRecord[];
};

export const qtoneOriginalReleasesTable = pgTable("qtone_original_releases", {
  contentId: uuid("content_id").primaryKey().references(() => qtoneContentTable.id, { onDelete: "cascade" }),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const qtoneUsersTable = pgTable("qtone_users", {
  clerkUserId: text("clerk_user_id").primaryKey(),
  role: text("role").$type<"viewer" | "creator">().notNull().default("viewer"),
  countryCode: text("country_code"),
  username: text("username").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const qtoneCreatorsTable = pgTable(
  "qtone_creators",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    handle: text("handle").notNull(),
    displayName: text("display_name").notNull(),
    bio: text("bio").notNull().default(""),
    countryCode: text("country_code").notNull(),
    primaryCategory: text("primary_category").notNull(),
    avatarUrl: text("avatar_url"),
    profileViews: integer("profile_views").notNull().default(0),
    socialLinks: jsonb("social_links")
      .$type<QtoneSocialLinkRecord[]>()
      .notNull()
      .default([]),
    isVerified: boolean("is_verified").notNull().default(false),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: text("verified_by"),
    status: text("status")
      .$type<"pending_approval" | "active" | "suspended" | "permanently_blocked">()
      .notNull()
      .default("pending_approval"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("qtone_creators_user_id_uidx").on(table.userId),
    uniqueIndex("qtone_creators_handle_uidx").on(table.handle),
    index("qtone_creators_status_country_idx").on(table.status, table.countryCode),
  ],
);

export const qtoneCreatorProfileChangeRequestsTable = pgTable(
  "qtone_creator_profile_change_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    proposedProfile: jsonb("proposed_profile").$type<QtoneCreatorProfileDraft>().notNull(),
    codeHash: text("code_hash"),
    status: text("status")
      .$type<"awaiting_email_verification" | "pending_review" | "approved" | "rejected" | "expired" | "failed">()
      .notNull()
      .default("awaiting_email_verification"),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("qtone_profile_change_user_created_idx").on(table.userId, table.createdAt),
    index("qtone_profile_change_status_created_idx").on(table.status, table.createdAt),
    index("qtone_profile_change_creator_idx").on(table.creatorId, table.createdAt),
  ],
);

export const qtoneMediaAssetsTable = pgTable(
  "qtone_media_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: text("owner_user_id").notNull(),
    fileName: text("file_name").notNull(),
    fileSize: bigint("file_size", { mode: "number" }).notNull(),
    contentType: text("content_type").notNull(),
    mediaKind: text("media_kind")
      .$type<"video" | "short_video" | "image" | "audio" | "thumbnail">()
      .notNull(),
    status: text("status").$type<"pending" | "ready" | "failed">().notNull().default("pending"),
    objectPath: text("object_path").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("qtone_media_assets_object_path_uidx").on(table.objectPath),
    index("qtone_media_assets_owner_status_idx").on(table.ownerUserId, table.status),
  ],
);

export const qtoneContentTable = pgTable(
  "qtone_content",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull(),
    contentType: text("content_type")
      .$type<"video" | "short_video" | "image" | "audio" | "text">()
      .notNull(),
    mediaAssetId: uuid("media_asset_id").references(() => qtoneMediaAssetsTable.id, {
      onDelete: "set null",
    }),
    thumbnailAssetId: uuid("thumbnail_asset_id").references(() => qtoneMediaAssetsTable.id, {
      onDelete: "set null",
    }),
    sourcePlatform: text("source_platform").$type<"youtube" | "instagram" | "tiktok" | "facebook" | "x" | "snapchat" | null>(),
    sourcePostId: text("source_post_id"),
    sourceUrl: text("source_url"),
    embedUrl: text("embed_url"),
    sourceThumbnailUrl: text("source_thumbnail_url"),
    sourcePublishedAt: timestamp("source_published_at", { withTimezone: true }),
    status: text("status")
      .$type<"draft" | "pending_review" | "published" | "rejected" | "suspended">()
      .notNull()
      .default("draft"),
    views: integer("views").notNull().default(0),
    qualifiedViews: integer("qualified_views").notNull().default(0),
    moderationNote: text("moderation_note"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("qtone_content_creator_created_idx").on(table.creatorId, table.createdAt),
    index("qtone_content_status_created_idx").on(table.status, table.createdAt),
    index("qtone_content_category_status_idx").on(table.category, table.status),
  ],
);

export const qtoneMarketRulesTable = pgTable(
  "qtone_market_rules",
  {
    countryCode: text("country_code").primaryKey(),
    countryName: text("country_name").notNull(),
    currencyCode: text("currency_code").notNull(),
    paymentProvider: text("payment_provider")
      .$type<"not_configured" | "besoft" | "stripe" | "custom">()
      .notNull()
      .default("not_configured"),
    paymentsEnabled: boolean("payments_enabled").notNull().default(false),
    customerSavingsBps: integer("customer_savings_bps").notNull().default(200),
    creatorPoolBps: integer("creator_pool_bps").notNull().default(200),
    qtoneRevenueBps: integer("qtone_revenue_bps").notNull().default(100),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("qtone_market_rules_provider_idx").on(table.paymentProvider, table.paymentsEnabled)],
);

export const qtoneAdminAuditTable = pgTable(
  "qtone_admin_audit",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    beforeState: jsonb("before_state").$type<Record<string, unknown> | null>(),
    afterState: jsonb("after_state").$type<Record<string, unknown> | null>(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("qtone_admin_audit_entity_created_idx").on(
      table.entityType,
      table.entityId,
      table.createdAt,
    ),
    index("qtone_admin_audit_actor_created_idx").on(table.actorId, table.createdAt),
  ],
);

export const insertQtoneCreatorSchema = createInsertSchema(qtoneCreatorsTable).omit({
  id: true,
  userId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
});
export const insertQtoneMediaAssetSchema = createInsertSchema(qtoneMediaAssetsTable).omit({
  id: true,
  status: true,
  createdAt: true,
  updatedAt: true,
});
export const insertQtoneContentSchema = createInsertSchema(qtoneContentTable).omit({
  id: true,
  status: true,
  views: true,
  qualifiedViews: true,
  moderationNote: true,
  reviewedBy: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
});

export type QtoneUser = typeof qtoneUsersTable.$inferSelect;
export type QtoneCreator = typeof qtoneCreatorsTable.$inferSelect;
export type InsertQtoneCreator = z.infer<typeof insertQtoneCreatorSchema>;
export type QtoneMediaAsset = typeof qtoneMediaAssetsTable.$inferSelect;
export type InsertQtoneMediaAsset = z.infer<typeof insertQtoneMediaAssetSchema>;
export type QtoneContent = typeof qtoneContentTable.$inferSelect;
export type InsertQtoneContent = z.infer<typeof insertQtoneContentSchema>;
export type QtoneMarketRule = typeof qtoneMarketRulesTable.$inferSelect;
export type QtoneAdminAudit = typeof qtoneAdminAuditTable.$inferSelect;
