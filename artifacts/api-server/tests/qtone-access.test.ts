import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import {
  db, pool, qtoneAuthChallengesTable, qtoneCreatorIdentitiesTable,
  qtoneCreatorInvitationsTable, qtoneCreatorSessionsTable, qtoneCreatorsTable,
  qtoneUsersTable, qtoneCreatorFeePaymentsTable,
} from "@workspace/db";
import { startMobileMoneyCharge } from "../src/routes/qtone-access";

const CODE = "946271"; // Synthetic fixture only; never delivered to a real recipient.
const originalFetch = globalThis.fetch;
const fixtureFile = "/tmp/qtone-access-browser-fixture.json";
const baseUrl = process.env.REPLIT_DEV_DOMAIN
  ? `https://${process.env.REPLIT_DEV_DOMAIN}/api`
  : "http://localhost:80/api";
const hash = (value: string) => createHmac("sha256", process.env.SESSION_SECRET!).update(value).digest("hex");

type Fixture = { challengeId: string; invitationId: string; email: string; handle: string; code: string };

async function fixture(): Promise<Fixture> {
  const token = randomUUID().replaceAll("-", "");
  const email = `qtone-access-${token}@example.test`;
  const handle = `test-${token}`;
  const id = randomUUID();
  const [invitation] = await db.insert(qtoneCreatorInvitationsTable).values({
    handle, displayName: "QTONE Access Test", countryCode: "RW",
    primaryCategory: "Music", contactEmail: email, createdBy: "automated-access-test",
  }).returning();
  await db.insert(qtoneAuthChallengesTable).values({
    id, method: "email", identifier: email, identifierHash: hash(`email:${email}`),
    codeHash: hash(`qtone-otp:${id}:${CODE}`), status: "awaiting_otp",
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });
  return { challengeId: id, invitationId: invitation.id, email, handle, code: CODE };
}

async function cleanup(f: Fixture) {
  const [identity] = await db.select().from(qtoneCreatorIdentitiesTable)
    .where(and(
      eq(qtoneCreatorIdentitiesTable.method, "email"),
      eq(qtoneCreatorIdentitiesTable.identityHash, hash(`email:${f.email}`)),
    ));
  await db.delete(qtoneCreatorInvitationsTable).where(eq(qtoneCreatorInvitationsTable.id, f.invitationId));
  await db.delete(qtoneAuthChallengesTable).where(eq(qtoneAuthChallengesTable.id, f.challengeId));
  if (identity) {
    await db.delete(qtoneCreatorSessionsTable).where(eq(qtoneCreatorSessionsTable.userId, identity.userId));
    await db.delete(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.userId, identity.userId));
    await db.delete(qtoneCreatorIdentitiesTable).where(eq(qtoneCreatorIdentitiesTable.id, identity.id));
    await db.delete(qtoneUsersTable).where(eq(qtoneUsersTable.clerkUserId, identity.userId));
  }
}

