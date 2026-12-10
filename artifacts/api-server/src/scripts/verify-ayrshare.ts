/**
 * Read-only provider/storage checks plus additive table initialization.
 * Does not create provider profiles, link sessions, or publish any content.
 */
import { eq } from "drizzle-orm";
import { db, pool, qtoneMediaAssetsTable } from "@workspace/db";
import { ensureAyrshareSchema } from "../lib/ayrshare-store";
import { ayrshareConfigured, ayrshareRequest } from "../lib/ayrshare";
import { QtoneObjectStorage } from "../lib/qtone-object-storage";
import { logger } from "../lib/logger";

try {
  if (!ayrshareConfigured()) throw new Error("Required secret configuration missing.");
  await ayrshareRequest("/profiles");
  logger.info("Ayrshare read-only profile access passed");
  await ensureAyrshareSchema();
  logger.info("Ayrshare additive schema initialization passed");
  const [asset] = await db.select().from(qtoneMediaAssetsTable).where(eq(qtoneMediaAssetsTable.status, "ready")).limit(1);
  if (asset) {
    const url = await new QtoneObjectStorage().createSocialReadUrl(asset.objectPath);
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error("Signed media HEAD check failed.");
    logger.info({ status: response.status }, "Ayrshare signed media delivery passed; URL not logged");
  } else {
    logger.info("No ready asset available for signed media delivery check");
  }
} catch {
  logger.error("Ayrshare verification failed; no provider profile or social post was created");
  process.exitCode = 1;
} finally {
  await pool.end();
}
