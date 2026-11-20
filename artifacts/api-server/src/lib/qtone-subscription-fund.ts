import { and, eq, ne } from "drizzle-orm";
import { db, qtoneAdminAuditTable, qtoneCreatorsTable, qtoneEligibleSalesTable } from "@workspace/db";
import type Stripe from "stripe";
import { isQtoneSubscription, QTONE_SUBSCRIPTION_SUPPLIER, subscriptionFundShare, subscriptionNetUsd } from "./qtone-subscription-fund-policy";

const id = (value: string | { id: string } | null | undefined) => typeof value === "string" ? value : value?.id;

/** Provider-verified USD revenue ledger only. No FX conversion or RWF payout. */
export async function recordQtoneSubscriptionInvoice(stripe: Stripe, invoiceId: string): Promise<void> {
  const [recorded] = await db.select({ id: qtoneEligibleSalesTable.id }).from(qtoneEligibleSalesTable).where(and(
    eq(qtoneEligibleSalesTable.supplierCode, QTONE_SUBSCRIPTION_SUPPLIER),
    eq(qtoneEligibleSalesTable.providerTransactionId, invoiceId),
  )).limit(1);
  if (recorded) return;
  const invoice = await stripe.invoices.retrieve(invoiceId);
  const details = invoice.parent?.subscription_details;
  if (!invoice.livemode || invoice.status !== "paid" || invoice.currency !== "usd" ||
    !isQtoneSubscription(details?.metadata) || !details) return;
  const subscriptionId = id(details.subscription);
  if (!subscriptionId) return;
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const item = subscription.items.data[0];
  if (!subscription.livemode || !isQtoneSubscription(subscription.metadata) ||
    subscription.metadata.creator_id !== details.metadata?.creator_id ||
    subscription.items.data.length !== 1 || item?.quantity !== 1 ||
    item.price.currency !== "usd" || item.price.unit_amount !== 5000 ||
    item.price.recurring?.interval !== "month" || item.price.recurring.interval_count !== 1) return;
  const [creator] = await db.select({ id: qtoneCreatorsTable.id }).from(qtoneCreatorsTable).where(and(
    eq(qtoneCreatorsTable.id, subscription.metadata.creator_id),
    eq(qtoneCreatorsTable.countryCode, "RW"),
  )).limit(1);
  if (!creator) return;
  const payments = await stripe.invoicePayments.list({ invoice: invoice.id, status: "paid", limit: 100 });
  const payment = payments.data[0];
  const paymentIntentId = id(payment?.payment.payment_intent);
  if (payments.has_more || payments.data.length !== 1 || !paymentIntentId ||
    payment.amount_paid !== invoice.amount_paid || invoice.amount_paid <= 0 || invoice.amount_paid !== invoice.total) {
    throw new Error("Subscription net revenue requires payment reconciliation.");
  }
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge.balance_transaction"] });
  const charge = intent.latest_charge;
  if (intent.status !== "succeeded" || intent.currency !== "usd" || intent.amount_received !== invoice.amount_paid ||
    !charge || typeof charge === "string") throw new Error("Subscription charge evidence unavailable.");
  if (charge.refunded || charge.amount_refunded > 0 || charge.disputed) return;
  const balance = charge.balance_transaction;
  if (!charge.livemode || !charge.paid || !charge.captured || charge.currency !== "usd" ||
    charge.amount !== invoice.amount_paid || !balance || typeof balance === "string" ||
    (balance.currency === "usd" && balance.amount !== charge.amount) ||
    (balance.currency !== "usd" && (!balance.exchange_rate ||
      Math.abs(balance.amount - charge.amount * balance.exchange_rate) > 1))) {
    throw new Error("Subscription fee evidence unavailable.");
  }
  const taxMinor = (invoice.total_taxes ?? []).reduce((sum, tax) => sum + tax.amount, 0);
  const netMinor = subscriptionNetUsd(invoice.amount_paid, taxMinor, balance.net, balance.currency, balance.exchange_rate);
  // Stripe's immutable invoice metadata preserves the agreed rate if settings
  // change before a delayed webhook or historical reconciliation arrives.
  const storedShare = details.metadata?.creator_fund_share_bps;
  const shareBps = storedShare === undefined ? 4000 : Number(storedShare);
  const contributionMinor = subscriptionFundShare(netMinor, shareBps);
  await db.transaction(async tx => {
    const [sale] = await tx.insert(qtoneEligibleSalesTable).values({
      countryCode: "RW", currencyCode: "USD", supplierCode: QTONE_SUBSCRIPTION_SUPPLIER,
      productCode: "creator_content_api_monthly", providerTransactionId: invoice.id,
      saleAmountMinor: invoice.amount_paid, commissionAmountMinor: netMinor,
      creatorAllocationBps: shareBps, saleStatus: "eligible", commissionStatus: "confirmed",
      occurredAt: new Date((invoice.status_transitions.paid_at ?? invoice.created) * 1000),
      commissionConfirmedAt: new Date(), sourceReference: paymentIntentId,
      adminNote: `QTONE subscription: USD ${(contributionMinor / 100).toFixed(2)} Creator Fund contribution, ${shareBps / 100}% of net after Stripe fees and tax. Stripe settlement ${balance.currency.toUpperCase()}, FX ${balance.exchange_rate ?? 1}. Held in USD accounting units pending conversion; excluded from RWF rewards and cash-outs.`,
      createdBy: "stripe:invoice.paid", updatedBy: "stripe:invoice.paid",
    }).onConflictDoNothing({
      target: [qtoneEligibleSalesTable.supplierCode, qtoneEligibleSalesTable.providerTransactionId],
    }).returning();
    if (sale) await tx.insert(qtoneAdminAuditTable).values({
      actorId: "stripe:invoice.paid", action: "subscription_fund_recorded", entityType: "sale", entityId: sale.id,
      beforeState: null, afterState: sale, note: "Verified live USD invoice; no RWF conversion or payout.",
    });
  });
}

export async function reverseQtoneSubscriptionContribution(paymentIntentId: string): Promise<void> {
  await db.transaction(async tx => {
    const rows = await tx.select().from(qtoneEligibleSalesTable).where(and(
      eq(qtoneEligibleSalesTable.supplierCode, QTONE_SUBSCRIPTION_SUPPLIER),
      eq(qtoneEligibleSalesTable.sourceReference, paymentIntentId),
      ne(qtoneEligibleSalesTable.saleStatus, "refunded"),
    )).for("update");
    for (const sale of rows) {
      const [updated] = await tx.update(qtoneEligibleSalesTable).set({
        saleStatus: "refunded", commissionStatus: "refunded", updatedBy: "stripe:charge.refunded",
        updatedAt: new Date(), adminNote: "Refund or partial refund: USD Creator Fund contribution withheld pending reconciliation. No RWF conversion or payout.",
      }).where(eq(qtoneEligibleSalesTable.id, sale.id)).returning();
      await tx.insert(qtoneAdminAuditTable).values({
        actorId: "stripe:charge.refunded", action: "subscription_fund_refund", entityType: "sale", entityId: sale.id,
        beforeState: sale, afterState: updated, note: "Provider refund removes this invoice from the held USD contribution pool.",
      });
    }
  });
}
