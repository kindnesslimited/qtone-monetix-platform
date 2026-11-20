import { drainFinanceNotifications } from "./company-policy-service";
import { reconcileCompanyTransfers } from "../routes/qtone-company-settlements";
import { reconcileApprovedCreatorBatches } from "../routes/qtone-cashout-batches";
import { logger } from "./logger";

let running = false;
export function startFinanceReconciliationWorker() {
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void Promise.allSettled([
      drainFinanceNotifications(), reconcileCompanyTransfers(), reconcileApprovedCreatorBatches(),
    ]).then(results => {
      if (results.some(result => result.status === "rejected")) {
        logger.warn("Financial reconciliation or notification delivery is unavailable; no new payment was submitted.");
      }
    }).finally(() => { running = false; });
  }, 30_000);
  timer.unref();
}
