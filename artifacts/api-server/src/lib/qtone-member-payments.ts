import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db, qtoneMembershipOrdersTable as orders, qtoneAdminAuditTable, qtoneUtilityOrdersTable,
  qtoneMembershipAllocationsTable as allocations } from "@workspace/db";
import { activeCompanyPolicy, customerMobileMoneyProviders, mainCollectionNumber, openFinance, sealFinance } from "./company-policy-service";
import { beSoftCollectionAvailable, beSoftRejectedBeforeCharge, readBeSoftCollection, submitBeSoftCollection } from "./besoft-collections";
import { findTransactionId } from "./paid-radio";
import { getUncachableStripeClient } from "../stripeClient";
import { monetixStripeReady } from "./monetix-stripe-setup";
import { createMembershipCardSession, MEMBERSHIP_CARD_CONTRACT } from "./qtone-membership-checkout";
import { paypalRequest } from "./monetix-paypal";
import { commercePaypalReady } from "./paypal-commerce";
import { exchangeQuote } from "./fund-exchange";
import { MEMBERSHIP_ALLOCATION_RWF, membershipAllocationRows, membershipCredits, verifiedMembershipReceipts } from "./qtone-membership-allocation";
import { QTONE_MEMBERSHIP_AMOUNT_RWF, QTONE_MEMBERSHIP_DAYS, QTONE_MEMBERSHIP_MS,
  QTONE_MEMBERSHIP_PRODUCT, validMembershipPaypalOrder, validMembershipStripePayment } from "./qtone-membership-policy";
import {
  classifyPlayPawaStatus, classifyPlayPawaTransfer, getPlayPawaCollectionStatus, getPlayPawaTransferStatus,
  normalizePlayPawaMtnPhone, playPawaCollectionPayer, playPawaConfigured, requestPlayPawaCollectionTransfer,
} from "./qtone-playpawa";

type Order = typeof orders.$inferSelect;
export type MemberMethod = Order["method"];
type PaypalCapture = { id: string; status: string; amount: { currency_code: string; value: string } };
type PaypalOrder = { id: string; status: string; purchase_units?: {
  reference_id?: string; custom_id?: string; amount?: { currency_code: string; value: string };
  payments?: { captures?: PaypalCapture[] } }[]; links?: { rel: string; href: string }[] };

