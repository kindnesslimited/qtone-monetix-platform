import app from "./app";
import {
  closeAllRemoteBrowserSessions,
  handleRemoteBrowserWebSocketUpgrade,
} from "./lib/remote-browser-replit";
import { reconcileQtoneMembershipOrders } from "./lib/qtone-member-payments";
import { logger } from "./lib/logger";
import { initMonetixStripe } from "./lib/monetix-stripe-setup";
import { initMonetixPaypal } from "./lib/monetix-paypal";
import { initPaypalCommerce, reconcilePaypalCommerce } from "./lib/paypal-commerce";
import { startFinanceReconciliationWorker } from "./lib/finance-reconciliation-worker";
import { bbRadioConfigurationStatus } from "./lib/bb-radio-partner";
import { startPaymentReadinessRecovery } from "./lib/payment-readiness-recovery";
import { pool } from "@workspace/db";
import { guardIdleDatabaseConnections } from "./lib/database-pool-guard";

guardIdleDatabaseConnections(pool);

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  const bbRadioConfiguration = bbRadioConfigurationStatus();
  if (bbRadioConfiguration !== "ready") {
    logger.warn({ configuration: bbRadioConfiguration },
      "B&B subscriber radio signing configuration is unavailable");
  } else {
    logger.info("B&B subscriber radio signing configuration is ready");
  }
  const paymentSetup = Promise.allSettled([initMonetixStripe(), initMonetixPaypal(), initPaypalCommerce()]);
  startPaymentReadinessRecovery(paymentSetup);
  setInterval(() => { void reconcilePaypalCommerce().catch(() => {}); }, 60_000).unref();
  setInterval(() => { void reconcileQtoneMembershipOrders().catch(() => {}); }, 60_000).unref();
  startFinanceReconciliationWorker();
});

server.on("upgrade", (req, socket, head) => {
  void handleRemoteBrowserWebSocketUpgrade(req, socket, head).then(handled => {
    if (!handled && !socket.destroyed) socket.destroy();
  }).catch(() => {
    if (!socket.destroyed) socket.destroy();
  });
});

process.once("SIGTERM", () => {
  server.close();
  void closeAllRemoteBrowserSessions();
});
