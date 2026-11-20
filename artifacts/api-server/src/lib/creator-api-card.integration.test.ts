import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type Stripe from "stripe";
import { db, pool, qtoneCreatorsTable, creatorApiAppsTable, creatorApiPaymentsTable } from "@workspace/db";
import { creatorCardCheckout, refreshCreatorCard } from "./creator-api-card";

test("concurrent live card recovery creates one checkout; confirmed payments and refunds reconcile idempotently", {
  skip: process.env.RUN_CREATOR_CARD_DB_TEST !== "1",
}, async () => {
  const id = randomUUID();
  let creatorId: string | undefined;
  let count = 0;
  let current: Record<string, unknown>;
  const fake = {
    prices: { list: async () => ({ data: [{ id: "price_fixture", currency: "eur", unit_amount: 100,
      recurring: null, product: { metadata: { product: "creator_website_collection" } } }] }) },
    checkout: { sessions: {
      create: async (params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) => {
        count++;
        assert.equal(options.idempotencyKey, `creator-card:${id}`);
        assert.deepEqual(params.managed_payments, { enabled: false });
        assert.deepEqual(params.line_items, [{ price: "price_fixture", quantity: 1 }]);
        assert.equal(new URL(params.success_url!).origin, "https://example.com");
        current = { ...params, id: `cs_fixture_${id}`, status: "open", payment_status: "unpaid", livemode: true,
          amount_total: 100, currency: "eur", url: "https://checkout.stripe.com/fixture", payment_intent: null };
        return current;
      },
      retrieve: async () => current,
    } },
  } as unknown as Stripe;
  try {
    const [creator] = await db.insert(qtoneCreatorsTable).values({
      userId: `card-test:${id}`, displayName: "Temporary card fixture", handle: `card-test-${id}`,
      countryCode: "RW", primaryCategory: "testing", status: "active",
    }).returning();
    creatorId = creator.id;
    const [app] = await db.insert(creatorApiAppsTable).values({
      creatorId, market: "qtone", name: "Temporary official website", websiteUrl: "https://example.com",
    }).returning();
    const [payment] = await db.insert(creatorApiPaymentsTable).values({
      id, appId: app.id, environment: "live", amountMinor: 100, currency: "EUR", method: "card",
      reference: "fixture", provider: "stripe", providerAttemptedAt: new Date(), idempotencyKey: id, requestHash: "fixture",
    }).returning();
    const [first, second] = await Promise.all([
      creatorCardCheckout(payment, app, fake), creatorCardCheckout(payment, app, fake),
    ]);
    assert.equal(count, 1);
    assert.equal(first.payment.providerTransactionId, second.payment.providerTransactionId);
    assert.equal(first.checkoutUrl, "https://checkout.stripe.com/fixture");
    assert.equal((await refreshCreatorCard(first.payment, app, fake)).status, "pending", "Browser return alone cannot confirm payment");
    current = { ...current!, status: "complete", payment_status: "paid",
      payment_intent: { status: "succeeded", amount_received: 100, currency: "eur", latest_charge: { amount_refunded: 0 } } };
    const paid = await refreshCreatorCard(first.payment, app, fake);
    assert.equal(paid.status, "succeeded");
    assert.equal(paid.webhookStatus, "not_configured");
    const duplicate = await refreshCreatorCard(paid, app, fake);
    assert.equal(duplicate.resolvedAt?.toISOString(), paid.resolvedAt?.toISOString());
    assert.equal(count, 1, "Polling a paid card never submits another checkout");
    current = { ...current, payment_intent: {
      status: "succeeded", amount_received: 100, currency: "eur", latest_charge: { amount_refunded: 100 },
    } };
    assert.equal((await refreshCreatorCard(paid, app, fake)).status, "refunded");
    const [saved] = await db.select().from(creatorApiPaymentsTable).where(eq(creatorApiPaymentsTable.id, id));
    assert.equal(saved.status, "refunded");
  } finally {
    if (creatorId) await db.delete(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, creatorId));
    await pool.end();
  }
});