export async function membershipConfig() {
  const policy = await activeCompanyPolicy();
  const enabled = policy?.config.membershipPaymentMethods ?? { besoft: true, stripe: true, paypal: true };
  const providers = await customerMobileMoneyProviders();
  const payee = (await mainCollectionNumber()).replace(/^\+/, "");
  const stripeReady = monetixStripeReady();
  return {
    amountRwf: QTONE_MEMBERSHIP_AMOUNT_RWF, accessDays: QTONE_MEMBERSHIP_DAYS,
    methods: [
      { id: "playpawa" as const, label: "M Mobile Money", enabled: providers.mopay,
        available: providers.mopay && playPawaConfigured() && /^2507\d{8}$/.test(payee) },
      { id: "besoft" as const, label: "B Mobile Money", enabled: enabled.besoft && providers.besoft,
        available: enabled.besoft && providers.besoft && await beSoftCollectionAvailable("RW", payee) },
      { id: "stripe" as const, label: "Card · Stripe", enabled: enabled.stripe, available: enabled.stripe && stripeReady },
      { id: "paypal" as const, label: "PayPal", enabled: enabled.paypal, available: enabled.paypal && commercePaypalReady("qtone") },
    ],
  };
}
export function memberOrderResponse(row: Order) {
  return {
    id: row.id, method: row.method, status: row.status, localAmountRwf: row.localAmountRwf,
    amountMinor: row.amountMinor, currency: row.currency,
    approvalUrl: row.approvalUrl, accessExpiresAt: row.accessExpiresAt?.toISOString() ?? null,
  };
}
export async function activeQtoneMembershipPass(userId: string, reader: Pick<typeof db, "select"> = db) {
  const [row] = await reader.select().from(orders).where(and(
    eq(orders.userId, userId), eq(orders.status, "paid"), gt(orders.accessExpiresAt, new Date()),
  )).orderBy(desc(orders.accessExpiresAt)).limit(1);
  return row ?? null;
}
export async function membershipOrderFor(userId: string, id: string) {
  const [row] = await db.select().from(orders).where(and(eq(orders.id, id), eq(orders.userId, userId))).limit(1);
  return row ?? null;
}
async function save(id: string, patch: Partial<typeof orders.$inferInsert>) {
  const [row] = await db.update(orders).set({ ...patch, updatedAt: new Date() }).where(eq(orders.id, id)).returning();
  return row;
}
async function markMembershipPaid(id: string, proof: Record<string, unknown>,
  receipts: { beneficiary: "creator" | "besoft" | "siga"; reference: string }[] = []) {
  return db.transaction(async tx => {
    const [row] = await tx.select().from(orders).where(eq(orders.id, id)).for("update");
    if (!row) throw new Error("Membership payment not found.");
    if (row.status === "refunded") return row;
    for (const receipt of receipts) await tx.update(allocations).set({
      status: "received", receivedAt: new Date(), receiptReference: receipt.reference,
    }).where(and(eq(allocations.orderId, id), eq(allocations.beneficiary, receipt.beneficiary), eq(allocations.status, "allocated")));
    if (row.status === "paid") return row;
    // Uncertain attempts are retained. Only verified provider evidence calls here.
    const now = new Date();
    const [paid] = await tx.update(orders).set({
      status: "paid", paidAt: now, accessExpiresAt: new Date(now.getTime() + QTONE_MEMBERSHIP_MS),
      evidence: { ...row.evidence, ...proof }, updatedAt: now,
    }).where(eq(orders.id, row.id)).returning();
    await tx.insert(qtoneAdminAuditTable).values({
      actorId: `provider:${row.method}`, action: "membership_payment_confirmed",
      entityType: "membership_order", entityId: row.id, beforeState: { status: row.status },
      afterState: { status: paid.status, amountMinor: row.amountMinor, currency: row.currency, accessExpiresAt: paid.accessExpiresAt },
      note: "Provider-verified membership. Three separate 500 RWF entitlements; only verified local credits count as received funds.",
    });
    return paid;
  });
}
async function stripeMembershipPrice(stripe: Stripe) {
  const key = "qtone_member_30d_rwf_1500_v1";
  const [price] = (await stripe.prices.list({ lookup_keys: [key], active: true, limit: 1, expand: ["data.product"] })).data;
  if (price) {
    if (price.currency !== "rwf" || price.unit_amount !== QTONE_MEMBERSHIP_AMOUNT_RWF || price.recurring ||
      typeof price.product === "string" || price.product.deleted || price.product.metadata.product !== QTONE_MEMBERSHIP_PRODUCT) {
      throw new Error("The configured membership price does not match this offer.");
    }
    return price.id;
  }
  const product = await stripe.products.create({
    name: "QTONE · 30-day membership", description: "One-time payment. No automatic renewal.",
    metadata: { product: QTONE_MEMBERSHIP_PRODUCT },
  }, { idempotencyKey: "qtone-member-product-v1" });
  return (await stripe.prices.create({
    product: product.id, currency: "rwf", unit_amount: QTONE_MEMBERSHIP_AMOUNT_RWF, lookup_key: key,
  }, { idempotencyKey: key })).id;
}

