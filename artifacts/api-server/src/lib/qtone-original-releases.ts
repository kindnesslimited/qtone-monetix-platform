import { eq, inArray, sql } from "drizzle-orm";
import { db, qtoneOriginalReleasesTable as releases } from "@workspace/db";
import { CreateQtoneContentBody, type QtoneOriginalRelease } from "@workspace/api-zod";
import type { FinanceTx } from "./company-policy-service";

let ready: Promise<void> | null = null;
export function ensureOriginalReleaseSchema(): Promise<void> {
  if (!ready) ready = db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-original-release-schema'))`);
    await tx.execute(sql`create table if not exists qtone_original_releases (
      content_id uuid primary key references qtone_content(id) on delete cascade,
      metadata jsonb not null, updated_at timestamptz not null default now()
    )`);
  }).catch(error => { ready = null; throw error; });
  return ready;
}

export async function readOriginalReleases(ids: string[]): Promise<Map<string, QtoneOriginalRelease>> {
  await ensureOriginalReleaseSchema();
  if (!ids.length) return new Map();
  const rows = await db.select().from(releases).where(inArray(releases.contentId, ids));
  return new Map(rows.flatMap(row => {
    const parsed = CreateQtoneContentBody.shape.release.safeParse(row.metadata);
    return parsed.success && parsed.data ? [[row.contentId, parsed.data] as const] : [];
  }));
}

export async function writeOriginalRelease(tx: FinanceTx, contentId: string, release: QtoneOriginalRelease | null) {
  if (!release) { await tx.delete(releases).where(eq(releases.contentId, contentId)); return; }
  await tx.insert(releases).values({ contentId, metadata: { ...release } })
    .onConflictDoUpdate({ target: releases.contentId, set: { metadata: { ...release }, updatedAt: new Date() } });
}

export function canPublishOriginalRelease(release: QtoneOriginalRelease | null | undefined) {
  return !!release?.ownershipConfirmed && release.artist.trim().length >= 2 &&
    release.releaseTitle.trim().length >= 2 && release.rightsDeclaration.trim().length >= 5;
}
