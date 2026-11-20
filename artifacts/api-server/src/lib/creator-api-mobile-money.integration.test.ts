import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, pool, qtoneCreatorsTable, creatorApiAppsTable, creatorApiPaymentsTable } from "@workspace/db";
import { creatorMobileMoneyPlan, submitCreatorCollection, refreshCreatorCollection } from "./creator-api-mobile-money";

test("live BeSoft collection stays pending until matching provider confirmation; sandbox cannot call a provider", {
  skip: process.env.RUN_CREATOR_MM_DB_TEST !== "1",
}, async () => {
  const id = randomUUID();
  const fetchBefore = globalThis.fetch;
  let creatorId: string | undefined;
  let requestCount = 0;
  let statusAmount = 999;
  // Fixture configuration exists only in this isolated test process.
  process.env.BESOFT_BASE_URL = "https://besoft.invalid/api/v1";
  process.env.BESOFT_API_KEY = "fixture-key";
  process.env.BESOFT_API_SECRET = "fixture-secret";
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "besoft.invalid", "No live provider calls are permitted by this test");
    if (init?.method === "POST") {
      requestCount++;
      const payload = JSON.parse(String(init.body));
      assert.equal(payload.payment_method, "mtn_momo_collection");
      assert.equal(payload.amount, 1000);
      assert.equal(payload.idempotency_key, `creator-website-${id}`);
      return Response.json({ data: { transaction_id: "fixture-be-123", status: "pending" } });
    }
    assert.ok(url.pathname.endsWith("/fixture-be-123/status"));
    return Response.json({ data: { transaction_id: "fixture-be-123", status: "successful", amount: statusAmount, currency: "RWF" } });
  };
  try {
    const [creator] = await db.insert(qtoneCreatorsTable).values({
      userId: `be-test:${id}`, displayName: "Temporary provider fixture", handle: `be-test-${id}`,
      countryCode: "RW", primaryCategory: "testing", status: "active",
    }).returning();
    creatorId = creator.id;
    const [app] = await db.insert(creatorApiAppsTable).values({
      creatorId, market: "qtone", name: "Temporary test website", websiteUrl: "https://example.com",
    }).returning();
    const [payment] = await db.insert(creatorApiPaymentsTable).values({
      id, appId: app.id, environment: "live", amountMinor: 1000, currency: "RWF", method: "mobile_money",
      reference: "fixture", countryCode: "RW", provider: "besoft", providerAttemptedAt: new Date(),
      idempotencyKey: id, requestHash: "fixture",
    }).returning();
    const plan = creatorMobileMoneyPlan({ countryCode: "RW", currency: "RWF", amountMinor: 1000,
      payerPhone: "250780000000", method: "mobile_money" }, "qtone");
    const submitted = await submitCreatorCollection(payment, plan);
    assert.equal(submitted.status, "pending");
    assert.equal(submitted.providerTransactionId, "fixture-be-123");
    assert.equal((await refreshCreatorCollection(submitted, app)).status, "pending", "Wrong amount must not count as payment");
    await db.update(creatorApiPaymentsTable).set({ providerCheckedAt: null }).where(eq(creatorApiPaymentsTable.id, id));
    statusAmount = 1000;
    const [ready] = await db.select().from(creatorApiPaymentsTable).where(eq(creatorApiPaymentsTable.id, id));
    const confirmed = await refreshCreatorCollection(ready, app);
    assert.equal(confirmed.status, "succeeded");
    assert.equal(confirmed.webhookStatus, "not_configured");
    assert.ok(confirmed.resolvedAt);
    assert.equal((await refreshCreatorCollection(confirmed, app)).status, "succeeded");
    const count = requestCount;
    await refreshCreatorCollection({ ...payment, environment: "sandbox" }, app);
    assert.equal(requestCount, count);
    assert.equal(requestCount, 1, "Checking status never submits another debit");
  } finally {
    globalThis.fetch = fetchBefore;
    if (creatorId) await db.delete(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, creatorId));
    await pool.end();
  }
});
