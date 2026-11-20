import { randomUUID } from "node:crypto";
import type { Request } from "express";
import type Stripe from "stripe";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import {
  db, monetixCardPassesTable, qtoneEligibleSalesTable, qtoneRewardRulesTable,
  type MonetixCardPass,
} from "@workspace/db";
import { getUncachableStripeClient } from "../stripeClient";
import { MONETIX_CARD_ACCESS_MS, MONETIX_CARD_AMOUNT_MINOR, MONETIX_CARD_CURRENCY, validMonetixPaidCheckout, rejectedLegacyDollarPass } from "./monetix-card-policy";
import { confirmPaypalPass, PAYPAL_PREFIX } from "./monetix-paypal";
import { recoverMonetixStripeSession } from "./monetix-card-session";
import { activeMonetixMobilePass, initMonetixMobilePasses } from "./monetix-mobile-passes";
import { monetixMobilePassesTable } from "@workspace/db";

export async function activeMonetixCardPass(userId: string) {
  const mobile = await activeMonetixMobilePass(userId);
  if (mobile) return mobile;
  const [row] = await db.select().from(monetixCardPassesTable).where(and(
    eq(monetixCardPassesTable.userId, userId),
    eq(monetixCardPassesTable.status, "paid"),
    gt(monetixCardPassesTable.accessExpiresAt, new Date()),
  )).orderBy(desc(monetixCardPassesTable.accessExpiresAt)).limit(1);
  if (row?.checkoutSessionId?.startsWith(PAYPAL_PREFIX)) {
    const verified = await confirmPaypalPass(row);
    return verified.status === "paid" && verified.accessExpiresAt && verified.accessExpiresAt > new Date() ? verified : null;
  }
  return row ?? null;
}

export async function confirmMonetixCardPass(session: Stripe.Checkout.Session) {
  return db.transaction(async tx => {
    const [row] = await tx.select().from(monetixCardPassesTable)
      .where(eq(monetixCardPassesTable.checkoutSessionId, session.id)).limit(1).for("update");
    if (!row) return null;
    if (row.status === "refunded") return row;
    if (row.status === "paid") return row; // Webhook and return-page retries cannot extend a pass.
    if (!session.livemode || !validMonetixPaidCheckout(session, row)) {
      if (session.status === "expired") {
        const [expired] = await tx.update(monetixCardPassesTable).set({ status: "expired" })
          .where(eq(monetixCardPassesTable.id, row.id)).returning();
        return expired;
      }
      return row;
    }
    const paidAt = new Date();
    const [paid] = await tx.update(monetixCardPassesTable).set({
      status: "paid", paidAt,
      accessExpiresAt: new Date(paidAt.getTime() + MONETIX_CARD_ACCESS_MS),
      paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id,
    }).where(eq(monetixCardPassesTable.id, row.id)).returning();
    // Rwanda Monetix memberships belong only to Monetix's monthly ledger,
    // never QTONE's Rwanda utility reward rules.
    if (row.countryCode === "RW") return paid;
    // Market/currency-specific gross sales; never add an international card sale
    // to Rwanda's utility pool. Existing admin-edited rules are not overwritten.
    await tx.insert(qtoneRewardRulesTable).values({
      countryCode: row.countryCode, currencyCode: row.currency.toUpperCase(), currencyExponent: 2,
      supplierCode: "stripe", productCode: "monetix_card_30d", productLabel: "Monetix 30-day card access",
      allocationBasis: "eligible_sales", creatorPoolBps: 5000, qtoneRevenueBps: 5000,
      customerCashbackBps: 0, supplierCommissionBps: 0, enabled: true,
      createdBy: "system:monetix-stripe", updatedBy: "system:monetix-stripe",
    }).onConflictDoNothing();
    await tx.insert(qtoneEligibleSalesTable).values({
      countryCode: row.countryCode, currencyCode: row.currency.toUpperCase(), supplierCode: "stripe",
      productCode: "monetix_card_30d", providerTransactionId: session.id,
      saleAmountMinor: row.amountMinor, saleStatus: "eligible",
      occurredAt: paidAt, sourceReference: row.id,
      createdBy: "system:monetix-stripe", updatedBy: "system:monetix-stripe",
    }).onConflictDoNothing();
    return paid;
  });
}

