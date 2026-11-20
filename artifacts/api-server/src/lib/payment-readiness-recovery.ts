import { initMonetixStripe, monetixStripeReady } from "./monetix-stripe-setup";
import { initMonetixPaypal, monetixPaypalReady } from "./monetix-paypal";
import { initPaypalCommerce, commercePaypalReady } from "./paypal-commerce";

/** Recover transient startup configuration failures without taking a payment.
 * Each provider still verifies its own account, callback ownership and signatures.
 */
export function startPaymentReadinessRecovery(initialization?: Promise<unknown>) {
  // Development can intentionally have a disabled development callback. Do not
  // repeatedly query live providers or try to repair it from the preview.
  if (process.env.NODE_ENV !== "production") return () => {};
  let running = false;
  let startupComplete = !initialization;
  if (initialization) void initialization.then(
    () => { startupComplete = true; },
    () => { startupComplete = true; },
  );
  const timer = setInterval(() => {
    if (running || !startupComplete) return;
    running = true;
    void (async () => {
      if (process.env.STRIPE_SECRET_KEY && !monetixStripeReady()) await initMonetixStripe();
      if (process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET) {
        if (!monetixPaypalReady()) await initMonetixPaypal();
        if (!commercePaypalReady("qtone") || !commercePaypalReady("monetix")) await initPaypalCommerce();
      }
    })().catch(() => {
      // Provider initializers emit redacted diagnostics. Never log raw SDK errors.
    }).finally(() => { running = false; });
  }, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
