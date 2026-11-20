// Explicit integration test: uses only isolated auth fixtures, never payments.
// The SMS transport is injected; no external message is sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import {
  db, pool, qtoneAuthChallengesTable, qtoneCreatorIdentitiesTable,
  qtoneCreatorSessionsTable, qtoneUsersTable,
  qtoneCreatorsTable,
  qtoneUtilityOrdersTable,
} from "@workspace/db";
import { createQtonePhoneChallenge, phoneIdentityHash } from "./qtone-phone-onboarding";

test("phone OTP, profile persistence, reuse and account-link protection", async () => {
  const challenges: string[] = [];
  const users: string[] = [];
  const phones: string[] = [];
  const quotes: string[] = [];
  const endpoint = process.env.QTONE_TEST_API_URL ?? "http://localhost:8080/api/qtone";
  async function request(path: string, body?: unknown, cookie?: string, method?: string) {
    const response = await fetch(`${endpoint}${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json() as {
      memberId: string; username: string | null; phoneVerified: boolean;
      displayName?: string; bio?: string; phoneHint?: string | null;
      email: string | null; accessExpiresAt: string | null;
    };
    return { response, data, cookie: response.headers.getSetCookie().map(s => s.split(";")[0]).join("; ") };
  }
  async function challenge(linkUserId?: string, existingPhone?: string) {
    let phone = existingPhone;
    if (!phone) {
      phone = `25079${String(Math.floor(Math.random() * 10_000_000)).padStart(7, "0")}`;
      const [existing] = await db.select().from(qtoneCreatorIdentitiesTable)
        .where(and(eq(qtoneCreatorIdentitiesTable.method, "phone"),
          eq(qtoneCreatorIdentitiesTable.identityHash, phoneIdentityHash(`phone:${phone}`)))).limit(1);
      assert.equal(existing, undefined, "Refuse to touch an existing phone identity");
      phones.push(phone);
    }
    let code = "";
    const result = await createQtonePhoneChallenge({ phone, ip: `test:${randomUUID()}`, linkUserId }, async input => {
      code = input.message.match(/\b\d{6}\b/)?.[0] ?? "";
      return { status: "submitted", httpStatus: 200, failureCode: null };
    });
    assert.ok(!("error" in result));
    assert.ok(result.challengeId);
    challenges.push(result.challengeId);
    return { result, code, phone };
  }
  try {
    const first = await challenge();
    const invalid = await request("/auth/verify", { challengeId: first.result.challengeId, code: "000000" });
    assert.equal(invalid.response.status, 400);
    const signed = await request("/auth/verify", { challengeId: first.result.challengeId, code: first.code });
    assert.equal(signed.response.status, 200);
    assert.ok(signed.data.memberId);
    users.push(signed.data.memberId);
    const duplicate = await request("/auth/verify", { challengeId: first.result.challengeId, code: first.code });
    assert.equal(duplicate.response.status, 400);
    const guest = await request("/member/profile");
    assert.equal(guest.response.status, 401);
    assert.equal((await request("/utilities/validate", {})).response.status, 401);
    assert.equal((await request("/utilities/orders", {})).response.status, 401);
    assert.equal((await request("/utilities/orders", {}, signed.cookie)).response.status, 400);
    const profile = await request("/member/profile", undefined, signed.cookie);
    assert.equal(profile.response.status, 200);
    assert.equal(profile.data.phoneVerified, true);
    assert.equal(profile.data.email, null);
    assert.equal(profile.data.accessExpiresAt, null);
    const replacementPhone = await challenge(signed.data.memberId);
    const changedPhone = await request("/auth/verify", {
      challengeId: replacementPhone.result.challengeId, code: replacementPhone.code,
    }, signed.cookie);
    assert.equal(changedPhone.response.status, 200);
    assert.equal(changedPhone.data.memberId, signed.data.memberId);
    signed.cookie = changedPhone.cookie;
    const profileAfterPhoneChange = await request("/member/profile", undefined, signed.cookie);
    assert.equal(profileAfterPhoneChange.data.phoneVerified, true);
    assert.ok(profileAfterPhoneChange.data.phoneHint?.endsWith(replacementPhone.phone.slice(-4)));
    assert.equal(profileAfterPhoneChange.data.accessExpiresAt, profile.data.accessExpiresAt);
    const username = `test_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const saved = await request("/member/profile", { username: username.toUpperCase() }, signed.cookie, "PATCH");
    assert.equal(saved.response.status, 200);
    assert.equal(saved.data.username, username);
    const reloaded = await request("/member/profile", undefined, signed.cookie);
    assert.equal(reloaded.data.username, username);
    const existingCreatorHandle = `test_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
    const existingCreatorName = "Temporary audience test";
    const existingCreatorBio = "Existing creator profile details";
    const creator = await request("/me/creator-profile", {
      handle: existingCreatorHandle, displayName: existingCreatorName, countryCode: "RW", primaryCategory: "Music",
      bio: existingCreatorBio, socialLinks: [],
    }, signed.cookie, "PUT");
    assert.equal(creator.response.status, 200);
    // Legacy creator profiles must prefill Account even if member username/profile
    // columns were never populated by the older registration flow.
    await db.update(qtoneUsersTable).set({ username: null })
      .where(eq(qtoneUsersTable.clerkUserId, signed.data.memberId));
    const legacyProfile = await request("/member/profile", undefined, signed.cookie);
    assert.equal(legacyProfile.response.status, 200);
    assert.equal(legacyProfile.data.username, existingCreatorHandle);
    assert.equal(legacyProfile.data.displayName, existingCreatorName);
    assert.equal(legacyProfile.data.bio, existingCreatorBio);
    const dashboard = await request("/me/dashboard", undefined, signed.cookie);
    assert.equal(dashboard.response.status, 200);
    const audience = (dashboard.data as unknown as { audience: {
      uniqueContentMembers: number; uniqueProfileMembers: number; uniqueQualifiedMembers: number;
      daily: { date: string; contentViews: number; uniqueMembers: number; qualifiedPlays: number }[];
    } }).audience;
    assert.equal(audience.uniqueContentMembers, 0);
    assert.equal(audience.uniqueProfileMembers, 0);
    assert.equal(audience.uniqueQualifiedMembers, 0);
    assert.equal(audience.daily.length, 30);
    assert.ok(audience.daily.every(day => day.contentViews === 0 && day.uniqueMembers === 0 && day.qualifiedPlays === 0));
    const receipt = await request(`/utilities/orders/${randomUUID()}/account/code`, {});
    assert.equal(receipt.response.status, 404);
    const second = await challenge();
    const signed2 = await request("/auth/verify", { challengeId: second.result.challengeId, code: second.code });
    assert.equal(signed2.response.status, 200);
    users.push(signed2.data.memberId);
    // An unpaid quote fixture only: it must be rejected before any provider call.
    const quoteId = randomUUID();
    const receiptToken = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "").slice(0, 11);
    await db.insert(qtoneUtilityOrdersTable).values({
      id: quoteId, userId: signed.data.memberId,
      receiptTokenHash: phoneIdentityHash(`qtone-utility:${quoteId}:${receiptToken}`),
      verticalId: "airtime", serviceName: "Unpaid test quote",
      providerName: "Test", productId: "test", productName: "Test",
      deliveryMethodId: "direct_topup", pricingType: "flexible", minAmount: 1, maxAmount: 1000,
      serviceAccountCipher: "unused-test-fixture", maskedServiceAccount: "test",
      efasheTransactionId: `test:${quoteId}`, quoteExpiresAt: new Date(Date.now() + 60_000),
    });
    quotes.push(quoteId);
    const wrongAccount = await request("/utilities/orders", {
      quoteId, amount: 1000, payerPhone: "250790000000", policyVersion: 1,
    }, `${signed2.cookie}; qtone_utility_receipt=${quoteId}.${receiptToken}`);
    assert.equal(wrongAccount.response.status, 409);
    const [stillUnpaid] = await db.select().from(qtoneUtilityOrdersTable)
      .where(eq(qtoneUtilityOrdersTable.id, quoteId)).limit(1);
    assert.equal(stillUnpaid?.status, "quoted");
    assert.equal(stillUnpaid?.providerPaymentTransactionId, null);
    assert.equal(stillUnpaid?.userId, signed.data.memberId);
    // Remove only the test challenge's timestamp from the SMS resend window.
    await db.update(qtoneAuthChallengesTable).set({ createdAt: new Date(Date.now() - 120_000) })
      .where(eq(qtoneAuthChallengesTable.id, second.result.challengeId));
    const conflict = await challenge(signed.data.memberId, second.phone);
    const refused = await request("/auth/verify", { challengeId: conflict.result.challengeId, code: conflict.code }, signed.cookie);
    assert.equal(refused.response.status, 400);
    const [unchanged] = await db.select().from(qtoneCreatorIdentitiesTable)
      .where(and(eq(qtoneCreatorIdentitiesTable.method, "phone"),
        eq(qtoneCreatorIdentitiesTable.identityHash, phoneIdentityHash(`phone:${second.phone}`)))).limit(1);
    assert.equal(unchanged?.userId, signed2.data.memberId);
    const expired = await challenge();
    await db.update(qtoneAuthChallengesTable).set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(qtoneAuthChallengesTable.id, expired.result.challengeId));
    const rejected = await request("/auth/verify", { challengeId: expired.result.challengeId, code: expired.code });
    assert.equal(rejected.response.status, 400);
  } finally {
    if (quotes.length) await db.delete(qtoneUtilityOrdersTable).where(inArray(qtoneUtilityOrdersTable.id, quotes));
    if (users.length) {
      await db.delete(qtoneCreatorsTable).where(inArray(qtoneCreatorsTable.userId, users));
      await db.delete(qtoneCreatorSessionsTable).where(inArray(qtoneCreatorSessionsTable.userId, users));
      await db.delete(qtoneCreatorIdentitiesTable).where(inArray(qtoneCreatorIdentitiesTable.userId, users));
      await db.delete(qtoneUsersTable).where(inArray(qtoneUsersTable.clerkUserId, users));
    }
    if (challenges.length) await db.delete(qtoneAuthChallengesTable).where(inArray(qtoneAuthChallengesTable.id, challenges));
    await pool.end();
  }
});
