import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, ayrshareProfilesTable as profiles, ayrsharePublicationsTable as publications } from "@workspace/db";
import { ayrshareGetPost, ayrshareRequest } from "./ayrshare";
import { encryptProviderSecret, decryptProviderSecret } from "./qtone-social-providers";
import { socialMetricsFor } from "./ayrshare-metrics";

let schemaReady: Promise<void> | null = null;
export function ensureAyrshareSchema(): Promise<void> {
  if (!schemaReady) schemaReady = db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('ayrshare-schema'))`);
    await tx.execute(sql`create table if not exists ayrshare_creator_profiles (
      creator_id uuid primary key references qtone_creators(id) on delete cascade,
      profile_key_ciphertext text, ref_id text, state text not null,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now()
    )`);
    await tx.execute(sql`create table if not exists ayrshare_publications (
      id uuid primary key default gen_random_uuid(),
      creator_id uuid not null references qtone_creators(id) on delete cascade,
      content_id uuid not null references qtone_content(id) on delete cascade,
      platforms_key text not null, state text not null, scheduled_at timestamptz,
      ayrshare_post_id text, provider_post_id text,
      view_count integer, impression_count integer, reach_count integer,
      like_count integer, comment_count integer, share_count integer,
      metrics_state text, metrics_updated_at timestamptz, message text not null,
      created_at timestamptz not null default now()
    )`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists scheduled_at timestamptz`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists ayrshare_post_id text`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists view_count integer`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists impression_count integer`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists reach_count integer`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists like_count integer`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists comment_count integer`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists share_count integer`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists metrics_state text`);
    await tx.execute(sql`alter table ayrshare_publications add column if not exists metrics_updated_at timestamptz`);
    // Preserve a full publication history while allowing cancelled or failed
    // content to be scheduled again. The old unique index prevented that.
    await tx.execute(sql`do $$ begin
      if exists (
        select 1 from pg_class idx
        join pg_index ix on ix.indexrelid = idx.oid
        where idx.relname = 'ayrshare_publication_content_platforms' and ix.indisunique
      ) then
        drop index ayrshare_publication_content_platforms;
      end if;
    end $$`);
    await tx.execute(sql`create index if not exists ayrshare_publication_content_platforms
      on ayrshare_publications(content_id, platforms_key, created_at desc)`);
  }).catch(error => { schemaReady = null; throw error; });
  return schemaReady;
}

