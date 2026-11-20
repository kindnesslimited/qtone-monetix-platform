import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, pool, monetixCardPassesTable, qtoneEligibleSalesTable, qtoneRewardRulesTable } from "@workspace/db";
import { createPaypalPass, confirmPaypalPass } from "./monetix-paypal";
import type { PaypalOrder } from "./monetix-paypal-policy";

// Real development DB, simulated PayPal HTTP. Never creates a live charge.
test("PayPal capture grants one pass and one reward sale, retries do not extend access, and refunds revoke both", {
  skip: process.env.RUN_PAYPAL_DB_TEST !== "1",
}, async () => {
  const userId = `paypal-regression:${randomUUID()}`;
  const fetchBefore = globalThis.fetch;
  let providerOrder: PaypalOrder | null = null;
  let createCount = 0;
  let captureCount = 0;
  let captureStatus = "COMPLETED";
  const originalOrigin = process.env.MONETIX_PUBLIC_ORIGIN;
  process.env.MONETIX_PUBLIC_ORIGIN = "https://monetix.it";
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    assert.ok(url.startsWith("https://api-m.paypal.com/"), "Only the simulated PayPal endpoint is allowed");
    let body: unknown;
    if (url.endsWith("/v1/oauth2/token")) {
      body = { access_token: "simulated-not-a-real-token", expires_in: 60 };
    } else if (url.endsWith("/v2/checkout/orders") && init?.method === "POST") {
      createCount++;
      const sent = JSON.parse(String(init.body));
      assert.equal(sent.payment_source.paypal.experience_context.landing_page, "GUEST_CHECKOUT");
      assert.equal(sent.payment_source.paypal.experience_context.shipping_preference, "NO_SHIPPING");
      assert.equal(sent.payment_source.paypal.experience_context.contact_preference, "NO_CONTACT_INFO");
      assert.equal(sent.purchase_units[0].amount.value, "0.50");
      assert.equal(sent.purchase_units[0].amount.currency_code, "EUR");
      assert.equal(sent.payment_source.paypal.experience_context.return_url, "https://monetix.it/access?paypal=1");
      providerOrder = {
        id: "PAYPALTEST123456", intent: "CAPTURE", status: "CREATED",
        purchase_units: sent.purchase_units,
        links: [{ rel: "payer-action", href: "https://www.paypal.com/checkoutnow?token=PAYPALTEST123456" }],
      };
      body = providerOrder;
    } else if (url.endsWith("/capture")) {
      captureCount++;
      assert.equal(providerOrder?.status, "APPROVED");
      providerOrder!.status = "COMPLETED";
      providerOrder!.purchase_units![0].payments = {
        captures: [{ id: "CAPTURETEST123456", status: "COMPLETED", amount: { currency_code: "EUR", value: "0.50" } }],
      };
      body = providerOrder;
    } else if (url.endsWith("/v2/payments/captures/CAPTURETEST123456")) {
      body = { id: "CAPTURETEST123456", status: captureStatus, amount: { currency_code: "EUR", value: "0.50" },
        seller_receivable_breakdown: { net_amount: { currency_code: "EUR", value: "0.15" }, paypal_fee: { currency_code: "EUR", value: "0.35" } } };
    } else if (url.endsWith("/v2/checkout/orders/PAYPALTEST123456")) {
      body = providerOrder;
    } else throw new Error("Unexpected provider call in simulation");
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const first = await createPaypalPass(userId, "XQ");
    assert.equal(first.order.status, "pending");
    assert.ok(first.checkoutUrl?.startsWith("https://www.paypal.com/"));
    const retry = await createPaypalPass(userId, "XQ");
    assert.equal(retry.order.id, first.order.id);
    assert.equal(createCount, 1);
    assert.equal((await confirmPaypalPass(first.order, true)).status, "pending", "No buyer approval means no capture or access");
    assert.ok(providerOrder);
    (providerOrder as PaypalOrder).status = "APPROVED";
    const paid = await confirmPaypalPass(first.order, true);
    assert.equal(paid.status, "paid");
    assert.ok(paid.accessExpiresAt && paid.paidAt);
    assert.equal(paid.accessExpiresAt.getTime() - paid.paidAt.getTime(), 30 * 86_400_000);
    const repeated = await confirmPaypalPass(first.order, true);
    assert.equal(repeated.accessExpiresAt?.getTime(), paid.accessExpiresAt.getTime());
    assert.equal(captureCount, 1);
    const sales = await db.select().from(qtoneEligibleSalesTable).where(eq(qtoneEligibleSalesTable.sourceReference, first.order.id));
    assert.equal(sales.length, 1);
    assert.equal(sales[0].supplierCode, "paypal");
    assert.equal(sales[0].saleAmountMinor, 50);
    assert.equal(sales[0].commissionAmountMinor, 15);
    assert.equal(sales[0].commissionStatus, "confirmed");
    captureStatus = "REFUNDED";
    const refunded = await confirmPaypalPass(paid);
    assert.equal(refunded.status, "refunded");
    assert.ok(refunded.accessExpiresAt!.getTime() <= Date.now());
    const [sale] = await db.select().from(qtoneEligibleSalesTable).where(eq(qtoneEligibleSalesTable.sourceReference, first.order.id));
    assert.equal(sale.saleStatus, "refunded");
  } finally {
    globalThis.fetch = fetchBefore;
    if (originalOrigin === undefined) delete process.env.MONETIX_PUBLIC_ORIGIN;
    else process.env.MONETIX_PUBLIC_ORIGIN = originalOrigin;
    const passes = await db.select().from(monetixCardPassesTable).where(eq(monetixCardPassesTable.userId, userId));
    for (const pass of passes) await db.delete(qtoneEligibleSalesTable).where(eq(qtoneEligibleSalesTable.sourceReference, pass.id));
    await db.delete(monetixCardPassesTable).where(eq(monetixCardPassesTable.userId, userId));
    await db.delete(qtoneRewardRulesTable).where(and(eq(qtoneRewardRulesTable.countryCode, "XQ"), eq(qtoneRewardRulesTable.supplierCode, "paypal")));
    await pool.end();
  }
});
