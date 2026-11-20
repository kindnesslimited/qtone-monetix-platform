import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db, monetixCardPassesTable, qtoneEligibleSalesTable, qtoneRewardRulesTable, type MonetixCardPass } from "@workspace/db";
import { MONETIX_CARD_ACCESS_MS } from "./monetix-card-policy";
import { completedPaypalCapture, paypalApprovalUrl, validPaypalOrder, paypalNetMinor, type PaypalCapture, type PaypalOrder } from "./monetix-paypal-policy";
import { logger } from "./logger";
import { recoverMonetixStripeSession } from "./monetix-card-session";
import { getUncachableStripeClient } from "../stripeClient";

// Shared access ledger; provider-prefixed external IDs cannot collide with Stripe IDs.
export const PAYPAL_PREFIX = "paypal:";
const api = "https://api-m.paypal.com";
let token: { value: string; until: number } | null = null;
let webhookId: string | null = null;

function configured() {
  if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET || !process.env.MONETIX_PUBLIC_ORIGIN) return false;
  try {
    const origin = new URL(process.env.MONETIX_PUBLIC_ORIGIN);
    return origin.protocol === "https:" && origin.hostname === "monetix.it";
  } catch { return false; }
}
export function monetixPaypalReady() {
  return configured() && (process.env.NODE_ENV !== "production" || !!webhookId);
}

const webhookUrl = () => `${new URL(process.env.MONETIX_PUBLIC_ORIGIN!).origin}/api/monetix/paypal/webhook`;

export async function initMonetixPaypal() {
  if (!configured() || process.env.NODE_ENV !== "production") return;
  try {
    webhookId = await db.transaction(async tx => {
      // Autoscale replicas must not create duplicate callbacks during a publish.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('monetix-paypal-webhook'))`);
      const listed = await request<{ webhooks: { id: string; url: string; event_types: { name: string }[] }[] }>("/v1/notifications/webhooks");
      const existing = listed.webhooks.find(item => item.url === webhookUrl());
      const eventTypes = ["PAYMENT.CAPTURE.COMPLETED", "PAYMENT.CAPTURE.REFUNDED", "PAYMENT.CAPTURE.REVERSED", "PAYMENT.CAPTURE.DENIED"];
      if (existing) {
        if (!eventTypes.every(name => existing.event_types.some(event => event.name === name || event.name === "*"))) {
          throw new Error("Existing PayPal webhook needs the required capture events.");
        }
        return existing.id;
      }
      const created = await request<{ id: string }>("/v1/notifications/webhooks", "POST", {
        url: webhookUrl(), event_types: eventTypes.map(name => ({ name })),
      });
      return created.id;
    });
    logger.info("Monetix PayPal checkout and signed payment notifications initialized.");
  } catch {
    webhookId = null;
    logger.error("Monetix PayPal checkout unavailable: check credentials and webhook permissions.");
  }
}

export async function verifyPaypalWebhook(headers: Record<string, string | undefined>, event: unknown) {
  if (!webhookId) throw new Error("PayPal webhook is not configured.");
  if (!headers["paypal-transmission-id"] || !headers["paypal-transmission-sig"]
    || !headers["paypal-cert-url"] || !headers["paypal-transmission-time"] || !headers["paypal-auth-algo"]) return false;
  const verified = await request<{ verification_status: string }>("/v1/notifications/verify-webhook-signature", "POST", {
    auth_algo: headers["paypal-auth-algo"], cert_url: headers["paypal-cert-url"],
    transmission_id: headers["paypal-transmission-id"], transmission_sig: headers["paypal-transmission-sig"],
    transmission_time: headers["paypal-transmission-time"], webhook_id: webhookId, webhook_event: event,
  });
  return verified.verification_status === "SUCCESS";
}

