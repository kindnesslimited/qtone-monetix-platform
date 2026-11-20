import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, pool, paypalCommerceTable, qtoneCreatorsTable, qtoneEligibleSalesTable,
  qtoneRewardRulesTable, qtoneUtilityOrdersTable, qtoneAdminAuditTable } from "@workspace/db";
import { createPaypalUtilityCheckout, refreshPaypalCommerce, cancelPaypalSubscription } from "./paypal-commerce";

// This is a regression fixture, NOT evidence of a live payment. Every HTTP call is intercepted.
test("PayPal commerce DB regression: exact utility capture, recurring fee-net funds, retry and refund", {
  skip: process.env.RUN_PAYPAL_COMMERCE_DB_TEST !== "1",
}, async () => {
  const originalFetch = globalThis.fetch;
  const userId = `paypal-commerce-test-${randomUUID()}`;
  const utilityId = randomUUID(), utilityPaymentId = randomUUID(), subscriptionId = randomUUID();
  const creatorId = randomUUID(), saleId = `SALE${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const country = "ZZ"; // Isolated synthetic country; never overlaps production finance.
  const now = new Date();
  let captureStatus = "COMPLETED", saleStatus = "completed", subscriptionStatus = "ACTIVE";
  let creates = 0, captures = 0, showSubscriptionSale = false;
  let providerOrder: Record<string, any> | undefined;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    assert.ok(url.startsWith("https://api-m.paypal.com/"), "No live external calls allowed in this test");
    let body: unknown;
    if (url.endsWith("/v1/oauth2/token")) body = { access_token: "regression-fixture", expires_in: 60 };
    else if (url.endsWith("/v2/checkout/orders") && init?.method === "POST") {
      creates++;
      const sent = JSON.parse(String(init.body));
      assert.equal(sent.purchase_units[0].amount.value, "0.68");
      assert.equal(sent.payment_source.paypal.experience_context.landing_page, "GUEST_CHECKOUT");
      assert.equal(sent.payment_source.paypal.experience_context.shipping_preference, "NO_SHIPPING");
      assert.equal(sent.payment_source.paypal.experience_context.contact_preference, "NO_CONTACT_INFO");
      assert.equal(sent.purchase_units[0].amount.currency_code, "USD");
      providerOrder = { id: "COMMERCEORDER1234", status: "CREATED", purchase_units: sent.purchase_units,
        links: [{ rel: "payer-action", href: "https://www.paypal.com/checkoutnow?token=COMMERCEORDER1234" }] };
      body = providerOrder;
    } else if (url.endsWith("/COMMERCEORDER1234/capture")) {
      captures++; assert.equal(init?.headers && (init.headers as Record<string,string>)["PayPal-Request-Id"], `capture-${utilityPaymentId}`);
      providerOrder!.status = "COMPLETED";
      providerOrder!.purchase_units[0].payments = { captures: [{ id: "COMMERCECAPTURE123" }] };
      body = providerOrder;
    } else if (url.endsWith("/v2/checkout/orders/COMMERCEORDER1234")) body = providerOrder;
    else if (url.endsWith("/v2/payments/captures/COMMERCECAPTURE123")) body = {
      id: "COMMERCECAPTURE123", status: captureStatus, amount: { currency_code: "USD", value: "0.68" },
      seller_receivable_breakdown: { net_amount: { currency_code: "USD", value: "0.30" }, paypal_fee: { currency_code: "USD", value: "0.38" } },
    };
    else if (url.includes("/v1/billing/subscriptions/I-COMMERCETEST/transactions")) body = {
      transactions: showSubscriptionSale ? [{ id: saleId, status: saleStatus.toUpperCase() }] : [],
    };
    else if (url.endsWith("/v1/billing/subscriptions/I-COMMERCETEST/cancel")) {
      subscriptionStatus = "CANCELLED"; return new Response(null, { status: 204 });
    } else if (url.endsWith("/v1/billing/subscriptions/I-COMMERCETEST")) body = {
      id: "I-COMMERCETEST", plan_id: "P-COMMERCETEST", custom_id: subscriptionId, status: subscriptionStatus, quantity: "1",
    };
    else if (url.endsWith(`/v1/payments/sale/${saleId}`)) body = {
      id: saleId, state: saleStatus, billing_agreement_id: "I-COMMERCETEST",
      create_time: now.toISOString(), amount: { currency: "USD", total: "50.00" },
      transaction_fee: { currency: "USD", value: "2.00" },
    };
    else throw new Error(`Unexpected fixture request: ${url}`);
    return Response.json(body);
  };
  try {
    await db.insert(qtoneCreatorsTable).values({ id: creatorId, userId, handle: userId, displayName: "PayPal regression fixture",
      countryCode: country, primaryCategory: "other", status: "active" });
    await db.insert(qtoneUtilityOrdersTable).values({
      id: utilityId, userId, receiptTokenHash: randomUUID(), status: "payment_pending",
      collectionProvider: "paypal", providerPaymentTransactionId: `paypal:${utilityPaymentId}`,
      verticalId: "airtime", serviceName: "Regression only", providerName: "Regression only", productId: "fixture",
      productName: "Regression only", deliveryMethodId: "fixture", pricingType: "flexible", minAmount: 1, maxAmount: 10000,
      amount: 1000, customerChargeAmount: 1000, serviceAccountCipher: "fixture-not-used",
      maskedServiceAccount: "***", efasheTransactionId: randomUUID(), quoteExpiresAt: new Date(Date.now() + 900000),
    });
    const [utilityPayment] = await db.insert(paypalCommerceTable).values({
      id: utilityPaymentId, userId, market: "qtone", kind: "utility", subjectId: utilityId,
      amountMinor: 68, localAmount: 1000, evidence: { rate: 1478.5 },
    }).returning();
    await Promise.all([createPaypalUtilityCheckout(utilityPayment), createPaypalUtilityCheckout(utilityPayment)]);
    assert.equal(creates, 1, "concurrent retries create only one provider order");
    providerOrder!.purchase_units[0].amount.value = "0.69";
    await assert.rejects(refreshPaypalCommerce(utilityPaymentId), /does not match/);
    assert.equal(captures, 0, "mismatched price must not be captured");
    providerOrder!.purchase_units[0].amount.value = "0.68";
    providerOrder!.status = "APPROVED";
    const paid = await refreshPaypalCommerce(utilityPaymentId);
    assert.equal(paid.status, "paid");
    assert.equal(paid.evidence.netMinor, 30);
    await refreshPaypalCommerce(utilityPaymentId);
    assert.equal(captures, 1);
    const [utility] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, utilityId));
    assert.equal(utility.status, "fulfilling", "confirmed payment only queues delivery; no fake eFashe success");
    assert.equal(utility.collectedAmount, 1000);
    assert.equal(utility.deliveryStatus, "pending");
    captureStatus = "REFUNDED";
    await refreshPaypalCommerce(utilityPaymentId);
    const [refunded] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, utilityId));
    assert.equal(refunded.paymentStatus, "review");
    assert.equal(refunded.collectionConfirmed, false);
    await db.insert(paypalCommerceTable).values({ id: subscriptionId, userId, market: "monetix", kind: "subscription",
      subjectId: creatorId, providerId: "I-COMMERCETEST", status: "pending", amountMinor: 5000,
      evidence: { planId: "P-COMMERCETEST", creatorShareBps: 4000 } });
    const approvedOnly = await refreshPaypalCommerce(subscriptionId);
    assert.equal(approvedOnly.accessExpiresAt, null, "ACTIVE without an actual successful payment grants no access");
    showSubscriptionSale = true;
    const active = await refreshPaypalCommerce(subscriptionId);
    assert.equal(active.status, "active");
    assert.ok(active.accessExpiresAt && active.accessExpiresAt > now);
    await refreshPaypalCommerce(subscriptionId);
    const sales = await db.select().from(qtoneEligibleSalesTable).where(eq(qtoneEligibleSalesTable.providerTransactionId, saleId));
    assert.equal(sales.length, 1, "renewal polling never duplicates a contribution");
    assert.equal(sales[0].commissionAmountMinor, 4800);
    assert.equal(sales[0].creatorAllocationBps, 4000);
    assert.equal(sales[0].currencyCode, "USD");
    const cancelled = await cancelPaypalSubscription(active);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.accessExpiresAt?.getTime(), active.accessExpiresAt?.getTime(), "cancelling renewal retains paid access");
    saleStatus = "refunded";
    const revoked = await refreshPaypalCommerce(subscriptionId);
    assert.equal(revoked.accessExpiresAt, null);
    const [reversed] = await db.select().from(qtoneEligibleSalesTable).where(eq(qtoneEligibleSalesTable.providerTransactionId, saleId));
    assert.equal(reversed.saleStatus, "refunded");
  } finally {
    globalThis.fetch = originalFetch;
    await db.delete(qtoneAdminAuditTable).where(inArray(qtoneAdminAuditTable.entityId, [utilityId, subscriptionId]));
    await db.delete(qtoneEligibleSalesTable).where(eq(qtoneEligibleSalesTable.providerTransactionId, saleId));
    await db.delete(qtoneRewardRulesTable).where(eq(qtoneRewardRulesTable.countryCode, country));
    await db.delete(paypalCommerceTable).where(eq(paypalCommerceTable.userId, userId));
    await db.delete(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, utilityId));
    await db.delete(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, creatorId));
    await pool.end();
  }
});
