import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, paypalCommerceTable, qtoneUtilityOrdersTable, qtoneCreatorsTable,
  qtoneEligibleSalesTable, qtoneAdminAuditTable, qtoneRewardRulesTable, creatorApiAccountsTable } from "@workspace/db";
import { paypalRequest } from "./monetix-paypal";
import { paypalMinor, paypalUtilityPrice, safePaypalApproval, subscriptionPaidUntil } from "./paypal-commerce-policy";
import { activeCompanyPolicy, utilityCompanyCharge } from "./company-policy-service";
import { utilityAmountAllowed } from "./qtone-utility-rules";
import { logger } from "./logger";
import type { PlatformMarket } from "./platform-market";
import { getUncachableStripeClient } from "../stripeClient";

type Payment = typeof paypalCommerceTable.$inferSelect;
type Links = { rel: string; href: string }[];
type Order = { id: string; status: string; purchase_units?: {
  reference_id?: string; custom_id?: string; amount?: { currency_code: string; value: string };
  payments?: { captures?: { id: string }[] };
}[]; links?: Links };
type Capture = { id: string; status: string; amount: { currency_code: string; value: string };
  seller_receivable_breakdown?: { net_amount?: { currency_code: string; value: string }; paypal_fee?: { currency_code: string; value: string } } };
type Subscription = { id: string; plan_id: string; custom_id?: string; status: string; quantity?: string; links?: Links };
type Sale = { id: string; state: string; billing_agreement_id?: string; create_time: string;
  amount: { currency: string; total: string }; transaction_fee?: { currency: string; value: string } };
const webhookIds = new Map<PlatformMarket, string>();
const origins = { qtone: "https://qtone.info", monetix: "https://monetix.it" };
const events = ["PAYMENT.CAPTURE.COMPLETED", "PAYMENT.CAPTURE.REFUNDED", "PAYMENT.CAPTURE.REVERSED",
  "PAYMENT.CAPTURE.DENIED", "BILLING.SUBSCRIPTION.ACTIVATED", "BILLING.SUBSCRIPTION.CANCELLED",
  "BILLING.SUBSCRIPTION.SUSPENDED", "BILLING.SUBSCRIPTION.EXPIRED", "BILLING.SUBSCRIPTION.PAYMENT.FAILED",
  "PAYMENT.SALE.COMPLETED", "PAYMENT.SALE.REFUNDED", "PAYMENT.SALE.REVERSED"];
export const commercePaypalReady = (market: PlatformMarket) =>
  !!process.env.PAYPAL_CLIENT_ID && !!process.env.PAYPAL_CLIENT_SECRET &&
  (process.env.NODE_ENV !== "production" || webhookIds.has(market));

export const commerceResponse = (row: Payment) => ({
  id: row.id, status: row.status, approvalUrl: row.approvalUrl,
  expiresAt: row.accessExpiresAt?.toISOString() ?? null,
});