export async function createMembershipOrder(userId: string, input: { method: MemberMethod; idempotencyKey: string; phone?: string }) {
  const config = await membershipConfig();
  const method = config.methods.find(item => item.id === input.method);
  if (!method?.enabled || !method.available) throw new Error("This payment method is unavailable. Choose another method.");
  const phone = input.phone?.replace(/\D/g, "").replace(/^0(?=7)/, "250");
  if (["besoft", "playpawa"].includes(input.method) && (!phone || !/^2507\d{8}$/.test(phone))) {
    throw new Error("Enter a valid Rwanda Mobile Money number.");
  }
  if (input.method === "playpawa" && !normalizePlayPawaMtnPhone(phone!)) {
    throw new Error("M Mobile Money currently accepts Rwanda numbers beginning 25078 or 25079.");
  }
  // Freeze the PayPal price before creating an attempt; RWF is not a PayPal settlement currency.
  const fx = input.method === "paypal" ? await exchangeQuote("RWF", "USD", QTONE_MEMBERSHIP_AMOUNT_RWF, 0, 0, 2) : null;
  if (fx && (!Number.isSafeInteger(fx.targetMinor) || fx.targetMinor < 1)) throw new Error("The PayPal currency quote is unavailable.");
  const policy = await activeCompanyPolicy();
  if (!policy) throw new Error("Membership payment routing needs administrator approval. No payment was started.");
  const split = (Object.keys(MEMBERSHIP_ALLOCATION_RWF) as (keyof typeof MEMBERSHIP_ALLOCATION_RWF)[]).map(beneficiary => ({
    beneficiary, amountRwf: MEMBERSHIP_ALLOCATION_RWF[beneficiary], phone: policy.config.accounts[beneficiary],
  }));
  membershipCredits(split);
  const attempt = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`qtone-member:${userId}`}))`);
    const [duplicate] = await tx.select().from(orders).where(and(eq(orders.userId, userId), eq(orders.idempotencyKey, input.idempotencyKey))).limit(1);
    if (duplicate) {
      if (duplicate.method !== input.method) throw new Error("This payment reference belongs to another method.");
      return { row: duplicate, created: false };
    }
    const [existing] = await tx.select().from(orders).where(and(eq(orders.userId, userId),
      sql`(${orders.status} in ('pending','review') OR (${orders.status}='paid' AND ${orders.accessExpiresAt}>now()))`,
    )).orderBy(desc(orders.createdAt)).limit(1);
    if (existing) return { row: existing, created: false };
    const [utility] = await tx.select({ id: qtoneUtilityOrdersTable.id }).from(qtoneUtilityOrdersTable).where(and(
      eq(qtoneUtilityOrdersTable.market, "qtone"),
      eq(qtoneUtilityOrdersTable.userId, userId), eq(qtoneUtilityOrdersTable.status, "delivered"),
      eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"), gt(qtoneUtilityOrdersTable.accessExpiresAt, new Date()),
    )).limit(1);
    if (utility) throw new Error("Your 30-day access is already active. No membership payment is needed.");
    const [row] = await tx.insert(orders).values({
      id: randomUUID(), userId, idempotencyKey: input.idempotencyKey, method: input.method,
      localAmountRwf: QTONE_MEMBERSHIP_AMOUNT_RWF,
      amountMinor: fx?.targetMinor ?? QTONE_MEMBERSHIP_AMOUNT_RWF, currency: fx ? "USD" : "RWF",
      phoneCipher: phone && ["besoft", "playpawa"].includes(input.method) ? sealFinance(phone) : null,
      evidence: fx ? { rate: fx.rate, rateDate: fx.rateDate, rateSource: fx.rateSource }
        : input.method === "stripe" ? { checkoutContract: MEMBERSHIP_CARD_CONTRACT } : {},
    }).returning();
    await tx.insert(allocations).values(split.map(share => ({
      orderId: row.id, beneficiary: share.beneficiary, amountRwf: share.amountRwf,
      destinationCipher: sealFinance(share.phone),
    })));
    return { row, created: true };
  });
  if (!attempt.created) return attempt.row;
  return submitMembershipAttempt(attempt.row);
}

async function submitMembershipAttempt(row: Order): Promise<Order> {
  const userId = row.userId;
  try {
    if (row.method === "playpawa") {
      if (row.evidence.playpawaSubmissionAttempted === true) return row;
      await save(row.id, {
        evidence: { ...row.evidence, playpawaSubmissionAttempted: true },
      });
      const credits = membershipCredits(await membershipAllocationRows(row.id));
      const response = await requestPlayPawaCollectionTransfer({
        phoneNumber: openFinance<string>(row.phoneCipher!), amount: row.amountMinor,
        message: `QTONE MEMBERSHIP ${row.id}`,
        transfers: credits.map(credit => ({
          phoneNumber: credit.payee, typeId: 1 as const, amount: credit.amount,
          message: `QTONE membership ${credit.beneficiary}`,
        })),
      });
      const playpawaEvidence = {
        collectionReference: response.collectionReference,
        expectedPayer: openFinance<string>(row.phoneCipher!),
        expectedAmount: row.amountMinor,
        expectedTransfers: credits.map(credit => ({
          phone: credit.payee, amount: credit.amount, typeId: 1 as const, beneficiary: credit.beneficiary,
        })),
        transfers: response.transfers,
      };
      return await save(row.id, {
        providerId: response.transactionId,
        evidence: { ...row.evidence, playpawaSubmissionAttempted: true,
          playpawaEvidenceCipher: sealFinance(playpawaEvidence) },
        status: response.transactionId && response.transfers.length === credits.length ? "pending" : "review",
      });
    }
    if (row.method === "besoft") {
      const response = await submitBeSoftCollection({
        key: `qtone-membership:${row.id}`, amount: row.amountMinor, country: "RW", currency: "RWF",
        payer: openFinance<string>(row.phoneCipher!),
        credits: membershipCredits(await membershipAllocationRows(row.id)),
      });
      const reference = findTransactionId(response);
      return await save(row.id, { providerId: reference, status: reference ? "pending" : "review" });
    }
    if (row.method === "stripe") {
      const stripe = await getUncachableStripeClient();
      const params = {
        mode: "payment", payment_method_types: ["card"], line_items: [{ price: await stripeMembershipPrice(stripe), quantity: 1 }],
        client_reference_id: userId, metadata: { product: QTONE_MEMBERSHIP_PRODUCT, membershipOrderId: row.id },
        success_url: `https://qtone.info/access?membership=${row.id}`,
        cancel_url: `https://qtone.info/access?membership=${row.id}&cancelled=1`,
      } as Stripe.Checkout.SessionCreateParams & { payment_method_types: ["card"] };
      const session = await createMembershipCardSession(
        (body, options) => stripe.checkout.sessions.create(body, options),
        params, row.id, row.evidence.checkoutContract,
        async () => { await save(row.id, { evidence: { ...row.evidence, checkoutContract: MEMBERSHIP_CARD_CONTRACT } }); },
      );
      return await save(row.id, { providerId: session.id, approvalUrl: session.url, status: "pending" });
    }
    const order = await paypalRequest<PaypalOrder>("/v2/checkout/orders", "POST", {
      intent: "CAPTURE",
      purchase_units: [{ reference_id: row.id, custom_id: row.userId, description: "QTONE · 30-day membership",
        amount: { currency_code: "USD", value: (row.amountMinor / 100).toFixed(2) } }],
      payment_source: { paypal: { experience_context: { brand_name: "QTONE", user_action: "PAY_NOW",
        landing_page: "GUEST_CHECKOUT", shipping_preference: "NO_SHIPPING", contact_preference: "NO_CONTACT_INFO",
        return_url: `https://qtone.info/access?membership=${row.id}`,
        cancel_url: `https://qtone.info/access?membership=${row.id}&cancelled=1` } } },
    }, `qtone-member-${row.id}`);
    const url = order.links?.find(link => ["approve", "payer-action"].includes(link.rel))?.href;
    if (!order.id || !url || !/^https:\/\/(?:www\.)?paypal\.com\//.test(url)) throw new Error("PayPal approval was not confirmed.");
    return await save(row.id, { providerId: order.id, approvalUrl: url, status: "pending" });
  } catch (error) {
    // Never retry a debit or replace an ambiguous provider submission.
    await save(row.id, { status: row.method === "besoft" && beSoftRejectedBeforeCharge(error) ? "failed" : "review" });
    return (await membershipOrderFor(userId, row.id))!;
  }
}

