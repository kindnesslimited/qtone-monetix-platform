import { createInsertSchema } from "drizzle-zod";
import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const publishedRadioStationsTable = pgTable("published_radio_stations", {
  slug: text("slug").primaryKey(),
  stationName: text("station_name").notNull(),
  description: text("description").notNull(),
  frequency: text("frequency").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertPublishedRadioStationSchema = createInsertSchema(
  publishedRadioStationsTable,
).omit({ updatedAt: true });
export type InsertPublishedRadioStation = z.infer<typeof insertPublishedRadioStationSchema>;
export type PublishedRadioStation = typeof publishedRadioStationsTable.$inferSelect;