export async function initPaypalCommerce() {
  if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET || process.env.NODE_ENV !== "production") return;
  for (const market of ["qtone", "monetix"] as const) {
    try {
      const id = await db.transaction(async tx => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`paypal-commerce-webhook:${market}`}))`);
        const url = `${origins[market]}/api/qtone/paypal/webhook`;
        const list = await paypalRequest<{ webhooks: { id: string; url: string; event_types: { name: string }[] }[] }>("/v1/notifications/webhooks");
        const old = list.webhooks.find(item => item.url === url);
        if (old) {
          if (!events.every(name => old.event_types.some(item => item.name === name || item.name === "*"))) {
            await paypalRequest(`/v1/notifications/webhooks/${old.id}`, "PATCH", [{
              op: "replace", path: "/event_types", value: events.map(name => ({ name })),
            }]);
          }
          return old.id;
        }
        return (await paypalRequest<{ id: string }>("/v1/notifications/webhooks", "POST", {
          url, event_types: events.map(name => ({ name })),
        })).id;
      });
      webhookIds.set(market, id);
    } catch {
      logger.error({ market }, "PayPal utility/subscription webhook setup failed. Checkout remains disabled in this market.");
    }
  }
}

export async function verifyCommerceWebhook(market: PlatformMarket, headers: Record<string, string | undefined>, event: unknown) {
  const id = webhookIds.get(market);
  if (!id || !["paypal-auth-algo", "paypal-cert-url", "paypal-transmission-id", "paypal-transmission-sig", "paypal-transmission-time"]
    .every(key => headers[key])) return false;
  const result = await paypalRequest<{ verification_status: string }>("/v1/notifications/verify-webhook-signature", "POST", {
    auth_algo: headers["paypal-auth-algo"], cert_url: headers["paypal-cert-url"],
    transmission_id: headers["paypal-transmission-id"], transmission_sig: headers["paypal-transmission-sig"],
    transmission_time: headers["paypal-transmission-time"], webhook_id: id, webhook_event: event,
  });
  return result.verification_status === "SUCCESS";
}

async function save(id: string, patch: Partial<typeof paypalCommerceTable.$inferInsert>) {
  return (await db.update(paypalCommerceTable).set({ ...patch, updatedAt: new Date() })
    .where(eq(paypalCommerceTable.id, id)).returning())[0];
}

export async function quotePaypalUtility(userId: string, quoteId: string, amount: number) {
  if (!commercePaypalReady("qtone")) throw new Error("PayPal is temporarily unavailable.");
  const [utility] = await db.select().from(qtoneUtilityOrdersTable).where(and(
    eq(qtoneUtilityOrdersTable.id, quoteId), eq(qtoneUtilityOrdersTable.userId, userId)));
  if (!utility || utility.market !== "qtone" || utility.status !== "quoted" || utility.quoteExpiresAt <= new Date() || !utilityAmountAllowed(utility, amount)) {
    throw new Error("Validate your service and amount again.");
  }
  const charge = await utilityCompanyCharge(utility, amount);
  const response = await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(12_000) });
  const rates = await response.json() as { result: string; base_code: string; time_last_update_unix: number; rates: Record<string, number> };
  const age = Date.now() - rates.time_last_update_unix * 1000;
  if (!response.ok || rates.result !== "success" || rates.base_code !== "USD" ||
    !Number.isFinite(age) || age < -300_000 || age > 48 * 3600_000) throw new Error("Currency rates are temporarily unavailable.");
  const rate = rates.rates.RWF;
  const expiresAt = new Date(Math.min(Date.now() + 15 * 60_000, utility.quoteExpiresAt.getTime()));
  const [row] = await db.insert(paypalCommerceTable).values({
    userId, market: "qtone", kind: "utility", subjectId: utility.id,
    amountMinor: paypalUtilityPrice(charge.quote.totalAmount, rate), localAmount: charge.quote.totalAmount, expiresAt,
    evidence: { rate, rateDate: new Date(rates.time_last_update_unix * 1000).toISOString(),
      rateSource: "https://open.er-api.com", serviceAmount: amount, policyVersion: charge.quote.policyVersion },
  }).returning();
  return { id: row.id, amountMinor: row.amountMinor, currency: "USD" as const,
    localAmount: row.localAmount!, rate, rateDate: String(row.evidence.rateDate), expiresAt: expiresAt.toISOString() };
}

export async function requirePaypalUtilityQuote(id: string | undefined, userId: string, subjectId: string, localAmount: number, serviceAmount: number, policyVersion: number) {
  const [row] = id ? await db.select().from(paypalCommerceTable).where(eq(paypalCommerceTable.id, id)) : [];
  if (!row || row.userId !== userId || row.kind !== "utility" || row.market !== "qtone" ||
    row.subjectId !== subjectId || row.status !== "quoted" || !row.expiresAt || row.expiresAt <= new Date() ||
    row.localAmount !== localAmount || row.evidence.serviceAmount !== serviceAmount || row.evidence.policyVersion !== policyVersion) {
    throw new Error("Review a new PayPal currency quote before paying.");
  }
  return row;
}

export async function createPaypalUtilityCheckout(row: Payment) {
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`paypal-commerce:${row.id}`}))`);
    const [current] = await tx.select().from(paypalCommerceTable).where(eq(paypalCommerceTable.id, row.id));
    if (current.providerId) return current;
    // This timestamp is immutable once a provider submission is attempted.
    const started = Number(current.evidence.submissionStartedAt ?? Date.now());
    if (Date.now() - started > 5 * 3600_000) throw new Error("This PayPal payment needs reconciliation. Do not pay again.");
    // Persist before the external call, outside the surrounding transaction, so timeout recovery keeps the same key.
    await save(row.id, { status: "pending", evidence: { ...current.evidence, submissionStartedAt: started } });
    const origin = origins.qtone;
    const order = await paypalRequest<Order>("/v2/checkout/orders", "POST", {
      intent: "CAPTURE", purchase_units: [{ reference_id: row.id, custom_id: `utility:${row.subjectId}`,
        invoice_id: row.id, description: "QTONE utility purchase",
        amount: { currency_code: "USD", value: (row.amountMinor / 100).toFixed(2) } }],
      payment_source: { paypal: { experience_context: { brand_name: "QTONE", user_action: "PAY_NOW",
        landing_page: "GUEST_CHECKOUT", shipping_preference: "NO_SHIPPING", contact_preference: "NO_CONTACT_INFO",
        return_url: `${origin}/utilities?orderId=${row.subjectId}`, cancel_url: `${origin}/utilities?orderId=${row.subjectId}&paypalCancelled=1` } } },
    }, `utility-${row.id}`);
    if (!/^[A-Z0-9]{8,32}$/.test(order.id)) throw new Error("Invalid PayPal payment response.");
    return save(row.id, { providerId: order.id, status: "pending", approvalUrl: safePaypalApproval(order.links) });
  });
}

