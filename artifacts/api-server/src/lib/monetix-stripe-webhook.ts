import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db, monetixCardPassesTable, qtoneEligibleSalesTable } from "@workspace/db";
import { getStripeSync, getUncachableStripeClient } from "../stripeClient";
import { confirmMonetixCardPass } from "./monetix-card-passes";
import { monetixWebhookSecret } from "./monetix-stripe-setup";
import { creatorCardWebhook } from "./creator-api-card";
import { recordQtoneSubscriptionInvoice, reverseQtoneSubscriptionContribution } from "./qtone-subscription-fund";
import { reconcileMembershipNotification } from "./qtone-member-payments";
import {
  reconcileMonetixUtilityCardRefund, reconcileMonetixUtilityCardSession,
} from "./monetix-utility-card";

export async function monetixStripeWebhook(req: Request, res: Response): Promise<void> {
  const signature = req.get("stripe-signature");
  if (!signature || !Buffer.isBuffer(req.body)) {
    res.status(400).json({ error: "A Stripe signature and raw body are required." }); return;
  }
  let secret: string;
  let stripe: Awaited<ReturnType<typeof getUncachableStripeClient>>;
  try {
    secret = await monetixWebhookSecret();
    stripe = await getUncachableStripeClient();
  } catch {
    res.status(503).json({ error: "Webhook verification is not ready." }); return;
  }
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, secret);
  } catch {
    res.status(400).json({ error: "Invalid Stripe signature." }); return;
  }
  if (!event.livemode) { res.status(400).json({ error: "Live-mode event required." }); return; }
  try {
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded" ||
      event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
      // Retrieve current provider state; a valid old webhook cannot overwrite it.
      const session = await stripe.checkout.sessions.retrieve(event.data.object.id);
      await reconcileMembershipNotification("stripe", session.id);
      await confirmMonetixCardPass(session);
      await creatorCardWebhook(session);
      await reconcileMonetixUtilityCardSession(session);
    } else if (event.type === "invoice.paid") {
      await recordQtoneSubscriptionInvoice(stripe, event.data.object.id);
    } else if (event.type === "charge.refunded") {
      const charge = await stripe.charges.retrieve(event.data.object.id);
      const paymentIntentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
      if (paymentIntentId) await reconcileMembershipNotification("stripe", undefined, paymentIntentId);
      if (paymentIntentId) await creatorCardWebhook(await stripe.paymentIntents.retrieve(paymentIntentId));
      if (paymentIntentId) await reverseQtoneSubscriptionContribution(paymentIntentId);
      if (paymentIntentId) await reconcileMonetixUtilityCardRefund(paymentIntentId);
      if (paymentIntentId) await db.transaction(async tx => {
        const rows = await tx.update(monetixCardPassesTable).set({ status: "refunded", accessExpiresAt: new Date() })
          .where(eq(monetixCardPassesTable.paymentIntentId, paymentIntentId)).returning();
        for (const row of rows) if (row.checkoutSessionId) {
          await tx.update(qtoneEligibleSalesTable).set({ saleStatus: "refunded", updatedAt: new Date() })
            .where(eq(qtoneEligibleSalesTable.providerTransactionId, row.checkoutSessionId));
        }
      });
    }
    await (await getStripeSync(secret)).processWebhook(req.body, signature);
    res.json({ received: true });
  } catch {
    res.status(503).json({ error: "Event was not fully processed. Retry delivery." });
  }
}
