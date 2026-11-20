import { rm } from "node:fs/promises";
import { logger } from "./logger";

/** Chromium can finish profile writes briefly after context.close() resolves.
 * A failed temporary-directory removal must never crash the API or live radio.
 */
export async function removeClosedBrowserDirectory(
  directory: string,
  remove: typeof rm = rm,
): Promise<void> {
  try {
    await remove(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    logger.warn({ code: typeof code === "string" ? code : "CLEANUP_FAILED" },
      "Closed browser directory cleanup failed; other sessions and radio remain running.");
  }
}
