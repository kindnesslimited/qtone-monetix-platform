import type { QtoneAdminCommunicationBatchResult } from "@workspace/api-client-react";

export type CampaignProgress = QtoneAdminCommunicationBatchResult & { paused?: boolean };

/** Dispatch only already-queued recipients; never recreate or retry deliveries. */
export async function runCampaignBatches(
  send: () => Promise<QtoneAdminCommunicationBatchResult>,
  options: {
    shouldStop: () => boolean;
    onProgress: (progress: CampaignProgress) => Promise<unknown> | unknown;
    wait?: () => Promise<void>;
  },
): Promise<CampaignProgress> {
  let progress: CampaignProgress = { accepted: 0, failed: 0, remaining: 0 };
  while (!options.shouldStop()) {
    // A rejected/ambiguous network request deliberately escapes: no automatic retry.
    const batch = await send();
    progress = {
      accepted: progress.accepted + batch.accepted,
      failed: progress.failed + batch.failed,
      remaining: batch.remaining,
      blockedReason: batch.blockedReason,
    };
    await options.onProgress(progress);
    if (batch.blockedReason || batch.failed > 0) return { ...progress, paused: batch.remaining > 0 };
    if (batch.remaining === 0) return progress;
    if (batch.accepted + batch.failed === 0) return {
      ...progress, paused: true,
      blockedReason: "Another dispatch may still be running. Refresh its status before resuming.",
    };
    await (options.wait ?? (() => new Promise<void>(resolve => setTimeout(resolve, 1000))))();
  }
  return { ...progress, paused: true };
}
