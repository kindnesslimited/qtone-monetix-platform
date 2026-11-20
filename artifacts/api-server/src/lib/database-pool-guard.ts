import { logger } from "./logger";

/** pg removes failed idle clients itself, but emits "error" on the pool.
 * An unhandled pool error kills the entire API (including active browsers).
 * Do not catch query failures or retry transactions/financial operations here.
 */
export function guardIdleDatabaseConnections(
  pool: { on(event: "error", listener: (error: unknown) => void): unknown },
  report: (details: { failureType: string; code?: string }) => void =
    details => logger.error(details, "An idle database connection closed; the pool will replace it."),
): void {
  pool.on("error", error => {
    const code = (error as { code?: unknown })?.code;
    report({ failureType: error instanceof Error ? error.name : "Unknown",
      code: typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? code : undefined });
  });
}