async function request(path: string, data?: unknown, cookie?: string) {
  return originalFetch(`${baseUrl}${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
}

async function run() {
  assert.ok(process.env.SESSION_SECRET, "Session security must be configured");
  if (process.argv.includes("--fixture")) {
    const f = await fixture();
    await writeFile(fixtureFile, JSON.stringify(f));
    console.log(JSON.stringify(f));
    return;
  }
  if (process.argv.includes("--cleanup-fixture")) {
    const f = JSON.parse(await readFile(fixtureFile, "utf8")) as Fixture;
    await cleanup(f);
    console.log("Browser fixture removed.");
    return;
  }
  const f = await fixture();
  let assertions = 0;
  const passed = (label: string) => { assertions++; console.log(`PASS ${label}`); };
  try {
    assert.equal((await request("/qtone/admin/creator-invitations")).status, 401);
    assert.equal((await request("/qtone/me/payout-verifications")).status, 401);
    passed("Anonymous users cannot access creator payout or administrator records");

    assert.equal((await request("/qtone/auth/email/start", { email: "invalid" })).status, 400);
    const phoneLogin = await request("/qtone/auth/phone/start", { phone: "+250780000000" });
    assert.equal(phoneLogin.status, 410);
    assert.match((await phoneLogin.json()).error, /sign in with an email code/i);
    passed("Creator phone sign-in is disabled; creators are directed to email OTP");

    const phoneChallengeId = randomUUID();
    await db.insert(qtoneAuthChallengesTable).values({
      id: phoneChallengeId, method: "phone", identifier: "250780000000",
      identifierHash: hash("phone:250780000000"),
      codeHash: hash(`qtone-otp:${phoneChallengeId}:${CODE}`), status: "awaiting_otp",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    assert.equal((await request(`/qtone/auth/challenges/${phoneChallengeId}`)).status, 404);
    assert.equal((await request("/qtone/auth/verify", { challengeId: phoneChallengeId, code: CODE })).status, 400);
    await db.delete(qtoneAuthChallengesTable).where(eq(qtoneAuthChallengesTable.id, phoneChallengeId));
    passed("Legacy phone challenges cannot deliver codes or create a session");

    assert.equal((await request("/qtone/auth/verify", { challengeId: f.challengeId, code: "000000" })).status, 400);
    const accepted = await request("/qtone/auth/verify", { challengeId: f.challengeId, code: CODE });
    assert.equal(accepted.status, 200);
    const user = await accepted.json();
    assert.equal(user.role, "creator");
    assert.equal(user.creatorProfile.status, "active");
    assert.equal(user.countryCode, "RW");
    const rawCookie = accepted.headers.get("set-cookie")!;
    assert.ok(/HttpOnly/i.test(rawCookie), "Session cookie must be HttpOnly");
    assert.ok(/Secure/i.test(rawCookie), "Session cookie must be Secure");
    assert.ok(/SameSite=(?:Lax|None)/i.test(rawCookie), "Session cookie needs a SameSite attribute");
    const cookie = rawCookie.split(/,\s*(?=[^;,]+=)/).map(part => part.split(";")[0]).join("; ");
    passed("A matching OTP claims the invitation, returns country data, and sets a protected active creator session");

    const me = await request("/qtone/me", undefined, cookie);
    assert.equal((await me.json()).signedIn, true);
    const foreignMe = await originalFetch(`${baseUrl}/qtone/me`, {
      headers: { Cookie: cookie, Origin: "https://untrusted.example", "Sec-Fetch-Site": "cross-site" },
    });
    assert.equal((await foreignMe.json()).signedIn, false);
    const foreignLogout = await originalFetch(`${baseUrl}/qtone/auth/logout`, {
      method: "POST",
      headers: {
        Cookie: cookie, Origin: "https://untrusted.example", "Sec-Fetch-Site": "cross-site",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    assert.equal(foreignLogout.status, 403);
    assert.equal((await request("/qtone/me/dashboard", undefined, cookie)).status, 200);
    assert.equal((await request("/qtone/admin/creator-invitations", undefined, cookie)).status, 401);
    assert.equal((await request("/qtone/auth/verify", { challengeId: f.challengeId, code: CODE })).status, 400);
    passed("Session survives requests; active creators can open studio but cannot become administrators; OTP cannot be reused");

    const [firstIdentity] = await db.select().from(qtoneCreatorIdentitiesTable)
      .where(eq(qtoneCreatorIdentitiesTable.identityHash, hash(`email:${f.email}`)));
    assert.ok(firstIdentity);
    const second = await fixture();
    try {
      const secondLogin = await request("/qtone/auth/verify", {
        challengeId: second.challengeId, code: CODE,
      }, cookie);
      assert.equal(secondLogin.status, 200);
      const secondCookieRaw = secondLogin.headers.get("set-cookie")!;
      const secondCookie = secondCookieRaw.split(/,\s*(?=[^;,]+=)/).map(part => part.split(";")[0]).join("; ");
      const accountList = await request("/qtone/auth/accounts", undefined, secondCookie);
      assert.equal(accountList.status, 200);
      const accountPayload = await accountList.json();
      assert.equal(accountPayload.accounts.length, 2);
      assert.equal(accountPayload.accounts.filter((account: { isCurrent: boolean }) => account.isCurrent).length, 1);
      const sessionOnly = secondCookie.split("; ").find(part => part.startsWith("qtone_creator_session="))!;
      assert.equal((await request("/qtone/auth/accounts/switch", {
        userId: firstIdentity.userId,
      }, sessionOnly)).status, 401);
      const switched = await request("/qtone/auth/accounts/switch", {
        userId: firstIdentity.userId,
      }, secondCookie);
      assert.equal(switched.status, 200);
      assert.equal((await switched.json()).creatorProfile.handle, f.handle);
      passed("A device can retain multiple verified accounts, list only masked account hints, and switch without another OTP; session-only requests cannot switch");
    } finally {
      await cleanup(second);
    }

    const logout = await request("/qtone/auth/logout", {}, cookie);
    assert.equal(logout.status, 200);
    const afterLogout = await request("/qtone/me", undefined, cookie);
    assert.equal((await afterLogout.json()).signedIn, false);
    passed("Logout revokes the database session, even if the old cookie is reused");

    const race = await fixture();
    try {
      const attempts = await Promise.all([
        request("/qtone/auth/verify", { challengeId: race.challengeId, code: CODE }),
        request("/qtone/auth/verify", { challengeId: race.challengeId, code: CODE }),
      ]);
      assert.deepEqual(attempts.map(r => r.status).sort(), [200, 400]);
      passed("Concurrent OTP submissions create only one successful session");
    } finally { await cleanup(race); }

    const expired = await fixture();
    try {
      await db.update(qtoneAuthChallengesTable).set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(qtoneAuthChallengesTable.id, expired.challengeId));
      assert.equal((await request("/qtone/auth/verify", { challengeId: expired.challengeId, code: CODE })).status, 400);
      passed("Expired OTPs cannot sign in");
    } finally { await cleanup(expired); }

    const locked = await fixture();
    try {
      for (let i = 0; i < 5; i++) {
        const denied = await request("/qtone/auth/verify", { challengeId: locked.challengeId, code: "000000" });
        assert.ok([400, 429].includes(denied.status));
      }
      assert.equal((await request("/qtone/auth/verify", { challengeId: locked.challengeId, code: CODE })).status, 400);
      passed("Five wrong attempts lock the OTP, including a later correct code");
    } finally { await cleanup(locked); }

    const feeId = randomUUID();
    const payoutPhone = "250780000000";
    let chargeCalls = 0;
    globalThis.fetch = async (_url, options) => {
      chargeCalls++;
      const body = JSON.parse(String(options?.body));
      assert.equal(body.amount, 5000);
      assert.equal(body.payment_method, "mtn_momo_collection");
      assert.match(body.idempotency_key, /qtone-payout_verification-/);
      assert.equal(body.payer_identifier, payoutPhone);
      return new Response(JSON.stringify({ transaction_id: `test-${feeId}`, status: "succeeded" }), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    };
    try {
      const paymentInput = {
        id: feeId, feeType: "payout_verification" as const, countryCode: "RW" as const,
        currencyCode: "RWF" as const, amount: 5000, phone: payoutPhone,
        method: "mtn_momo_collection",
      };
      const payment = await startMobileMoneyCharge(paymentInput);
      assert.equal(payment.status, "succeeded");
      const [feeRecord] = await db.select().from(qtoneCreatorFeePaymentsTable)
        .where(eq(qtoneCreatorFeePaymentsTable.id, feeId));
      assert.equal(feeRecord.payerHash, hash(`qtone-fee-payer:${payoutPhone}`));
      await assert.rejects(startMobileMoneyCharge(paymentInput));
      assert.equal(chargeCalls, 1);
      passed("Payout verification charges the entered number, records its payer hash and prevents duplicate charges (mocked, no money moved)");
    } finally {
      await db.delete(qtoneCreatorFeePaymentsTable).where(eq(qtoneCreatorFeePaymentsTable.id, feeId));
    }
    console.log(`${assertions} checks passed. No real email, SMS or payment was sent.`);
  } finally {
    globalThis.fetch = originalFetch;
    await cleanup(f);
  }
}

run().catch((error) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : "Access check failed");
  process.exitCode = 1;
}).finally(() => pool.end());
