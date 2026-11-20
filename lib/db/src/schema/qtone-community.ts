import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import {
  index,
  boolean,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { qtoneContentTable, qtoneCreatorsTable, qtoneUsersTable } from "./qtone";

export const qtoneViewEventsTable = pgTable(
  "qtone_view_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    viewId: uuid("view_id").notNull(),
    targetType: text("target_type").$type<"creator" | "channel" | "content" | "event">().notNull(),
    targetId: text("target_id").notNull(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    rewardQualified: boolean("reward_qualified").notNull().default(false),
    contentId: uuid("content_id").references(() => qtoneContentTable.id, {
      onDelete: "cascade",
    }),
    viewerUserId: text("viewer_user_id")
      .notNull()
      .references(() => qtoneUsersTable.clerkUserId, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_view_events_view_id_uidx").on(table.viewId),
    index("qtone_view_events_creator_created_idx").on(table.creatorId, table.createdAt),
    index("qtone_view_events_content_created_idx").on(table.contentId, table.createdAt),
    index("qtone_view_events_viewer_created_idx").on(table.viewerUserId, table.createdAt),
  ],
);

export const qtoneEventsTable = pgTable(
  "qtone_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    countryCode: text("country_code").notNull(),
    countryName: text("country_name").notNull(),
    city: text("city").notNull(),
    venue: text("venue").notNull(),
    eventUrl: text("event_url"),
    ownerUserId: text("owner_user_id").references(() => qtoneUsersTable.clerkUserId, {
      onDelete: "set null",
    }),
    status: text("status").$type<"draft" | "published" | "cancelled">().notNull().default("draft"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdBy: text("created_by").notNull(),
    updatedBy: text("updated_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("qtone_events_country_status_start_idx").on(
      table.countryCode,
      table.status,
      table.startsAt,
    ),
    index("qtone_events_status_start_idx").on(table.status, table.startsAt),
    index("qtone_events_owner_start_idx").on(table.ownerUserId, table.startsAt),
  ],
);

export const qtoneEventRsvpsTable = pgTable(
  "qtone_event_rsvps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => qtoneEventsTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => qtoneUsersTable.clerkUserId, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_event_rsvps_event_user_uidx").on(table.eventId, table.userId),
    index("qtone_event_rsvps_event_idx").on(table.eventId),
  ],
);

export const qtoneLiveStreamsTable = pgTable(
  "qtone_live_streams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    platform: text("platform")
      .$type<"youtube" | "instagram" | "tiktok" | "facebook">()
      .notNull(),
    title: text("title").notNull(),
    sourceUrl: text("source_url").notNull(),
    embedUrl: text("embed_url"),
    videoId: text("video_id"),
    status: text("status")
      .$type<"monitoring" | "live" | "ended">()
      .notNull()
      .default("monitoring"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("qtone_live_streams_one_active_per_creator_uidx")
      .on(table.creatorId)
      .where(sql`${table.status} in ('monitoring', 'live')`),
    index("qtone_live_streams_status_checked_idx").on(table.status, table.lastCheckedAt),
    index("qtone_live_streams_creator_status_idx").on(table.creatorId, table.status),
  ],
);

export const insertQtoneViewEventSchema = createInsertSchema(qtoneViewEventsTable).omit({
  id: true,
  createdAt: true,
});
export const insertQtoneEventSchema = createInsertSchema(qtoneEventsTable).omit({
  id: true,
  createdBy: true,
  updatedBy: true,
  createdAt: true,
  updatedAt: true,
});
export const insertQtoneEventRsvpSchema = createInsertSchema(qtoneEventRsvpsTable).omit({
  id: true,
  createdAt: true,
});
export const insertQtoneLiveStreamSchema = createInsertSchema(qtoneLiveStreamsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  startedAt: true,
  lastCheckedAt: true,
  endedAt: true,
});

export type InsertQtoneViewEvent = z.infer<typeof insertQtoneViewEventSchema>;
export type QtoneViewEvent = typeof qtoneViewEventsTable.$inferSelect;
export type InsertQtoneEvent = z.infer<typeof insertQtoneEventSchema>;
export type QtoneEvent = typeof qtoneEventsTable.$inferSelect;
export type InsertQtoneEventRsvp = z.infer<typeof insertQtoneEventRsvpSchema>;
export type QtoneEventRsvp = typeof qtoneEventRsvpsTable.$inferSelect;
export type InsertQtoneLiveStream = z.infer<typeof insertQtoneLiveStreamSchema>;
export type QtoneLiveStream = typeof qtoneLiveStreamsTable.$inferSelect;
