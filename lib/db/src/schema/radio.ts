import { createInsertSchema } from "drizzle-zod";
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const radioServerConfigsTable = pgTable("radio_server_configs", {
  ownerId: text("owner_id").primaryKey(),
  protocol: text("protocol").$type<"shoutcast" | "icecast">().notNull(),
  serverHost: text("server_host").notNull(),
  sourcePort: integer("source_port").notNull(),
  playerBaseUrl: text("player_base_url"),
  verified: boolean("verified").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const radioStationsTable = pgTable(
  "radio_stations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    customerName: text("customer_name").notNull(),
    customerEmail: text("customer_email"),
    stationName: text("station_name").notNull(),
    streamId: serial("stream_id").notNull().unique(),
    djUsername: text("dj_username").notNull().unique(),
    sourcePasswordHash: text("source_password_hash").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("radio_stations_owner_id_idx").on(table.ownerId)],
);

export const insertRadioServerConfigSchema = createInsertSchema(
  radioServerConfigsTable,
).omit({ updatedAt: true });
export const insertRadioStationSchema = createInsertSchema(radioStationsTable).omit({
  id: true,
  streamId: true,
  djUsername: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertRadioServerConfig = z.infer<
  typeof insertRadioServerConfigSchema
>;
export type RadioServerConfig = typeof radioServerConfigsTable.$inferSelect;
export type InsertRadioStation = z.infer<typeof insertRadioStationSchema>;
export type RadioStation = typeof radioStationsTable.$inferSelect;
