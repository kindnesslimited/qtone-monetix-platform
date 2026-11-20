import Stripe from "stripe";
import { StripeSync } from "stripe-replit-sync";

export async function getUncachableStripeClient(): Promise<Stripe> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe checkout is not configured.");
  return new Stripe(key, { timeout: 15_000, maxNetworkRetries: 1 });
}

export async function getStripeSync(webhookSecret: string): Promise<StripeSync> {
  if (!process.env.DATABASE_URL || !process.env.STRIPE_SECRET_KEY) {
    throw new Error("Stripe backend is not configured.");
  }
  return new StripeSync({
    poolConfig: { connectionString: process.env.DATABASE_URL, max: 2 },
    stripeSecretKey: process.env.STRIPE_SECRET_KEY,
    stripeWebhookSecret: webhookSecret,
  });
}
