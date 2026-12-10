import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { qtoneCreatorsTable, qtoneUsersTable } from "./qtone";

export const qtoneCreatorPresenceTable = pgTable(
  "qtone_creator_presence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => qtoneCreatorsTable.id, { onDelete: "cascade" }),
    viewerUserId: text("viewer_user_id")
      .notNull()
      .references(() => qtoneUsersTable.clerkUserId, { onDelete: "cascade" }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("qtone_creator_presence_creator_viewer_uidx").on(table.creatorId, table.viewerUserId),
    index("qtone_creator_presence_creator_seen_idx").on(table.creatorId, table.lastSeenAt),
  ],
);