export async function refreshMembershipOrder(row: Order, captureApproved = false): Promise<Order> {
  if (["failed", "refunded"].includes(row.status)) return row;
  if (!row.providerId) {
    if (row.method === "playpawa" && row.evidence.playpawaSubmissionAttempted === true) return row;
    // Recovery uses the SAME frozen order and SAME provider idempotency key.
    // Never resubmit beyond the shortest provider's retention safety window.
    if (Date.now() - row.createdAt.getTime() > 4 * 60 * 60_000) return row;
    return submitMembershipAttempt(row);
  }
  if (row.method === "playpawa") {
    const evidenceCipher = row.evidence.playpawaEvidenceCipher;
    if (typeof evidenceCipher !== "string") return save(row.id, { status: "review" });
    const evidence = openFinance<{
      collectionReference: string | null; expectedPayer: string; expectedAmount: number;
      expectedTransfers: Array<{ phone: string; amount: number; typeId: 1; beneficiary: string }>;
      transfers: Array<{ id: string | null; transactionId: string | null }>;
    }>(evidenceCipher);
    const collectionBody = await getPlayPawaCollectionStatus(row.providerId);
    const collection = classifyPlayPawaStatus(collectionBody, row.providerId);
    if (collection.state === "failed") return save(row.id, { status: "failed" });
    if (collection.state !== "succeeded" || collection.collectedAmount !== evidence.expectedAmount ||
        playPawaCollectionPayer(collectionBody) !== evidence.expectedPayer ||
        (evidence.collectionReference && evidence.collectionReference !== collection.transactionId)) return row;
    if (evidence.transfers.length !== evidence.expectedTransfers.length ||
        evidence.transfers.some(transfer => !transfer.id)) return save(row.id, { status: "review" });
    const transfers = await Promise.all(evidence.transfers.map(async (transfer, index) => {
      const expected = evidence.expectedTransfers[index]!;
      return classifyPlayPawaTransfer(await getPlayPawaTransferStatus(transfer.id!), {
        id: transfer.id!, transactionId: transfer.transactionId, phone: expected.phone,
        amount: expected.amount, typeId: 1, collectionId: row.providerId,
      });
    }));
    if (!transfers.every(transfer => transfer.state === "succeeded" && transfer.providerDisbursementConfirmed &&
        transfer.providerTransferReference)) {
      const nextState = transfers.some(transfer => transfer.state === "review") ? "review" : row.status;
      return save(row.id, { status: nextState,
        evidence: { ...row.evidence, playpawaEvidenceCipher: sealFinance({ ...evidence, transfers }) } });
    }
    const allocations = await membershipAllocationRows(row.id);
    const receipts = allocations.map(allocation => {
      const walletIndex = evidence.expectedTransfers.findIndex(credit => credit.phone === allocation.phone);
      const reference = transfers[walletIndex]?.providerTransferReference;
      return reference ? { beneficiary: allocation.beneficiary as "creator" | "besoft" | "siga", reference } : null;
    }).filter((receipt): receipt is { beneficiary: "creator" | "besoft" | "siga"; reference: string } => !!receipt);
    if (receipts.length !== allocations.length) return save(row.id, { status: "review" });
    return markMembershipPaid(row.id, {
      providerId: row.providerId, collectionReference: evidence.collectionReference,
      providerConfirmedCredits: true,
    }, receipts);
  }
  if (row.method === "besoft") {
    if (row.status === "paid") return row;
    const proof = await readBeSoftCollection(row.providerId, row.amountMinor, "RWF");
    if (proof.status === "succeeded") return markMembershipPaid(row.id,
      { providerId: row.providerId, confirmedDebitAndCredit: true }, await verifiedMembershipReceipts(row.id, proof));
    if (proof.status === "failed" && proof.debitStatus === "failed") return save(row.id, { status: "failed" });
    return row;
  }
  if (row.method === "stripe") {
    const stripe = await getUncachableStripeClient();
    const session = await stripe.checkout.sessions.retrieve(row.providerId);
    if (session.status === "expired" && row.status !== "paid") return save(row.id, { status: "failed" });
    if (!validMembershipStripePayment(session, row)) return row;
    const intentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
    if (!intentId) return row;
    const intent = await stripe.paymentIntents.retrieve(intentId, { expand: ["latest_charge"] });
    const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
    if (charge && charge.amount_refunded > 0) return save(row.id, { status: "refunded", accessExpiresAt: new Date() });
    const current = await save(row.id, { captureId: intentId });
    if (current.status === "refunded") return current;
    return markMembershipPaid(row.id, { providerId: session.id, paymentIntentId: intentId });
  }
  let order = await paypalRequest<PaypalOrder>(`/v2/checkout/orders/${encodeURIComponent(row.providerId)}`);
  if (!validMembershipPaypalOrder(order, row)) throw new Error("The PayPal order does not match this membership.");
  if (captureApproved && row.status !== "paid" && order.status === "APPROVED") {
    try { await paypalRequest(`/v2/checkout/orders/${encodeURIComponent(row.providerId)}/capture`, "POST", {}, `qtone-paid-${row.id}`); }
    catch { /* Read the same order after ambiguous capture; never create another order. */ }
    order = await paypalRequest<PaypalOrder>(`/v2/checkout/orders/${encodeURIComponent(row.providerId)}`);
    if (!validMembershipPaypalOrder(order, row)) throw new Error("The PayPal order changed.");
  }
  const captures = order.purchase_units?.[0]?.payments?.captures ?? [];
  if (captures.length !== 1) return row;
  const capture = await paypalRequest<PaypalCapture>(`/v2/payments/captures/${encodeURIComponent(captures[0].id)}`);
  if (["REFUNDED", "PARTIALLY_REFUNDED", "REVERSED"].includes(capture.status)) {
    return save(row.id, { status: "refunded", accessExpiresAt: new Date() });
  }
  if (capture.status !== "COMPLETED" || capture.amount.currency_code !== row.currency ||
    capture.amount.value !== (row.amountMinor / 100).toFixed(2)) return row;
  await save(row.id, { captureId: capture.id });
  return markMembershipPaid(row.id, { providerId: order.id, captureId: capture.id });
}