async function refreshUtility(row: Payment, captureApproved: boolean) {
  if (!row.providerId) {
    // The local utility has been claimed before provider submission; recover the same durable request.
    const [utility] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, row.subjectId));
    if (!utility || utility.collectionProvider !== "paypal" || utility.status !== "payment_pending") return row;
    row = await createPaypalUtilityCheckout(row);
  }
  let order = await paypalRequest<Order>(`/v2/checkout/orders/${row.providerId}`);
  const unit = order.purchase_units?.[0];
  if (order.id !== row.providerId || order.purchase_units?.length !== 1 || unit?.reference_id !== row.id ||
    unit.custom_id !== `utility:${row.subjectId}` || unit.amount?.currency_code !== "USD" ||
    paypalMinor(unit.amount.value) !== row.amountMinor) throw new Error("PayPal payment does not match this service.");
  if (order.status === "APPROVED" && captureApproved && row.status !== "paid") {
    try { await paypalRequest(`/v2/checkout/orders/${row.providerId}/capture`, "POST", {}, `capture-${row.id}`); }
    catch { /* Recover an ambiguous capture by reading the same order below. */ }
    order = await paypalRequest<Order>(`/v2/checkout/orders/${row.providerId}`);
  }
  const captures = order.purchase_units?.[0]?.payments?.captures;
  if (captures?.length !== 1) return row;
  const capture = await paypalRequest<Capture>(`/v2/payments/captures/${captures[0].id}`);
  if (capture.id !== captures[0].id || capture.amount.currency_code !== "USD" || paypalMinor(capture.amount.value) !== row.amountMinor) {
    throw new Error("PayPal settlement amount does not match.");
  }
  const refund = ["REFUNDED", "PARTIALLY_REFUNDED", "REVERSED", "DECLINED", "FAILED"].includes(capture.status);
  if (capture.status !== "COMPLETED" && !refund) return row;
  return db.transaction(async tx => {
    const [locked] = await tx.select().from(paypalCommerceTable).where(eq(paypalCommerceTable.id, row.id)).for("update");
    const [utility] = await tx.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, row.subjectId)).for("update");
    if (!utility || utility.collectionProvider !== "paypal") throw new Error("Utility payment method mismatch.");
    const net = capture.seller_receivable_breakdown?.net_amount;
    const fee = capture.seller_receivable_breakdown?.paypal_fee;
    const netMinor = net?.currency_code === "USD" ? paypalMinor(net.value) : null;
    const feeMinor = fee?.currency_code === "USD" ? paypalMinor(fee.value) : null;
    const [updated] = await tx.update(paypalCommerceTable).set({
      status: refund ? "refunded" : "paid", approvalUrl: null, updatedAt: new Date(),
      evidence: { ...locked.evidence, captureId: capture.id, captureStatus: capture.status,
        netMinor: netMinor !== null && feeMinor !== null && netMinor + feeMinor === row.amountMinor ? netMinor : null,
        currency: "USD", verifiedAt: new Date().toISOString() },
    }).where(eq(paypalCommerceTable.id, row.id)).returning();
    if (refund) {
      await tx.update(qtoneUtilityOrdersTable).set({
        paymentStatus: "review", collectionConfirmed: false, collectedAmount: null,
        collectionProviderStatus: "paypal_refund_review", accessExpiresAt: new Date(),
        ...(utility.status === "payment_pending" ? { status: "payment_failed" as const } : {}),
        updatedAt: new Date(),
      }).where(eq(qtoneUtilityOrdersTable.id, utility.id));
      await tx.update(qtoneEligibleSalesTable).set({ saleStatus: "refunded", updatedBy: "system:paypal-refund" })
        .where(eq(qtoneEligibleSalesTable.sourceReference, `paypal:${row.id}`));
    } else if (utility.status === "payment_pending") {
      await tx.update(qtoneUtilityOrdersTable).set({
        paymentStatus: "succeeded", collectionConfirmed: true,
        // Local value at the accepted FX quote, NOT a claim that PayPal settled RWF.
        collectedAmount: row.localAmount, providerPaymentTransactionId: `paypal:${row.id}`,
        collectionProviderStatus: "paypal_usd_capture_confirmed", status: "fulfilling", updatedAt: new Date(),
      }).where(eq(qtoneUtilityOrdersTable.id, utility.id));
    }
    if (locked.status !== updated.status) await tx.insert(qtoneAdminAuditTable).values({
      actorId: "system:paypal", action: `paypal.utility.${updated.status}`, entityType: "utility_order",
      entityId: utility.id, beforeState: { status: locked.status }, afterState: { ...updated, userId: undefined },
      note: "PayPal USD settlement; RWF utility price and accepted FX rate retained separately. Provider fees absorbed by merchant.",
    });
    return updated;
  });
}

