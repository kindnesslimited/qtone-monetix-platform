import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, pool, qtoneCreatorSessionsTable, qtoneUsersTable } from "@workspace/db";
import { UpdateQtoneMemberCountryResponse } from "@workspace/api-zod";

// Explicit opt-in: this test needs the local API workflow and development DB.
test("Monetix country saves return the complete contract and persist across reloads", {
  skip: process.env.RUN_QTONE_API_INTEGRATION !== "1",
}, async () => {
  const userId = `email:country-regression-${randomUUID()}`;
  const token = randomBytes(32).toString("hex");
  assert.ok(process.env.SESSION_SECRET, "The local API session secret is required");
  const hash = createHmac("sha256", process.env.SESSION_SECRET)
    .update(`qtone-creator-session:${token}`).digest("hex");
  const headers = {
    Host: "monetix.it",
    "X-Forwarded-Host": "monetix.it",
    "Content-Type": "application/json",
    "Sec-Fetch-Site": "same-origin",
    Cookie: `qtone_creator_session=${token}`,
  };
  try {
    await db.insert(qtoneCreatorSessionsTable).values({
      userId, sessionTokenHash: hash, expiresAt: new Date(Date.now() + 60_000),
    });
    const saved = await fetch("http://localhost:8080/api/qtone/me/country", {
      method: "PATCH", headers, body: JSON.stringify({ countryCode: "IT" }),
    });
    const savedBody = await saved.json();
    assert.equal(saved.status, 200, JSON.stringify(savedBody));
    const result = UpdateQtoneMemberCountryResponse.parse(savedBody);
    assert.equal(result.countryCode, "IT");
    assert.equal(result.supportsAccountSwitching, true);
    const reloaded = await fetch("http://localhost:8080/api/qtone/me", { headers });
    assert.equal(reloaded.status, 200);
    assert.equal(UpdateQtoneMemberCountryResponse.parse(await reloaded.json()).countryCode, "IT");
    const config = await fetch("http://localhost:8080/api/monetix/paypal/config", { headers });
    const configuration = await config.json() as Record<string, unknown>;
    assert.deepEqual(Object.keys(configuration).sort(), ["accessDays", "amountMinor", "available", "currency"]);
    assert.equal(configuration.amountMinor, 100);
    const crossSite = await fetch("http://localhost:8080/api/monetix/paypal/checkout", {
      method: "POST", headers: { ...headers, "Sec-Fetch-Site": "cross-site", Origin: "https://untrusted.example" },
    });
    assert.ok([401, 403].includes(crossSite.status), "Cross-origin payment initiation is rejected before contacting PayPal");
    const anotherPayment = await fetch("http://localhost:8080/api/monetix/paypal/checkout/OTHERORDER12345/confirm", {
      method: "POST", headers,
    });
    assert.equal(anotherPayment.status, 404, "A payment not owned by this account is never captured");
    const anonymousCheckout = await fetch("http://localhost:8080/api/monetix/paypal/checkout", {
      method: "POST", headers: { ...headers, Cookie: "" },
    });
    assert.equal(anonymousCheckout.status, 401);
    const unsignedWebhook = await fetch("http://localhost:8080/api/monetix/paypal/webhook", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event_type: "PAYMENT.CAPTURE.COMPLETED" }),
    });
    assert.equal(unsignedWebhook.status, 400);
    const wrongMarket = await fetch("http://localhost:8080/api/qtone/me/country", {
      method: "PATCH", headers, body: JSON.stringify({ countryCode: "RW" }),
    });
    assert.equal(wrongMarket.status, 400);
    const anonymous = await fetch("http://localhost:8080/api/qtone/me/country", {
      method: "PATCH", headers: { ...headers, Cookie: "" },
      body: JSON.stringify({ countryCode: "IT" }),
    });
    assert.equal(anonymous.status, 401);
  } finally {
    await db.delete(qtoneCreatorSessionsTable).where(eq(qtoneCreatorSessionsTable.userId, userId));
    await db.delete(qtoneUsersTable).where(eq(qtoneUsersTable.clerkUserId, userId));
    await pool.end();
  }
});
