import { and, eq, sql } from "drizzle-orm";
import { db, qtoneContentObservationsTable as observations } from "@workspace/db";

type NativeObservation = {
  sessionId: string; contentId: string; creatorId: string; viewerUserId: string;
  platform: string; sourceUrl: string | null; playedSeconds: number;
  event: "start" | "progress" | "pause" | "complete";
};

let schemaReady: Promise<void> | null = null;
/** Safe additive rollout also works when a published database predates this feature. */
export function ensureNativeObservationSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-native-observation-schema'))`);
      await tx.execute(sql`create table if not exists qtone_content_observations (
        session_id uuid primary key,
        content_id uuid not null references qtone_content(id) on delete cascade,
        creator_id uuid not null references qtone_creators(id) on delete cascade,
        viewer_user_id text not null, platform text not null, source_url text,
        observed_seconds integer not null default 0,
        completed boolean not null default false,
        started_at timestamptz not null default now(),
        last_event_at timestamptz not null default now()
      )`);
      await tx.execute(sql`create index if not exists qtone_observations_creator_started_idx
        on qtone_content_observations(creator_id, started_at)`);
    }).catch(error => { schemaReady = null; throw error; });
  }
  return schemaReady;
}

/** Access and native-media eligibility are checked by the caller. No reward writes. */
export async function saveNativeObservation(input: NativeObservation, executor: Pick<typeof db, "insert"> = db): Promise<boolean> {
  if (executor === db) await ensureNativeObservationSchema();
  const [row] = await executor.insert(observations).values({
    sessionId: input.sessionId, contentId: input.contentId, creatorId: input.creatorId,
    viewerUserId: input.viewerUserId, platform: input.platform, sourceUrl: input.sourceUrl,
    observedSeconds: 0, completed: false,
  }).onConflictDoUpdate({
    target: observations.sessionId,
    set: {
      observedSeconds: sql`greatest(${observations.observedSeconds},
        least(${input.playedSeconds}, greatest(0, extract(epoch from (now() - ${observations.startedAt}))::int + 2)))`,
      completed: sql`${observations.completed} or (${input.event === "complete"} and ${input.playedSeconds} > 0)`,
      lastEventAt: new Date(),
    },
    setWhere: and(eq(observations.viewerUserId, input.viewerUserId), eq(observations.contentId, input.contentId)),
  }).returning({ id: observations.sessionId });
  return !!row;
}
