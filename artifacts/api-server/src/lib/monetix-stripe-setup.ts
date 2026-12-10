import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { db, monetixStripeWebhooksTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { runMigrations } from "stripe-replit-sync";
import { getStripeSync, getUncachableStripeClient } from "../stripeClient";
import { logger } from "./logger";
import { recoverMonetixWebhook } from "./monetix-stripe-webhook-recovery";

let ready = false;
let initialization: Promise<void> | undefined;
const approvedLegacyDevelopmentWebhook = {
  endpointId: "we_1UWDHoGtsNUI6sgCjOXpkP8w",
  url: "https://e103d750-65bd-45e8-90ae-8e5111dec6db-00-2uoudsrbehzk9.archer.replit.dev/api/monetix/card/webhook",
};
export function monetixStripeReady() { return ready; }

function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("Webhook encryption is not configured.");
  return createHash("sha256").update(`monetix-stripe-webhook:${secret}`).digest();
}
function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map(part => part.toString("base64url")).join(".");
}
function decrypt(value: string) {
  const [iv, tag, body] = value.split(".").map(part => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}
export function monetixWebhookUrl() {
  // Development and published databases have different signing secrets; never
  // register both environments' endpoints against the same public callback URL.
  const developmentHost = process.env.REPLIT_DEV_DOMAIN || process.env.REPLIT_DOMAINS?.split(",")[0];
  const origin = new URL(process.env.NODE_ENV === "development" && developmentHost
    ? `https://${developmentHost}`
    : process.env.MONETIX_PUBLIC_ORIGIN || "https://monetix.it");
  if (origin.protocol !== "https:" || origin.pathname !== "/") throw new Error("Invalid Monetix origin.");
  return `${origin.origin}/api/monetix/card/webhook`;
}
export async function monetixWebhookSecret() {
  const [row] = await db.select().from(monetixStripeWebhooksTable)
    .where(eq(monetixStripeWebhooksTable.url, monetixWebhookUrl())).limit(1);
  if (!row || row.stripeAccountId !== process.env.MONETIX_STRIPE_ACCOUNT_ID) {
    throw new Error("Monetix webhook is not configured.");
  }
  return decrypt(row.secretCipher);
}

export async function initMonetixStripe(): Promise<void> {
  if (!process.env.STRIPE_SECRET_KEY) return;
  if (initialization) return initialization;
  let phase = "account";
  initialization = (async () => {
    const stripe = await getUncachableStripeClient();
    const account = await stripe.accounts.retrieve(null);
    if (!process.env.MONETIX_STRIPE_ACCOUNT_ID || account.id !== process.env.MONETIX_STRIPE_ACCOUNT_ID) {
      throw new Error("Stripe key does not match Monetix's approved account.");
    }
    if (!account.charges_enabled) throw new Error("The Stripe account cannot currently accept charges.");
    if (process.env.NODE_ENV === "production") {
      const balance = await stripe.balance.retrieve();
      if (!balance.livemode) throw new Error("Published Monetix card checkout requires a live-mode Stripe key.");
    }
    phase = "storage";
    // Additive, idempotent startup migrations also run after publishing.
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS monetix_card_passes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text NOT NULL,
        country_code text NOT NULL, checkout_session_id text,
        payment_intent_id text, status text NOT NULL DEFAULT 'pending',
        amount_minor integer NOT NULL DEFAULT 100, currency text NOT NULL DEFAULT 'eur',
        paid_at timestamptz, access_expires_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS monetix_card_user_expiry_idx ON monetix_card_passes(user_id, access_expires_at);
      CREATE UNIQUE INDEX IF NOT EXISTS monetix_card_checkout_unique ON monetix_card_passes(checkout_session_id);
      CREATE TABLE IF NOT EXISTS monetix_stripe_webhooks (
        url text PRIMARY KEY, stripe_account_id text NOT NULL, endpoint_id text NOT NULL,
        secret_cipher text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await runMigrations({ databaseUrl: process.env.DATABASE_URL! });
    await db.execute(sql`SELECT 1 FROM stripe.accounts LIMIT 1`);
    const url = monetixWebhookUrl();
    phase = "webhook";
    await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('monetix-stripe-webhook'))`);
      const [existing] = await tx.select().from(monetixStripeWebhooksTable)
        .where(eq(monetixStripeWebhooksTable.url, url)).limit(1);
      const endpoint = await recoverMonetixWebhook(
        stripe.webhookEndpoints, existing, account.id, url, process.env.REPL_ID,
        approvedLegacyDevelopmentWebhook,
      );
      if (!endpoint) return;
      await tx.insert(monetixStripeWebhooksTable).values({
        url, stripeAccountId: account.id, endpointId: endpoint.endpointId,
        secretCipher: encrypt(endpoint.secret),
      }).onConflictDoUpdate({
        target: monetixStripeWebhooksTable.url,
        set: { stripeAccountId: account.id, endpointId: endpoint.endpointId, secretCipher: encrypt(endpoint.secret), createdAt: new Date() },
      });
    });
    phase = "sync";
    const sync = await getStripeSync(await monetixWebhookSecret());
    ready = true;
    logger.info({ accountId: account.id }, "Monetix Stripe checkout initialized");
    void sync.syncBackfill({ object: "all" }).catch(() => {
      logger.warn("Stripe reporting backfill could not finish; card verification remains available.");
    });
  })().catch(error => {
    ready = false;
    initialization = undefined;
    // SDK errors can contain request details; do not log raw Stripe objects.
    logger.error({ failureType: error instanceof Error ? error.name : "SetupError", phase }, "Monetix Stripe setup unavailable; check account access and webhook configuration.");
  });
  return initialization;
}
