import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool, qtoneCreatorsTable, qtoneCreatorSessionsTable, qtoneContentTable } from "@workspace/db";
import { GetCreatorApiPortalResponse, CreateCreatorApiAppResponse, CreateCreatorApiKeyResponse, CreateCreatorWebsitePaymentResponse } from "@workspace/api-zod";

test("Creator API websites and sandbox payments are isolated, revocable, idempotent and never grant live financial capabilities", {
  skip: process.env.RUN_CREATOR_API_TEST !== "1",
}, async () => {
  const users = [`email:creator-api-${randomUUID()}`, `email:creator-api-${randomUUID()}`];
  const creators = [randomUUID(), randomUUID()];
  const tokens = [randomBytes(32).toString("hex"), randomBytes(32).toString("hex")];
  const hostHeaders = { Host: "monetix.it", "X-Forwarded-Host": "monetix.it", "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" };
  const headers = (index = 0) => ({ ...hostHeaders, Cookie: `qtone_creator_session=${tokens[index]}` });
  const endpoint = "http://localhost:8080/api/creator-api";
  try {
    for (let i = 0; i < 2; i++) {
      await db.insert(qtoneCreatorSessionsTable).values({
        userId: users[i], sessionTokenHash: createHmac("sha256", process.env.SESSION_SECRET!)
          .update(`qtone-creator-session:${tokens[i]}`).digest("hex"),
        expiresAt: new Date(Date.now() + 10 * 60_000),
      });
      await db.insert(qtoneCreatorsTable).values({
        id: creators[i], userId: users[i], handle: `apitest-${randomUUID()}`, displayName: "API regression fixture",
        countryCode: "IT", primaryCategory: "Testing", status: "active",
      });
    }
    await db.insert(qtoneContentTable).values([
      { creatorId: creators[0], title: "Published API fixture", category: "Testing", contentType: "text", status: "published" },
      { creatorId: creators[0], title: "Private draft API fixture", category: "Testing", contentType: "text", status: "draft" },
      { creatorId: creators[1], title: "Other creator API fixture", category: "Testing", contentType: "text", status: "published" },
    ]);
    const anonymous = await fetch(`${endpoint}/portal`);
    assert.equal(anonymous.status, 401);
    const initial = await fetch(`${endpoint}/portal`, { headers: headers() });
    assert.equal(initial.status, 200);
    const initialPortal = GetCreatorApiPortalResponse.parse(await initial.json());
    assert.equal(initialPortal.billing.amountMinor, 5000);
    assert.equal(initialPortal.billing.currency, "USD");
    assert.equal(typeof initialPortal.livePaymentsEnabled, "boolean");
    const badWebsite = await fetch(`${endpoint}/apps`, {
      method: "POST", headers: headers(), body: JSON.stringify({ name: "Unsafe", websiteUrl: "http://127.0.0.1/" }),
    });
    assert.equal(badWebsite.status, 400);
    const created = await fetch(`${endpoint}/apps`, {
      method: "POST", headers: headers(), body: JSON.stringify({ name: "Creator API fixture", websiteUrl: "https://creator-api.example.com/" }),
    });
    assert.equal(created.status, 201);
    const appResult = CreateCreatorApiAppResponse.parse(await created.json());
    const appId = appResult.app.id;
    assert.match(appResult.webhookSecret, /^[a-f0-9]{64}$/);
    const crossOwner = await fetch(`${endpoint}/apps/${appId}/keys`, {
      method: "POST", headers: headers(1), body: JSON.stringify({ environment: "sandbox" }),
    });
    assert.equal(crossOwner.status, 404);
    const keyRequest = await fetch(`${endpoint}/apps/${appId}/keys`, {
      method: "POST", headers: headers(), body: JSON.stringify({ environment: "sandbox" }),
    });
    assert.equal(keyRequest.status, 201);
    const key = CreateCreatorApiKeyResponse.parse(await keyRequest.json());
    const apiHeaders = { ...hostHeaders, Authorization: `Bearer ${key.secret}` };
    const content = await fetch(`${endpoint}/v1/content`, { headers: apiHeaders });
    assert.equal(content.status, 200);
    const feed = await content.json() as { data: { title: string }[] };
    assert.deepEqual(feed.data.map(item => item.title), ["Published API fixture"]);
    const wrongMarket = await fetch(`${endpoint}/v1/content`, {
      headers: { ...apiHeaders, "X-Forwarded-Host": "qtone.info", Host: "qtone.info" },
    });
    assert.equal(wrongMarket.status, 403);
    const input = { amountMinor: 750, currency: "USD", method: "card", reference: "sandbox-only" };
    const paymentHeaders = { ...apiHeaders, "Idempotency-Key": randomUUID() };
    const attempts = await Promise.all([1, 2].map(() => fetch(`${endpoint}/v1/payments`, {
      method: "POST", headers: paymentHeaders, body: JSON.stringify(input),
    })));
    assert.deepEqual(attempts.map(response => response.status), [201, 201]);
    const results = await Promise.all(attempts.map(async response => CreateCreatorWebsitePaymentResponse.parse(await response.json())));
    assert.equal(results[0].id, results[1].id);
    assert.equal(results[0].status, "pending");
    assert.equal(results[0].environment, "sandbox");
    const changed = await fetch(`${endpoint}/v1/payments`, {
      method: "POST", headers: paymentHeaders, body: JSON.stringify({ ...input, amountMinor: 751 }),
    });
    assert.equal(changed.status, 409);
    const simulations = await Promise.all([1, 2].map(() => fetch(`${endpoint}/payments/${results[0].id}/simulate`, {
      method: "POST", headers: headers(), body: JSON.stringify({ status: "succeeded" }),
    })));
    assert.deepEqual(simulations.map(response => response.status), [200, 200]);
    const reversal = await fetch(`${endpoint}/payments/${results[0].id}/simulate`, {
      method: "POST", headers: headers(), body: JSON.stringify({ status: "failed" }),
    });
    assert.equal(reversal.status, 409);
    const portal = GetCreatorApiPortalResponse.parse(await (await fetch(`${endpoint}/portal`, { headers: headers() })).json());
    assert.equal(portal.payments.length, 1);
    assert.equal(portal.payments[0].status, "succeeded");
    assert.equal(portal.payments[0].webhookStatus, "not_configured");
    assert.ok(!JSON.stringify(portal).includes(key.secret), "Raw API keys never reappear in dashboard payloads");
    assert.ok(!JSON.stringify(portal).includes(appResult.webhookSecret), "Webhook secrets are displayed only at creation");
    const live = await fetch(`${endpoint}/apps/${appId}/keys`, {
      method: "POST", headers: headers(), body: JSON.stringify({ environment: "live" }),
    });
    assert.equal(live.status, 201, "Key creation does not charge a Payment API subscription");
    const liveKey = CreateCreatorApiKeyResponse.parse(await live.json());
    const liveHeaders = { ...apiHeaders, Authorization: `Bearer ${liveKey.secret}` };
    assert.equal((await fetch(`${endpoint}/v1/content`, { headers: liveHeaders })).status, 402);
    assert.equal((await fetch(`${endpoint}/v1/payments`, {
      method: "POST", headers: { ...liveHeaders, "Idempotency-Key": randomUUID() }, body: JSON.stringify({ ...input, amountMinor: 10 }),
    })).status, 400, "Live cards validate Stripe minimums before requesting checkout");
    const revoke = await fetch(`${endpoint}/keys/${key.key.id}`, { method: "DELETE", headers: headers() });
    assert.equal(revoke.status, 200);
    assert.equal((await fetch(`${endpoint}/v1/content`, { headers: apiHeaders })).status, 401);
    const untouched = await db.select().from(qtoneContentTable).where(inArray(qtoneContentTable.creatorId, creators));
    assert.ok(untouched.every(row => row.views === 0 && row.qualifiedViews === 0), "API reads never fabricate qualified views");
  } finally {
    await db.delete(qtoneCreatorsTable).where(inArray(qtoneCreatorsTable.id, creators));
    for (const userId of users) await db.delete(qtoneCreatorSessionsTable).where(eq(qtoneCreatorSessionsTable.userId, userId));
    await pool.end();
  }
});