export async function createMonetixCardPass(_req: Request, userId: string, countryCode: string) {
  await initMonetixMobilePasses();
  const stripe = await getUncachableStripeClient();
  // Commit the attempt before contacting Stripe, so an ambiguous network failure
  // cannot roll back its idempotency key and accidentally create another charge.
  const attempt = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`monetix-card:${userId}`}))`);
    const [mobile] = await tx.select().from(monetixMobilePassesTable).where(and(
      eq(monetixMobilePassesTable.userId, userId),
      sql`(${monetixMobilePassesTable.status} = 'pending' OR (${monetixMobilePassesTable.status} = 'paid' AND ${monetixMobilePassesTable.accessExpiresAt} > now()))`,
    )).limit(1);
    if (mobile) throw new Error("Check your mobile-money access or payment before choosing card.");
    const [active] = await tx.select().from(monetixCardPassesTable).where(and(
      eq(monetixCardPassesTable.userId, userId), eq(monetixCardPassesTable.status, "paid"),
      gt(monetixCardPassesTable.accessExpiresAt, new Date()),
    )).orderBy(desc(monetixCardPassesTable.accessExpiresAt)).limit(1);
    if (active) return { order: active, checkoutUrl: null };
    let order: MonetixCardPass | undefined = (await tx.select().from(monetixCardPassesTable).where(and(
      eq(monetixCardPassesTable.userId, userId), eq(monetixCardPassesTable.status, "pending"),
    )).orderBy(desc(monetixCardPassesTable.createdAt)).limit(1))[0];
    if (order?.checkoutSessionId) {
      if (order.checkoutSessionId.startsWith(PAYPAL_PREFIX)) {
        throw new Error("Finish your existing PayPal checkout before choosing card.");
      }
      const previous = await stripe.checkout.sessions.retrieve(order.checkoutSessionId);
      if (previous.status !== "expired") {
        return { order, checkoutUrl: previous.status === "open" ? previous.url : null };
      }
      await tx.update(monetixCardPassesTable).set({ status: "expired" }).where(eq(monetixCardPassesTable.id, order.id));
      order = undefined;
    }
    if (order && !order.checkoutSessionId && order.currency.toLowerCase() === "usd" && order.amountMinor === 50) {
      try {
        const recovered = await recoverMonetixStripeSession(order);
        const [saved] = await tx.update(monetixCardPassesTable).set({ checkoutSessionId: recovered.id })
          .where(eq(monetixCardPassesTable.id, order.id)).returning();
        return { order: saved, checkoutUrl: recovered.status === "open" ? recovered.url : null };
      } catch (error) {
        // A rejected below-minimum request created no payable session. Keep its
        // history, and create the newly approved EUR offer. Never retire an
        // ambiguous request, an existing checkout, or an already-paid pass.
        if (!rejectedLegacyDollarPass(order, error)) throw error;
        await tx.update(monetixCardPassesTable).set({ status: "expired" })
          .where(eq(monetixCardPassesTable.id, order.id));
        order = undefined;
      }
    }
    if (!order) {
      [order] = await tx.insert(monetixCardPassesTable).values({
        id: randomUUID(), userId, countryCode, amountMinor: MONETIX_CARD_AMOUNT_MINOR, currency: MONETIX_CARD_CURRENCY,
      }).returning();
    }
    return { order, checkoutUrl: null };
  });
  if (attempt.order.status === "paid" || attempt.order.checkoutSessionId) return attempt;
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`monetix-card:${userId}`}))`);
    const [order] = await tx.select().from(monetixCardPassesTable)
      .where(eq(monetixCardPassesTable.id, attempt.order.id)).limit(1);
    if (order.status !== "pending") return { order, checkoutUrl: null };
    const session = await recoverMonetixStripeSession(order);
    const [saved] = await tx.update(monetixCardPassesTable).set({ checkoutSessionId: session.id })
      .where(eq(monetixCardPassesTable.id, order.id)).returning();
    return { order: saved, checkoutUrl: session.status === "open" ? session.url : null };
  });
}

export function cardPassResponse(order: MonetixCardPass, checkoutUrl: string | null = null) {
  return {
    status: order.status, checkoutUrl,
    accessExpiresAt: order.accessExpiresAt?.toISOString() ?? null,
    amountMinor: order.amountMinor, currency: order.currency.toLowerCase() as "eur" | "usd",
  };
}
