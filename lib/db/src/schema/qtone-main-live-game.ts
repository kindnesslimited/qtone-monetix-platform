import {
  boolean,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const qtoneMainLiveGameTable = pgTable("qtone_main_live_game", {
  id: text("id").primaryKey().default("primary"),
  title: text("title").notNull(),
  playerUrl: text("player_url").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  createdBy: text("created_by").notNull(),
  updatedBy: text("updated_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type QtoneMainLiveGame = typeof qtoneMainLiveGameTable.$inferSelect;