async function subscriptionPlan(market: PlatformMarket) {
  // Durable plan ID stored on the first subscription row; no hidden dashboard dependency.
  const [existing] = await db.select().from(paypalCommerceTable).where(and(
    eq(paypalCommerceTable.kind, "subscription"), eq(paypalCommerceTable.market, market),
  )).orderBy(desc(paypalCommerceTable.createdAt)).limit(1);
  const planId = existing?.evidence.planId;
  if (typeof planId === "string") {
    const plan = await paypalRequest<{ id: string; status: string; billing_cycles: { tenure_type: string;
      frequency: { interval_unit: string; interval_count: number }; pricing_scheme: { fixed_price: { currency_code: string; value: string } } }[] }>(`/v1/billing/plans/${planId}`);
    const cycle = plan.billing_cycles[0];
    if (plan.status !== "ACTIVE" || plan.billing_cycles.length !== 1 || cycle.tenure_type !== "REGULAR" ||
      cycle.frequency.interval_unit !== "MONTH" || cycle.frequency.interval_count !== 1 ||
      cycle.pricing_scheme.fixed_price.currency_code !== "USD" || paypalMinor(cycle.pricing_scheme.fixed_price.value) !== 5000) {
      throw new Error("PayPal subscription plan requires review.");
    }
    return plan.id;
  }
  const product = await paypalRequest<{ id: string }>("/v1/catalogs/products", "POST", {
    name: `${market === "qtone" ? "QTONE" : "MONETIX"} Creator Content API`, type: "SERVICE", category: "SOFTWARE",
    description: "Monthly access to your creator content API. Payment API has no separate subscription fee.",
  }, `content-api-product-${market}`);
  const plan = await paypalRequest<{ id: string }>("/v1/billing/plans", "POST", {
    product_id: product.id, name: "Creator Content API USD50 monthly", status: "ACTIVE",
    billing_cycles: [{ frequency: { interval_unit: "MONTH", interval_count: 1 }, tenure_type: "REGULAR",
      sequence: 1, total_cycles: 0, pricing_scheme: { fixed_price: { value: "50.00", currency_code: "USD" } } }],
    payment_preferences: { auto_bill_outstanding: false, payment_failure_threshold: 1 },
  }, `content-api-plan-${market}`);
  return plan.id;
}

export async function creatorPaypalRecord(creatorId: string, market?: PlatformMarket) {
  return (await db.select().from(paypalCommerceTable).where(and(
    eq(paypalCommerceTable.kind, "subscription"), eq(paypalCommerceTable.subjectId, creatorId),
    ...(market ? [eq(paypalCommerceTable.market, market)] : []),
  )).orderBy(desc(paypalCommerceTable.createdAt)).limit(1))[0] ?? null;
}