export async function refreshAyrshareCreatorMetrics(creatorId: string) {
  await ensureAyrshareSchema();
  const profile = await existingAyrshareProfile(creatorId);
  if (!profile || profile.state !== "ready") throw new AyrshareReconciliationError();
  let rows = await db.select().from(publications)
    .where(and(eq(publications.creatorId, creatorId), inArray(publications.state, ["submitted", "published", "scheduled"])))
    .orderBy(desc(publications.createdAt)).limit(100);
  const now = new Date();
  const dueScheduledIds = [...new Set(rows
    .filter(row => row.state === "scheduled" && row.scheduledAt && row.scheduledAt <= now)
    .map(row => row.ayrsharePostId).filter((id): id is string => Boolean(id)))];
  const publishedPublicationIds = new Set<string>();
  for (const postId of dueScheduledIds) {
    try {
      const status = await ayrshareGetPost(profileKey(profile), postId);
      const providerResults = Array.isArray(status.postIds) ? status.postIds : [];
      await Promise.all(rows.filter(row => row.ayrsharePostId === postId && row.state === "scheduled").map(async row => {
          const providerResult = providerResults.find(item => item && typeof item === "object" && item.platform === row.platformsKey) as Record<string, unknown> | undefined;
          if (providerResult?.status !== "success" && providerResult?.status !== "error") return;
          if (providerResult.status === "success") publishedPublicationIds.add(row.id);
          await db.update(publications).set({
            state: providerResult.status === "success" ? "published" : "failed",
            message: providerResult.status === "success"
              ? "Ayrshare reports this scheduled post as published."
              : "Ayrshare reports this scheduled platform post failed.",
            providerPostId: typeof providerResult?.id === "string" ? providerResult.id : row.providerPostId,
          }).where(and(eq(publications.id, row.id), eq(publications.state, "scheduled")));
      }));
    } catch {
      // Keep the scheduled state; a transient provider status error is not a failure.
    }
  }
  rows = rows.filter(row => row.state !== "scheduled" || publishedPublicationIds.has(row.id));
  const transitioned = rows.map(row => publishedPublicationIds.has(row.id) && row.state === "scheduled"
    ? { ...row, state: "published" as const }
    : row);
  const postIds = [...new Set(rows.map(row => row.ayrsharePostId).filter((id): id is string => Boolean(id)))];
  if (!postIds.length) return { refreshed: 0, unavailable: 0 };
  const platforms = [...new Set(rows.map(row => row.platformsKey))];
  const result = await ayrshareRequest("/analytics/post", profileKey(profile), { postIds, platforms });
  let refreshed = 0;
  let unavailable = 0;
  for (const row of transitioned) {
    if (!row.ayrsharePostId) continue;
    const platformData = result[row.platformsKey];
    const candidates = Array.isArray(platformData) ? platformData : [platformData];
    const match = candidates.find(candidate => {
      const record = candidate && typeof candidate === "object" && !Array.isArray(candidate)
        ? candidate as Record<string, unknown>
        : null;
      return record?.id === row.ayrsharePostId || record?.id === row.providerPostId || candidates.length === 1;
    });
    const metrics = socialMetricsFor(match);
    if (metrics) {
      await db.update(publications).set({ ...metrics, metricsState: "available", metricsUpdatedAt: now })
        .where(eq(publications.id, row.id));
      refreshed += 1;
    } else {
      await db.update(publications).set({ metricsState: "unavailable", metricsUpdatedAt: now })
        .where(eq(publications.id, row.id));
      unavailable += 1;
    }
  }
  return { refreshed, unavailable };
}

export class AyrshareReconciliationError extends Error {}

export async function existingAyrshareProfile(creatorId: string) {
  await ensureAyrshareSchema();
  const [row] = await db.select().from(profiles).where(eq(profiles.creatorId, creatorId)).limit(1);
  return row;
}

export function profileKey(row: typeof profiles.$inferSelect): string {
  if (row.state !== "ready" || !row.profileKeyCiphertext) throw new AyrshareReconciliationError();
  return decryptProviderSecret(row.profileKeyCiphertext);
}

export async function provisionAyrshareProfile(creatorId: string) {
  await ensureAyrshareSchema();
  // Persist the reservation BEFORE making the external call. On a crash or
  // timeout, do not create another chargeable profile on the next request.
  const [reserved] = await db.insert(profiles).values({ creatorId, state: "provisioning" })
    .onConflictDoNothing().returning();
  if (!reserved) {
    const current = await existingAyrshareProfile(creatorId);
    if (!current || current.state !== "ready") throw new AyrshareReconciliationError();
    return current;
  }
  try {
    const result = await ayrshareRequest("/profiles", undefined, { title: `Creator ${creatorId}` });
    if (typeof result.profileKey !== "string" || !result.profileKey || typeof result.refId !== "string") {
      throw new AyrshareReconciliationError();
    }
    const [saved] = await db.update(profiles).set({
      profileKeyCiphertext: encryptProviderSecret(result.profileKey),
      refId: result.refId,
      state: "ready",
      updatedAt: new Date(),
    }).where(eq(profiles.creatorId, creatorId)).returning();
    return saved;
  } catch {
    await db.update(profiles).set({ state: "reconciliation_required", updatedAt: new Date() })
      .where(eq(profiles.creatorId, creatorId));
    throw new AyrshareReconciliationError();
  }
}