/** Called only after the existing provider endpoint verifies its webhook. */
export async function reconcileMembershipNotification(method: "stripe" | "paypal", providerId?: string, captureId?: string) {
  if (!providerId && !captureId) return;
  const match = providerId ? eq(orders.providerId, providerId) : eq(orders.captureId, captureId!);
  const rows = await db.select().from(orders).where(and(eq(orders.method, method), match)).limit(1);
  for (const row of rows) await refreshMembershipOrder(row, method === "paypal");
}

let reconciling = false;
export async function reconcileQtoneMembershipOrders() {
  if (reconciling) return;
  reconciling = true;
  try {
    const due = await db.select().from(orders).where(and(
      inArray(orders.status, ["pending", "review"]),
      gt(orders.createdAt, new Date(Date.now() - 7 * 86_400_000)),
      lt(orders.updatedAt, new Date(Date.now() - 60_000)),
    )).orderBy(orders.updatedAt).limit(10);
    for (const row of due) {
      try {
        const result = await refreshMembershipOrder(row, true);
        // Back off checks even when the provider still reports pending.
        if (result.status === row.status) await db.update(orders).set({ updatedAt: new Date() })
          .where(and(eq(orders.id, row.id), eq(orders.status, row.status)));
      } catch {
        await db.update(orders).set({ updatedAt: new Date() })
          .where(and(eq(orders.id, row.id), eq(orders.status, row.status)));
      }
    }
  } finally { reconciling = false; }
}