export async function startPaypalSubscription(userId: string, creatorId: string, market: PlatformMarket) {
  if (!commercePaypalReady(market)) throw new Error("PayPal is temporarily unavailable.");
  return db.transaction(async tx => {
    // Same lock as Stripe: no cross-method duplicate subscriptions.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`creator-api-billing:${creatorId}`}))`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`paypal-plan:${market}`}))`);
    const [stripe] = await tx.select().from(creatorApiAccountsTable).where(eq(creatorApiAccountsTable.creatorId, creatorId));
    if (stripe?.billingAttemptId || stripe?.checkoutSessionId || stripe?.stripeSubscriptionId) {
      const client = await getUncachableStripeClient();
      if (stripe.stripeSubscriptionId) {
        const old = await client.subscriptions.retrieve(stripe.stripeSubscriptionId);
        if (!["canceled", "incomplete_expired"].includes(old.status)) throw new Error("Manage your existing Stripe subscription before selecting PayPal.");
      } else if (stripe.checkoutSessionId) {
        const old = await client.checkout.sessions.retrieve(stripe.checkoutSessionId);
        if (old.status !== "expired") throw new Error("Complete or expire your existing Stripe checkout before selecting PayPal.");
      } else {
        throw new Error("Reconcile your existing Stripe checkout before selecting PayPal.");
      }
      await tx.update(creatorApiAccountsTable).set({ billingAttemptId: null, checkoutSessionId: null, stripeSubscriptionId: null })
        .where(eq(creatorApiAccountsTable.creatorId, creatorId));
    }
    let row = await creatorPaypalRecord(creatorId, market);
    if (row && (["pending", "active"].includes(row.status) || (row.accessExpiresAt && row.accessExpiresAt > new Date()))) {
      return row.providerId ? refreshPaypalCommerce(row.id, false) : row;
    }
    const planId = await subscriptionPlan(market);
    const policy = await activeCompanyPolicy();
    [row] = await tx.insert(paypalCommerceTable).values({
      userId, market, kind: "subscription", subjectId: creatorId, status: "pending", amountMinor: 5000,
      evidence: { planId, creatorShareBps: market === "qtone" ? policy?.config.subscriptionCreatorShareBps ?? 4000 : 4000 },
    }).returning();
    // Commit a durable intent before any create-subscription call (performed by caller).
    return row;
  }).then(row => row.providerId ? row : createSubscription(row));
}

