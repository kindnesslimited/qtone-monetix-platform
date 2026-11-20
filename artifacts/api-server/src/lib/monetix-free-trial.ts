import { db, monetixFreeTrialsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

export const MONETIX_FREE_TRIAL_MS = 7 * 24 * 60 * 60 * 1000;
let schemaReady: Promise<void> | undefined;

// Independent of payment credentials: a free trial must not require Stripe setup.
async function ensureSchema() {
  if (!schemaReady) schemaReady = db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('monetix-free-trial-schema'))`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS monetix_free_trials (
      user_id text PRIMARY KEY,
      started_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL
    )`);
  }).catch(error => { schemaReady = undefined; throw error; });
  await schemaReady;
}

/** One fixed trial per authenticated account, never reset on a different device. */
export async function getOrStartMonetixFreeTrial(userId: string) {
  await ensureSchema();
  await db.insert(monetixFreeTrialsTable).values({ userId,
    expiresAt: sql`now() + interval '7 days'`,
  }).onConflictDoNothing({ target: monetixFreeTrialsTable.userId });
  const [trial] = await db.select().from(monetixFreeTrialsTable)
    .where(eq(monetixFreeTrialsTable.userId, userId)).limit(1);
  if (!trial) throw new Error("Could not recover Monetix free trial.");
  return trial;
}
