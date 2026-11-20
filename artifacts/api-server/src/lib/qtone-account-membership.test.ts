import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  db, qtoneUsersTable as users, qtoneAccountRemovalsTable as removals,
  qtoneCreatorIdentitiesTable as identities, qtoneMembershipOrdersTable as orders,
  qtoneMembershipAllocationsTable as allocations,
} from "@workspace/db";
import { isQtoneAccountRemoved, hasVerifiedMemberPhone } from "./qtone-account-controls";
import { membershipCredits, MEMBERSHIP_ALLOCATION_RWF } from "./qtone-membership-allocation";
import { creatorFundReceiptSourcesRwf } from "./qtone-creator-fund";
import { sealFinance } from "./company-policy-service";
import { DeleteQtoneAdminAccountBody, UpdateQtoneMemberProfileBody } from "@workspace/api-zod";

test("Rwanda membership is exactly three 500 RWF entitlements", () => {
  assert.deepEqual(MEMBERSHIP_ALLOCATION_RWF, { creator: 500, besoft: 500, siga: 500 });
  const credits = membershipCredits([
    { beneficiary: "creator", amountRwf: 500, phone: "250780000001" },
    { beneficiary: "besoft", amountRwf: 500, phone: "250780000002" },
    { beneficiary: "siga", amountRwf: 500, phone: "250780000002" },
  ]);
  assert.deepEqual(credits.map(c => c.amount), [500, 1000]);
  assert.equal(credits.reduce((sum, credit) => sum + credit.amount, 0), 1500);
});
test("a shared physical wallet does not merge company/fund accounting", () => {
  const credits = membershipCredits(["creator", "besoft", "siga"].map(beneficiary => ({
    beneficiary, amountRwf: 500, phone: "250780000001",
  })));
  assert.equal(credits.length, 1);
  assert.equal(credits[0].amount, 1500);
  assert.throws(() => membershipCredits([
    { beneficiary: "creator", amountRwf: 600, phone: "250780000001" },
    { beneficiary: "besoft", amountRwf: 400, phone: "250780000002" },
    { beneficiary: "siga", amountRwf: 500, phone: "250780000003" },
  ]));
});
test("deletion requires typed confirmation/reason and profiles do not require email", () => {
  assert.equal(DeleteQtoneAdminAccountBody.safeParse({ reason: "test", confirmation: "DELETE" }).success, true);
  assert.equal(DeleteQtoneAdminAccountBody.safeParse({ reason: "", confirmation: "DELETE" }).success, false);
  assert.equal(DeleteQtoneAdminAccountBody.safeParse({ reason: "reason", confirmation: "yes" }).success, false);
  assert.equal(UpdateQtoneMemberProfileBody.safeParse({ username: "member_test", displayName: "Member", bio: "" }).success, true);
  assert.equal(UpdateQtoneMemberProfileBody.safeParse({ username: "Member_Test" }).success, true);
});
test("only confirmed local Creator Fund membership receipts increase rewards; fixtures roll back", {
  skip: process.env.RUN_DB_MEMBERSHIP_TESTS !== "1",
}, async () => {
  const userId = `test-controls-${randomUUID()}`;
  const rollback = new Error("ROLLBACK_ACCOUNT_MEMBERSHIP_TEST");
  await assert.rejects(db.transaction(async tx => {
    await tx.insert(users).values({ clerkUserId: userId, countryCode: "RW" });
    assert.equal(await hasVerifiedMemberPhone(userId, tx), false);
    await tx.insert(identities).values({ userId, method: "phone", identityHash: randomUUID(), verifiedAt: new Date() });
    assert.equal(await hasVerifiedMemberPhone(userId, tx), true);
    assert.equal(await isQtoneAccountRemoved(userId, tx), false);
    const [order] = await tx.insert(orders).values({
      userId, idempotencyKey: randomUUID(), method: "besoft", status: "paid",
      localAmountRwf: 1500, amountMinor: 1500, currency: "RWF", paidAt: new Date(),
    }).returning();
    await tx.insert(allocations).values(["creator", "besoft", "siga"].map(beneficiary => ({
      orderId: order.id, beneficiary: beneficiary as "creator" | "besoft" | "siga",
      amountRwf: 500, destinationCipher: sealFinance("250780000001"),
    })));
    const received = async () => (await creatorFundReceiptSourcesRwf(tx)).find(s => s.kind === "membership_receipts")!.receivedMinor;
    const initial = await received();
    assert.equal(await received(), initial, "an allocation is not cash received");
    await tx.update(allocations).set({ status: "received", receiptReference: "isolated-test-proof", receivedAt: new Date() })
      .where(eq(allocations.orderId, order.id));
    assert.equal(await received(), initial + 500, "company receipts must not inflate the Creator Fund");
    await tx.insert(removals).values({ userId, actorId: "isolated-test-admin", reason: "Isolated test fixture" });
    assert.equal(await isQtoneAccountRemoved(userId, tx), true);
    assert.equal((await tx.select().from(orders).where(eq(orders.id, order.id))).length, 1, "account removal keeps financial history");
    await tx.update(orders).set({ status: "refunded" }).where(eq(orders.id, order.id));
    assert.equal(await received(), initial, "refunded memberships cannot inflate usable receipts");
    throw rollback;
  }), error => error === rollback);
  assert.equal((await db.select().from(users).where(eq(users.clerkUserId, userId))).length, 0);
});