async function createSubscription(row: Payment) {
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`paypal-commerce:${row.id}`}))`);
    const [current] = await tx.select().from(paypalCommerceTable).where(eq(paypalCommerceTable.id, row.id));
    if (current.providerId) return current;
    if (Date.now() - current.createdAt.getTime() > 5 * 3600_000) throw new Error("This subscription requires reconciliation. Do not start another payment.");
    const origin = origins[row.market as PlatformMarket];
    const subscription = await paypalRequest<Subscription>("/v1/billing/subscriptions", "POST", {
      plan_id: current.evidence.planId, custom_id: row.id, quantity: "1",
      application_context: { brand_name: row.market === "qtone" ? "QTONE" : "MONETIX", user_action: "SUBSCRIBE_NOW",
        shipping_preference: "NO_SHIPPING",
        return_url: `${origin}/payment-api?paypalSubscription=${row.id}`,
        cancel_url: `${origin}/payment-api?paypalSubscription=${row.id}&cancelled=1` },
    }, `subscription-${row.id}`);
    if (!/^I-[A-Z0-9]+$/.test(subscription.id)) throw new Error("Invalid PayPal subscription.");
    return save(row.id, { providerId: subscription.id, approvalUrl: safePaypalApproval(subscription.links) });
  });
}

async function refreshSubscription(row: Payment) {
  if (!row.providerId) return row;
  const subscription = await paypalRequest<Subscription>(`/v1/billing/subscriptions/${row.providerId}`);
  if (subscription.id !== row.providerId || subscription.custom_id !== row.id ||
    subscription.plan_id !== row.evidence.planId || (subscription.quantity && subscription.quantity !== "1")) {
    throw new Error("PayPal subscription identity mismatch.");
  }
  const [creator] = await db.select().from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.id, row.subjectId));
  if (!creator) throw new Error("Creator no longer available.");
  // Subscription approval/ACTIVE alone is never evidence of a successful payment.
  const end = new Date();
  const start = new Date(Math.max(row.createdAt.getTime() - 60_000, end.getTime() - 31 * 86400_000));
  const transactions = await paypalRequest<{ transactions: { id: string; status: string }[]; links?: Links }>(
    `/v1/billing/subscriptions/${row.providerId}/transactions?start_time=${encodeURIComponent(start.toISOString())}&end_time=${encodeURIComponent(end.toISOString())}`);
  if (transactions.links?.some(link => link.rel === "next")) throw new Error("Subscription history requires reconciliation.");
  let expiresAt: Date | null = null;
  for (const item of transactions.transactions ?? []) {
    if (!/^[A-Z0-9]+$/.test(item.id)) throw new Error("Invalid PayPal sale ID.");
    const sale = await paypalRequest<Sale>(`/v1/payments/sale/${item.id}`);
    if (sale.id !== item.id || sale.billing_agreement_id !== row.providerId ||
      sale.amount.currency !== "USD" || paypalMinor(sale.amount.total) !== 5000) throw new Error("Subscription payment does not match.");
    const refunded = ["refunded", "partially_refunded", "reversed"].includes(sale.state.toLowerCase());
    if (sale.state.toLowerCase() !== "completed" && !refunded) continue;
    const fee = sale.transaction_fee?.currency === "USD" ? paypalMinor(sale.transaction_fee.value) : null;
    const net = fee !== null && fee >= 0 && fee <= 5000 ? 5000 - fee : null;
    const paidUntil = subscriptionPaidUntil(sale.create_time);
    if (!refunded && (!expiresAt || paidUntil > expiresAt)) expiresAt = paidUntil;
    await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('qtone-rewards'))`);
      await tx.insert(qtoneRewardRulesTable).values({
        countryCode: creator.countryCode, currencyCode: "USD", currencyExponent: 2,
        supplierCode: "paypal", productCode: "creator_api_subscription", productLabel: "PayPal Creator Content API subscription",
        allocationBasis: "eligible_sales", creatorPoolBps: Number(row.evidence.creatorShareBps),
        qtoneRevenueBps: 10000 - Number(row.evidence.creatorShareBps), customerCashbackBps: 0, supplierCommissionBps: 0,
        enabled: true, createdBy: "system:paypal-subscription", updatedBy: "system:paypal-subscription",
      }).onConflictDoNothing();
      const values: typeof qtoneEligibleSalesTable.$inferInsert = {
        countryCode: creator.countryCode, currencyCode: "USD", supplierCode: "paypal",
        productCode: "creator_api_subscription", providerTransactionId: sale.id, saleAmountMinor: 5000,
        commissionAmountMinor: net ?? 0, commissionStatus: refunded ? "refunded" : net === null ? "pending" : "confirmed",
        creatorAllocationBps: Number(row.evidence.creatorShareBps), saleStatus: refunded ? "refunded" : "eligible",
        occurredAt: new Date(sale.create_time), commissionConfirmedAt: net === null ? null : new Date(),
        sourceReference: row.id, adminNote: net === null ? "PayPal fees await reconciliation; no distributable contribution."
          : "PayPal recurring USD payment, provider fee deducted. Creator funds remain USD until approved exchange.",
        createdBy: "system:paypal-subscription", updatedBy: "system:paypal-subscription",
      };
      const [before] = await tx.select().from(qtoneEligibleSalesTable).where(and(
        eq(qtoneEligibleSalesTable.supplierCode, "paypal"), eq(qtoneEligibleSalesTable.providerTransactionId, sale.id),
      ));
      const [after] = await tx.insert(qtoneEligibleSalesTable).values(values).onConflictDoUpdate({
        target: [qtoneEligibleSalesTable.supplierCode, qtoneEligibleSalesTable.providerTransactionId],
        set: { commissionAmountMinor: values.commissionAmountMinor, commissionStatus: values.commissionStatus,
          saleStatus: values.saleStatus, commissionConfirmedAt: values.commissionConfirmedAt, updatedAt: new Date() },
      }).returning();
      if (!before || before.saleStatus !== after.saleStatus || before.commissionStatus !== after.commissionStatus ||
        before.commissionAmountMinor !== after.commissionAmountMinor) {
        await tx.insert(qtoneAdminAuditTable).values({
          actorId: "system:paypal-subscription", action: refunded ? "subscription_fund_refund" : "subscription_fund_recorded",
          entityType: "sale", entityId: row.id, beforeState: before ?? null, afterState: after,
          note: "Provider-verified subscription sale and fee; USD Creator Fund allocation is separate from local settlement.",
        });
      }
    });
  }
  // Cancelled renewal keeps only the verified paid period; suspended accounts do not get free access.
  const status = subscription.status === "CANCELLED" || subscription.status === "EXPIRED" ? "cancelled"
    : subscription.status === "SUSPENDED" ? "suspended"
    : subscription.status === "ACTIVE" ? "active" : "pending";
  return save(row.id, { status, accessExpiresAt: expiresAt,
    ...(status !== "pending" ? { approvalUrl: null } : {}) });
}

