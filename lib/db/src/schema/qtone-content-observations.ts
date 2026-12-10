import { boolean, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { qtoneContentTable, qtoneCreatorsTable } from "./qtone";

/** Client-reported native playback observations, deliberately outside reward tables. */
export const qtoneContentObservationsTable = pgTable("qtone_content_observations", {
  sessionId: uuid("session_id").primaryKey(),
  contentId: uuid("content_id").notNull().references(() => qtoneContentTable.id, { onDelete: "cascade" }),
  creatorId: uuid("creator_id").notNull().references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
  viewerUserId: text("viewer_user_id").notNull(),
  platform: text("platform").notNull(),
  sourceUrl: text("source_url"),
  observedSeconds: integer("observed_seconds").notNull().default(0),
  completed: boolean("completed").notNull().default(false),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  lastEventAt: timestamp("last_event_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [index("qtone_observations_creator_started_idx").on(table.creatorId, table.startedAt)]);

export const insertQtoneContentObservationSchema = createInsertSchema(qtoneContentObservationsTable);
export type InsertQtoneContentObservation = z.infer<typeof insertQtoneContentObservationSchema>;
export type QtoneContentObservation = typeof qtoneContentObservationsTable.$inferSelect;
