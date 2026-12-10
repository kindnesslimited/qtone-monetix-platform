import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

let schemaReady: Promise<void> | null = null;

/** Additive runtime setup keeps old published databases compatible without replacing existing data. */
export function ensureQtoneCreatorPresenceSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-presence-schema'))`);
      await tx.execute(sql`create table if not exists qtone_creator_presence (
        id uuid primary key default gen_random_uuid(),
        creator_id uuid not null references qtone_creators(id) on delete cascade,
        viewer_user_id text not null references qtone_users(clerk_user_id) on delete cascade,
        last_seen_at timestamptz not null default now()
      )`);
      await tx.execute(sql`create unique index if not exists qtone_creator_presence_creator_viewer_uidx
        on qtone_creator_presence(creator_id, viewer_user_id)`);
      await tx.execute(sql`create index if not exists qtone_creator_presence_creator_seen_idx
        on qtone_creator_presence(creator_id, last_seen_at)`);
    }).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}
