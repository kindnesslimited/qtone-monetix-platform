import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { qtoneCreatorsTable, qtoneContentTable } from "./qtone";

export const ayrshareProfilesTable = pgTable("ayrshare_creator_profiles", {
  creatorId: uuid("creator_id").primaryKey().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
  profileKeyCiphertext: text("profile_key_ciphertext"),
  refId: text("ref_id"),
  state: text("state").$type<"provisioning" | "ready" | "reconciliation_required">().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// One durable submission per content/platform set. An uncertain response is
// never automatically retried: the provider may already have published it.
export const ayrsharePublicationsTable = pgTable("ayrshare_publications", {
  id: uuid("id").primaryKey().defaultRandom(),
  creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
  contentId: uuid("content_id").notNull().references(() => qtoneContentTable.id, { onDelete: "cascade" }),
  platformsKey: text("platforms_key").notNull(),
  state: text("state").$type<"scheduled" | "submitted" | "published" | "failed" | "unknown" | "cancelled">().notNull(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  ayrsharePostId: text("ayrshare_post_id"),
  providerPostId: text("provider_post_id"),
  viewCount: integer("view_count"),
  impressionCount: integer("impression_count"),
  reachCount: integer("reach_count"),
  likeCount: integer("like_count"),
  commentCount: integer("comment_count"),
  shareCount: integer("share_count"),
  metricsState: text("metrics_state").$type<"available" | "unavailable" | "error">(),
  metricsUpdatedAt: timestamp("metrics_updated_at", { withTimezone: true }),
  message: text("message").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("ayrshare_publication_content_platforms").on(t.contentId, t.platformsKey, t.createdAt)]);
