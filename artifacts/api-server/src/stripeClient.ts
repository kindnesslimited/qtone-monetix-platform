import Stripe from "stripe";
import { StripeSync } from "stripe-replit-sync";

// This workspace has an account-management MCP connection, not a runtime API
// connection. The explicitly supplied server secret is therefore used by the app.
export async function getUncachableStripeClient(): Promise<Stripe> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe checkout is not configured.");
  return new Stripe(key, { timeout: 15_000, maxNetworkRetries: 1 });
}

let sync: StripeSync | undefined;
let syncSecret: string | undefined;
export async function getStripeSync(webhookSecret: string): Promise<StripeSync> {
  if (!process.env.DATABASE_URL || !process.env.STRIPE_SECRET_KEY) {
    throw new Error("Stripe backend is not configured.");
  }
  if (!sync || syncSecret !== webhookSecret) {
    syncSecret = webhookSecret;
    sync = new StripeSync({
      poolConfig: { connectionString: process.env.DATABASE_URL, max: 2 },
      stripeSecretKey: process.env.STRIPE_SECRET_KEY,
      stripeWebhookSecret: webhookSecret,
    });
  }
  return sync;
}
