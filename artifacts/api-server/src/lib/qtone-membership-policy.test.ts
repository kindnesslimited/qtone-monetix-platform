import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, qtoneMembershipOrdersTable as orders } from "@workspace/db";
import { activeQtoneMembershipPass } from "./qtone-member-payments";
import { QTONE_MEMBERSHIP_AMOUNT_RWF, QTONE_MEMBERSHIP_DAYS, QTONE_MEMBERSHIP_MS,
  QTONE_MEMBERSHIP_PRODUCT, validMembershipPaypalOrder, validMembershipStripePayment } from "./qtone-membership-policy";
import { defaultCompanyPolicy, validateCompanyPolicy } from "./company-policy-model";

const row = { id: "order-1", userId: "member-1", providerId: "cs-live", amountMinor: 1500, currency: "RWF" };
const session = { id: "cs-live", livemode: true, mode: "payment", status: "complete", payment_status: "paid",
  amount_total: 1500, currency: "rwf", client_reference_id: "member-1",
  metadata: { product: QTONE_MEMBERSHIP_PRODUCT, membershipOrderId: "order-1" } };
test("membership is one-time 1500 RWF for exactly 30 days", () => {
  assert.equal(QTONE_MEMBERSHIP_AMOUNT_RWF, 1500);
  assert.equal(QTONE_MEMBERSHIP_DAYS, 30);
  assert.equal(QTONE_MEMBERSHIP_MS, 30 * 24 * 60 * 60 * 1000);
  assert.equal(validMembershipStripePayment(session, row), true);
});
test("Stripe requires live settled funds, correct member and immutable amount", () => {
  for (const patch of [
    { livemode: false }, { mode: "subscription" }, { status: "open" }, { payment_status: "unpaid" },
    { amount_total: 1499 }, { currency: "usd" }, { client_reference_id: "another-member" },
    { id: "another-checkout" }, { metadata: {} },
  ]) assert.equal(validMembershipStripePayment({ ...session, ...patch }, row), false);
});
test("PayPal binds its disclosed converted USD amount to one member and one order", () => {
  const purchase = { ...row, providerId: "PAYPALORDER", amountMinor: 104, currency: "USD" };
  const order = { id: "PAYPALORDER", purchase_units: [{
    reference_id: row.id, custom_id: row.userId, amount: { currency_code: "USD", value: "1.04" },
  }] };
  assert.equal(validMembershipPaypalOrder(order, purchase), true);
  assert.equal(validMembershipPaypalOrder({ ...order, id: "wrong" }, purchase), false);
  assert.equal(validMembershipPaypalOrder({ ...order, purchase_units: [...order.purchase_units, ...order.purchase_units] }, purchase), false);
  for (const amount of [{ currency_code: "RWF", value: "1.04" }, { currency_code: "USD", value: "1.00" }]) {
    assert.equal(validMembershipPaypalOrder({ ...order, purchase_units: [{ ...order.purchase_units[0], amount }] }, purchase), false);
  }
});
test("administrator method switches validate without altering commission rules", () => {
  const policy = defaultCompanyPolicy();
  policy.accounts = { siga: "250780000001", besoft: "250780000002", main: "250780000003", creator: "250780000004" };
  policy.membershipPaymentMethods = { besoft: false, stripe: true, paypal: false };
  assert.doesNotThrow(() => validateCompanyPolicy(policy));
  assert.equal(policy.subscriptionCreatorShareBps, 4000);
  assert.throws(() => validateCompanyPolicy({ ...policy, membershipPaymentMethods: { besoft: "yes", stripe: true, paypal: true } as never }));
});
test("membership access excludes pending, refunded and expired attempts; fixtures roll back", {
  skip: process.env.RUN_DB_MEMBERSHIP_TESTS !== "1",
}, async () => {
  const userId = `test-membership-${randomUUID()}`;
  const rollback = new Error("ROLLBACK_MEMBERSHIP_TEST");
  let id = "";
  await assert.rejects(db.transaction(async tx => {
    // The same connection is used for assertions; no real payment or notification.
    const [pending] = await tx.insert(orders).values({
      userId, idempotencyKey: randomUUID(), method: "stripe", status: "pending",
      localAmountRwf: 1500, amountMinor: 1500, currency: "RWF",
    }).returning();
    id = pending.id;
    const duplicate = await tx.insert(orders).values({
      userId, idempotencyKey: pending.idempotencyKey, method: "stripe",
      localAmountRwf: 1500, amountMinor: 1500, currency: "RWF",
    }).onConflictDoNothing().returning();
    assert.equal(duplicate.length, 0);
    // Until the provider settles, no entitlement expiry is recorded.
    assert.equal(pending.accessExpiresAt, null);
    assert.equal(await activeQtoneMembershipPass(userId, tx), null);
    await tx.update(orders).set({ status: "paid", accessExpiresAt: new Date(Date.now() + QTONE_MEMBERSHIP_MS) }).where(eq(orders.id, id));
    assert.equal((await activeQtoneMembershipPass(userId, tx))?.id, id);
    await tx.update(orders).set({ status: "refunded" }).where(eq(orders.id, id));
    assert.equal(await activeQtoneMembershipPass(userId, tx), null);
    await tx.update(orders).set({ status: "paid", accessExpiresAt: new Date(Date.now() - 1) }).where(eq(orders.id, id));
    assert.equal(await activeQtoneMembershipPass(userId, tx), null);
    throw rollback;
  }), error => error === rollback);
  assert.equal((await db.select().from(orders).where(eq(orders.id, id))).length, 0);
});
