import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { qtoneContentTable, qtoneCreatorsTable } from "./qtone";

export type QtoneSocialProvider = "youtube" | "instagram" | "tiktok" | "facebook" | "x" | "snapchat";

export const qtoneOAuthStatesTable = pgTable(
  "qtone_oauth_states",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    provider: text("provider").$type<QtoneSocialProvider>().notNull(),
    stateHash: text("state_hash").notNull(),
    codeVerifierCiphertext: text("code_verifier_ciphertext"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_oauth_states_state_hash_uidx").on(table.stateHash),
    index("qtone_oauth_states_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const qtoneSocialConnectionsTable = pgTable(
  "qtone_social_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    provider: text("provider").$type<QtoneSocialProvider>().notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    username: text("username").notNull(),
    displayName: text("display_name").notNull(),
    profileUrl: text("profile_url").notNull(),
    avatarUrl: text("avatar_url"),
    scopes: text("scopes").array().notNull().default([]),
    accessTokenCiphertext: text("access_token_ciphertext").notNull(),
    refreshTokenCiphertext: text("refresh_token_ciphertext"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    status: text("status")
      .$type<"active" | "reconnect_required" | "select_page">()
      .notNull()
      .default("active"),
    lastImportedAt: timestamp("last_imported_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("qtone_social_connections_account_uidx").on(
      table.creatorId,
      table.provider,
      table.providerAccountId,
    ),
    index("qtone_social_connections_creator_provider_idx").on(
      table.creatorId,
      table.provider,
      table.status,
    ),
  ],
);

export const qtoneImportedPostsTable = pgTable(
  "qtone_imported_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => qtoneSocialConnectionsTable.id, { onDelete: "cascade" }),
    contentId: uuid("content_id").references(() => qtoneContentTable.id, {
      onDelete: "set null",
    }),
    provider: text("provider").$type<QtoneSocialProvider>().notNull(),
    externalPostId: text("external_post_id").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    contentType: text("content_type")
      .$type<"video" | "short_video" | "image" | "audio" | "text">()
      .notNull(),
    sourceUrl: text("source_url").notNull(),
    embedUrl: text("embed_url"),
    thumbnailUrl: text("thumbnail_url"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    state: text("state").$type<"available" | "added">().notNull().default("available"),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("qtone_imported_posts_connection_external_uidx").on(
      table.connectionId,
      table.externalPostId,
    ),
    index("qtone_imported_posts_creator_state_idx").on(
      table.creatorId,
      table.state,
      table.importedAt,
    ),
  ],
);

export type QtoneImportedPost = typeof qtoneImportedPostsTable.$inferSelect;