async function accessToken() {
  if (token && token.until > Date.now()) return token.value;
  const response = await fetch(`${api}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials", signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("PayPal authentication unavailable.");
  const body = await response.json() as { access_token: string; expires_in: number };
  if (!body.access_token || !Number.isFinite(body.expires_in)) throw new Error("Invalid PayPal authentication response.");
  token = { value: body.access_token, until: Date.now() + Math.max(0, body.expires_in - 60) * 1000 };
  return token.value;
}

export async function paypalRequest<T>(path: string, method = "GET", body?: unknown, requestId?: string): Promise<T> {
  const response = await fetch(`${api}${path}`, {
    method, headers: {
      Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json", Prefer: "return=representation",
      ...(requestId ? { "PayPal-Request-Id": requestId } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    if (response.status === 401) token = null;
    let issue: string | undefined;
    try {
      const body = await response.json() as { name?: unknown; details?: { issue?: unknown }[] };
      const candidate = body.details?.[0]?.issue ?? body.name;
      if (typeof candidate === "string" && /^[A-Z0-9_]{1,80}$/.test(candidate)) issue = candidate;
    } catch { /* Do not expose response bodies or account data. */ }
    logger.warn({ provider: "paypal", statusCode: response.status, issue },
      "PayPal checkout operation rejected; inspect the existing attempt before retrying.");
    // Never expose provider responses: they may contain account/credential details.
    throw new Error("PayPal request could not be confirmed.");
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

const request = paypalRequest;

export async function confirmPaypalPass(row: MonetixCardPass, captureApproved = false): Promise<MonetixCardPass> {
  const id = row.checkoutSessionId?.slice(PAYPAL_PREFIX.length);
  if (!id || !row.checkoutSessionId?.startsWith(PAYPAL_PREFIX)) throw new Error("Not a PayPal order.");
  let order = await request<PaypalOrder>(`/v2/checkout/orders/${encodeURIComponent(id)}`);
  if (!validPaypalOrder(order, row.id, id, row.amountMinor)) throw new Error("PayPal order does not match this purchase.");
  if (captureApproved && row.status === "pending" && order.status === "APPROVED") {
    try {
      await request<PaypalOrder>(`/v2/checkout/orders/${id}/capture`, "POST", {}, `p-${row.id}`);
    } catch {
      // Recover a successful capture after a timeout or concurrent return-page retry.
    }
    order = await request<PaypalOrder>(`/v2/checkout/orders/${id}`);
    if (!validPaypalOrder(order, row.id, id, row.amountMinor)) throw new Error("PayPal order mismatch.");
  }
  const capture = completedPaypalCapture(order, row.amountMinor) ?? (order.status === "COMPLETED"
    && order.purchase_units?.[0]?.payments?.captures?.length === 1
    ? order.purchase_units[0].payments.captures[0] : null);
  if (!capture) return row;
  // The capture resource is authoritative for refunds and reversed payments.
  const settled = await request<PaypalCapture>(`/v2/payments/captures/${encodeURIComponent(capture.id)}`);
  if (["REFUNDED", "PARTIALLY_REFUNDED", "REVERSED", "DECLINED", "FAILED"].includes(settled.status)) {
    return db.transaction(async tx => {
      const [updated] = await tx.update(monetixCardPassesTable).set({ status: "refunded", accessExpiresAt: new Date() })
        .where(eq(monetixCardPassesTable.id, row.id)).returning();
      await tx.update(qtoneEligibleSalesTable).set({ saleStatus: "refunded", updatedBy: "system:monetix-paypal" })
        .where(and(eq(qtoneEligibleSalesTable.supplierCode, "paypal"), eq(qtoneEligibleSalesTable.providerTransactionId, id)));
      return updated;
    });
  }
  if (settled.id !== capture.id || settled.status !== "COMPLETED"
    || settled.amount?.currency_code !== "EUR" || settled.amount.value !== (row.amountMinor / 100).toFixed(2)) return row;
  return db.transaction(async tx => {
    const [current] = await tx.select().from(monetixCardPassesTable)
      .where(eq(monetixCardPassesTable.id, row.id)).for("update");
    if (current.status !== "pending") return current;
    const now = new Date();
    const [paid] = await tx.update(monetixCardPassesTable).set({
      status: "paid", paidAt: now, accessExpiresAt: new Date(now.getTime() + MONETIX_CARD_ACCESS_MS),
      paymentIntentId: `${PAYPAL_PREFIX}${capture.id}`,
    }).where(eq(monetixCardPassesTable.id, row.id)).returning();
    if (row.countryCode === "RW") return paid;
    await tx.insert(qtoneRewardRulesTable).values({
      countryCode: row.countryCode, currencyCode: "EUR", currencyExponent: 2,
      supplierCode: "paypal", productCode: "monetix_paypal_30d", productLabel: "Monetix 30-day PayPal access",
      allocationBasis: "eligible_sales", creatorPoolBps: 5000, qtoneRevenueBps: 5000,
      customerCashbackBps: 0, supplierCommissionBps: 0, enabled: true,
      createdBy: "system:monetix-paypal", updatedBy: "system:monetix-paypal",
    }).onConflictDoNothing();
    const [fundRule] = await tx.select({ bps: qtoneRewardRulesTable.creatorPoolBps }).from(qtoneRewardRulesTable).where(and(
      eq(qtoneRewardRulesTable.countryCode, row.countryCode), eq(qtoneRewardRulesTable.supplierCode, "paypal"),
      eq(qtoneRewardRulesTable.productCode, "monetix_paypal_30d")));
    const netMinor = paypalNetMinor(settled, row.amountMinor);
    await tx.insert(qtoneEligibleSalesTable).values({
      countryCode: row.countryCode, currencyCode: "EUR", supplierCode: "paypal",
      productCode: "monetix_paypal_30d", providerTransactionId: id, saleAmountMinor: row.amountMinor,
      commissionAmountMinor: netMinor ?? 0, commissionStatus: netMinor === null ? "pending" : "confirmed",
      commissionConfirmedAt: netMinor === null ? null : now, creatorAllocationBps: fundRule?.bps ?? 5000,
      adminNote: netMinor === null ? "PayPal net receipt is awaiting fee reconciliation; no exchangeable contribution is confirmed." :
        "Provider-confirmed EUR net receipt after PayPal fees. Company and creator portions remain separate.",
      saleStatus: "eligible", occurredAt: now, sourceReference: row.id,
      createdBy: "system:monetix-paypal", updatedBy: "system:monetix-paypal",
    }).onConflictDoNothing();
    return paid;
  });
}

export async function createPaypalPass(userId: string, countryCode: string) {
  const { initMonetixMobilePasses } = await import("./monetix-mobile-passes");
  await initMonetixMobilePasses();
  const row = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`monetix-card:${userId}`}))`);
    const mobile = await tx.execute(sql`SELECT id FROM monetix_mobile_passes WHERE user_id = ${userId}
      AND (status = 'pending' OR (status = 'paid' AND access_expires_at > now())) LIMIT 1`);
    if (mobile.rows.length) throw new Error("Check your mobile-money access or payment before choosing PayPal.");
    const [active] = await tx.select().from(monetixCardPassesTable).where(and(
      eq(monetixCardPassesTable.userId, userId), eq(monetixCardPassesTable.status, "paid"),
      gt(monetixCardPassesTable.accessExpiresAt, new Date()),
    )).limit(1);
    if (active) {
      const verified = active.checkoutSessionId?.startsWith(PAYPAL_PREFIX) ? await confirmPaypalPass(active) : active;
      if (verified.status !== "paid") throw new Error("Your previous payment was reversed.");
      return verified;
    }
    const [pending] = await tx.select().from(monetixCardPassesTable).where(and(
      eq(monetixCardPassesTable.userId, userId), eq(monetixCardPassesTable.status, "pending"),
    )).orderBy(desc(monetixCardPassesTable.createdAt)).limit(1);
    if (pending) {
      if (!pending.checkoutSessionId?.startsWith(PAYPAL_PREFIX)) {
        // Recover the SAME durable Stripe attempt first. Never discard a
        // missing session ID: the earlier request could have reached Stripe.
        const previous = await recoverMonetixStripeSession(pending);
        if (previous.status === "complete") {
          throw new Error("Your card payment is completing. Check that payment before changing method.");
        }
        if (previous.status === "open") {
          const stripe = await getUncachableStripeClient();
          const expired = await stripe.checkout.sessions.expire(previous.id);
          if (expired.status !== "expired") throw new Error("Your card checkout could not be safely cancelled.");
        } else if (previous.status !== "expired") {
          throw new Error("Your card payment needs reconciliation before changing method.");
        }
        await tx.update(monetixCardPassesTable).set({
          status: "expired", checkoutSessionId: previous.id,
        }).where(eq(monetixCardPassesTable.id, pending.id));
      } else {
        return pending;
      }
    }
    const [created] = await tx.insert(monetixCardPassesTable).values({
      id: randomUUID(), userId, countryCode, amountMinor: 50, checkoutSessionId: `${PAYPAL_PREFIX}creating:${randomUUID()}`,
    }).returning();
    return created;
  });
  if (row.status === "paid") return { order: row, checkoutUrl: null };
  if (row.checkoutSessionId && !row.checkoutSessionId.startsWith(`${PAYPAL_PREFIX}creating:`)) {
    const verified = await confirmPaypalPass(row);
    if (verified.status !== "pending") return { order: verified, checkoutUrl: null };
    const existing = await request<PaypalOrder>(`/v2/checkout/orders/${row.checkoutSessionId.slice(PAYPAL_PREFIX.length)}`);
    return { order: row, checkoutUrl: paypalApprovalUrl(existing) };
  }
  // The durable pass ID remains the idempotency key across ambiguous network failures.
  // Do not recreate orders after PayPal's six-hour idempotency retention window.
  if (Date.now() - row.createdAt.getTime() > 5 * 60 * 60_000) throw new Error("This checkout requires payment reconciliation. Contact support.");
  const origin = new URL(process.env.MONETIX_PUBLIC_ORIGIN!).origin;
  const order = await request<PaypalOrder>("/v2/checkout/orders", "POST", {
    intent: "CAPTURE",
    purchase_units: [{
      reference_id: row.id, custom_id: `monetix:${row.id}`, invoice_id: row.id,
      description: "Monetix · 30-day access", amount: { currency_code: "EUR", value: (row.amountMinor / 100).toFixed(2) },
    }],
    payment_source: { paypal: { experience_context: {
      brand_name: "MONETIX", user_action: "PAY_NOW",
      landing_page: "GUEST_CHECKOUT", shipping_preference: "NO_SHIPPING", contact_preference: "NO_CONTACT_INFO",
      return_url: `${origin}/access?paypal=1`, cancel_url: `${origin}/access?cancelled=1`,
    } } },
  }, `c-${row.id}`);
  if (!/^[A-Z0-9]{8,32}$/.test(order.id)) throw new Error("Invalid PayPal order.");
  const [saved] = await db.update(monetixCardPassesTable).set({ checkoutSessionId: `${PAYPAL_PREFIX}${order.id}` })
    .where(eq(monetixCardPassesTable.id, row.id)).returning();
  return { order: saved, checkoutUrl: paypalApprovalUrl(order) };
}
