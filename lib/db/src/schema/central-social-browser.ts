import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/** One operator configuration for both products. Credentials belong in encrypted
 * private App Storage, never in this metadata table. */
export const centralSocialBrowserTable = pgTable("central_social_browser", {
  id: text("id").primaryKey(),
  revision: uuid("revision").notNull().defaultRandom(),
  pendingEraseRevision: uuid("pending_erase_revision"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertCentralSocialBrowserSchema = createInsertSchema(centralSocialBrowserTable);
export type InsertCentralSocialBrowser = z.infer<typeof insertCentralSocialBrowserSchema>;
export type CentralSocialBrowser = typeof centralSocialBrowserTable.$inferSelect;