export async function refreshPaypalCommerce(id: string, captureApproved = true) {
  const [row] = await db.select().from(paypalCommerceTable).where(eq(paypalCommerceTable.id, id));
  if (!row) throw new Error("PayPal payment not found.");
  return row.kind === "utility" ? refreshUtility(row, captureApproved) : refreshSubscription(row);
}

/** Refunds of older subscription periods must reverse their source ledger too. */
export async function reconcilePaypalSaleRefund(market: PlatformMarket, saleId: string | undefined) {
  if (!saleId || !/^[A-Z0-9]+$/.test(saleId)) return;
  const [recorded] = await db.select().from(qtoneEligibleSalesTable).where(and(
    eq(qtoneEligibleSalesTable.supplierCode, "paypal"), eq(qtoneEligibleSalesTable.providerTransactionId, saleId),
    eq(qtoneEligibleSalesTable.productCode, "creator_api_subscription"),
  ));
  if (!recorded) return;
  const [payment] = await db.select().from(paypalCommerceTable).where(and(
    eq(paypalCommerceTable.id, recorded.sourceReference!), eq(paypalCommerceTable.market, market),
  ));
  if (!payment?.providerId) return;
  const sale = await paypalRequest<Sale>(`/v1/payments/sale/${saleId}`);
  if (sale.id !== saleId || sale.billing_agreement_id !== payment.providerId ||
    !["refunded", "partially_refunded", "reversed"].includes(sale.state.toLowerCase())) return;
  await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('qtone-rewards'))`);
    const [updated] = await tx.update(qtoneEligibleSalesTable).set({ saleStatus: "refunded", commissionStatus: "refunded",
      updatedAt: new Date(), updatedBy: "system:paypal-refund" }).where(eq(qtoneEligibleSalesTable.id, recorded.id)).returning();
    if (recorded.saleStatus !== "refunded") await tx.insert(qtoneAdminAuditTable).values({
      actorId: "system:paypal-refund", action: "subscription_fund_refund", entityType: "sale", entityId: payment.id,
      beforeState: recorded, afterState: updated, note: "Verified PayPal refund; held Creator Fund contribution reversed.",
    });
  });
  await refreshSubscription(payment);
}

export async function cancelPaypalSubscription(row: Payment) {
  if (!row.providerId) throw new Error("Refresh your existing subscription first.");
  const current = await refreshSubscription(row);
  if (current.status !== "cancelled") {
    await paypalRequest(`/v1/billing/subscriptions/${row.providerId}/cancel`, "POST", {
      reason: "Creator requested cancellation of automatic renewal.",
    }, `cancel-${row.id}`);
  }
  return refreshSubscription(row);
}

export async function utilityPaypalState(utilityId: string, captureApproved = true) {
  const [utility] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, utilityId));
  const paymentId = utility?.providerPaymentTransactionId?.startsWith("paypal:") ? utility.providerPaymentTransactionId.slice(7) : null;
  const [row] = await db.select().from(paypalCommerceTable).where(and(
    eq(paypalCommerceTable.kind, "utility"), eq(paypalCommerceTable.subjectId, utilityId),
    ...(paymentId ? [eq(paypalCommerceTable.id, paymentId)] : [inArray(paypalCommerceTable.status, ["pending", "paid", "refunded"])]),
  )).orderBy(desc(paypalCommerceTable.createdAt)).limit(1);
  return row ? refreshPaypalCommerce(row.id, captureApproved) : null;
}

// Independent of an open browser: renewals, refunds and abandoned return pages reconcile.
let checking = false;
export async function reconcilePaypalCommerce() {
  if (checking) return;
  checking = true;
  try {
    const rows = await db.select().from(paypalCommerceTable).where(inArray(paypalCommerceTable.status, ["pending", "active", "paid", "suspended"]))
      .orderBy(paypalCommerceTable.updatedAt).limit(20);
    for (const row of rows) {
      try { await refreshPaypalCommerce(row.id); }
      catch { await save(row.id, {}); logger.warn({ paymentId: row.id }, "PayPal payment reconciliation will retry; no duplicate payment created."); }
    }
  } finally { checking = false; }
}
