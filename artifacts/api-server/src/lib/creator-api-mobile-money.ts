import { and, eq, lt, or, isNull } from "drizzle-orm";
import { db, creatorApiPaymentsTable, type CreatorApiPayment, type CreatorApiApp } from "@workspace/db";
import { findTransactionId } from "./paid-radio";
import { deliverCreatorWebhook } from "./creator-api-security";
import { beSoftCollectionAvailable, beSoftRejectedBeforeCharge, readBeSoftCollection, submitBeSoftCollection } from "./besoft-collections";

export function creatorMobileMoneyPlan(input: {
  countryCode?: string; payerPhone?: string; currency: string; amountMinor: number; method: string;
}, market: string) {
  const country = input.countryCode;
  if (input.method !== "mobile_money" || !["RW", "TZ"].includes(country ?? "") ||
    (country === "RW" ? market !== "qtone" : market !== "monetix")) {
    throw new Error("Live mobile money is available for Rwanda on QTONE and Tanzania on Monetix only.");
  }
  const currency: "RWF" | "TZS" = country === "RW" ? "RWF" : "TZS";
  const divisor = country === "RW" ? 1 : 100;
  const amount = input.amountMinor / divisor;
  if (input.currency !== currency || !Number.isSafeInteger(amount) || amount < 100) {
    throw new Error(`Use ${currency}, with a whole-unit amount of at least 100. TZS amountMinor uses two decimal places.`);
  }
  let phone = (input.payerPhone ?? "").replace(/[\s()+.-]/g, "");
  if (/^0\d{9}$/.test(phone)) phone = `${country === "RW" ? "250" : "255"}${phone.slice(1)}`;
  if (!(country === "RW" ? /^2507[89]\d{7}$/ : /^255[67]\d{8}$/).test(phone)) {
    throw new Error(`Enter a valid ${country === "RW" ? "MTN Rwanda" : "Tanzania"} mobile-money number.`);
  }
  return { country: country!, currency, amount, phone,
    method: country === "RW" ? "mtn_momo_collection" : "azam_pay_collection" };
}

export async function creatorMobileMoneyAvailable(market: string) {
  return beSoftCollectionAvailable(market === "qtone" ? "RW" : "TZ");
}

export async function submitCreatorCollection(payment: CreatorApiPayment, plan: ReturnType<typeof creatorMobileMoneyPlan>) {
  // The durable attempted-at marker is committed BEFORE this call. Never send
  // a second debit if the process dies, a response is lost, or a client retries.
  try {
    const response = await submitBeSoftCollection({
      amount: plan.amount, currency: plan.currency, country: plan.country as "RW" | "TZ",
      payer: plan.phone, key: `creator-website-${payment.id}`,
    });
    const [saved] = await db.update(creatorApiPaymentsTable).set({
      providerTransactionId: findTransactionId(response), providerStatus: "pending",
    }).where(eq(creatorApiPaymentsTable.id, payment.id)).returning();
    return saved;
  } catch (error) {
    if (beSoftRejectedBeforeCharge(error)) {
      const [failed] = await db.update(creatorApiPaymentsTable).set({
        status: "failed", providerStatus: "rejected_before_charge", resolvedAt: new Date(),
      }).where(eq(creatorApiPaymentsTable.id, payment.id)).returning();
      return failed;
    }
    // Ambiguous outcome: preserve the pending attempt and never fabricate success.
    return payment;
  }
}

export async function refreshCreatorCollection(payment: CreatorApiPayment, app: CreatorApiApp) {
  let current = payment;
  if (payment.environment !== "live" || payment.provider !== "besoft") return current;
  if (payment.status === "pending" && payment.providerTransactionId) {
    const [claimed] = await db.update(creatorApiPaymentsTable).set({ providerCheckedAt: new Date() }).where(and(
      eq(creatorApiPaymentsTable.id, payment.id), eq(creatorApiPaymentsTable.status, "pending"),
      or(isNull(creatorApiPaymentsTable.providerCheckedAt), lt(creatorApiPaymentsTable.providerCheckedAt, new Date(Date.now() - 10_000))),
    )).returning();
    if (claimed) {
      try {
        const amount = payment.amountMinor / (payment.currency === "TZS" ? 100 : 1);
        const { status } = await readBeSoftCollection(payment.providerTransactionId, amount, payment.currency);
        if (status === "succeeded" || status === "failed") {
          const [resolved] = await db.update(creatorApiPaymentsTable).set({
            status, providerStatus: status, resolvedAt: new Date(),
          }).where(and(eq(creatorApiPaymentsTable.id, payment.id), eq(creatorApiPaymentsTable.status, "pending"))).returning();
          if (resolved) current = resolved;
        } else current = claimed;
      } catch { current = claimed; }
    }
  }
  return notifyCreatorPayment(current, app);
}

export async function notifyCreatorPayment(payment: CreatorApiPayment, app: CreatorApiApp) {
  let current = payment;
  const stale = new Date(Date.now() - 60_000);
  const staleSending = current.webhookStatus === "sending" && (!current.providerCheckedAt || current.providerCheckedAt < stale);
  if (current.status !== "pending" && (["not_sent", "failed"].includes(current.webhookStatus) || staleSending)) {
    const [claimed] = await db.update(creatorApiPaymentsTable).set({ webhookStatus: "sending", providerCheckedAt: new Date() }).where(and(
      eq(creatorApiPaymentsTable.id, current.id), eq(creatorApiPaymentsTable.webhookStatus, current.webhookStatus),
      eq(creatorApiPaymentsTable.status, current.status),
      ...(staleSending ? [or(isNull(creatorApiPaymentsTable.providerCheckedAt), lt(creatorApiPaymentsTable.providerCheckedAt, stale))] : []),
    )).returning();
    if (claimed) {
      let outcome = "not_configured";
      if (app.webhookUrl) try {
        await deliverCreatorWebhook(app.webhookUrl, app.id, {
        id: `evt_${current.id}_${current.status}`, type: `payment.${current.status}`, environment: "live",
        data: { id: current.id, reference: current.reference, amountMinor: current.amountMinor,
          currency: current.currency, method: current.method, status: current.status },
        });
        outcome = "delivered";
      } catch { outcome = "failed"; }
      const [updated] = await db.update(creatorApiPaymentsTable).set({ webhookStatus: outcome })
        .where(and(eq(creatorApiPaymentsTable.id, current.id), eq(creatorApiPaymentsTable.status, current.status),
          eq(creatorApiPaymentsTable.webhookStatus, "sending"))).returning();
      if (updated) current = updated;
      else [current] = await db.select().from(creatorApiPaymentsTable).where(eq(creatorApiPaymentsTable.id, current.id));
    }
  }
  return current;
}
