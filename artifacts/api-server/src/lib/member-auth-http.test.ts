import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomInt, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db, pool, qtoneAuthChallengesTable as challenges } from "@workspace/db";
import { GetQtoneCurrentUserResponse, GetMemberDashboardResponse } from "@workspace/api-zod";

// Development-only verification fixtures. This never sends email/SMS or starts a payment.
const run = process.env.RUN_API_AUTH_TESTS === "1" && !!process.env.REPLIT_DEV_DOMAIN && !process.env.REPLIT_DEPLOYMENT;
const fixtureIds: string[] = [], userIds: string[] = [];
const origin = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const hmac = (text: string) => createHmac("sha256", process.env.SESSION_SECRET!).update(text).digest("hex");
async function fixture(expired = false) {
  const id = randomUUID(), code = String(randomInt(100000, 999999));
  const email = `member-auth-test-${randomUUID()}@example.invalid`;
  fixtureIds.push(id);
  await db.insert(challenges).values({ id, method: "email", identifier: email,
    identifierHash: hmac(`email:${email}`), codeHash: hmac(`qtone-otp:${id}:${code}`), status: "awaiting_otp",
    expiresAt: new Date(Date.now() + (expired ? -60_000 : 600_000)) });
  return { id, code };
}
const request = (path: string, options: RequestInit = {}) => fetch(`${origin}/api/qtone/${path}`, {
  ...options, headers: { Origin: origin,
    Referer: `${origin}/qtone/${path.includes("platform=monetix") ? "?platform=monetix" : ""}`,
    "Content-Type": "application/json", ...options.headers },
});
const verify = (f: { id: string; code: string }, query = "") => request(`auth/verify${query}`, {
  method: "POST", body: JSON.stringify({ challengeId: f.id, code: f.code }),
});

test("real API: code validation, immediate session, dashboard, profile and logout in both markets", { skip: !run }, async () => {
  for (const market of ["qtone", "monetix"]) {
    const f = await fixture(), query = market === "monetix" ? "?platform=monetix" : "";
    const bad = await verify({ ...f, code: "000000" }, query);
    assert.equal(bad.status, 400);
    const response = await verify(f, query);
    const raw = await response.json();
    assert.equal(response.status, 200, JSON.stringify(raw));
    const me = GetQtoneCurrentUserResponse.parse(raw);
    if (me.memberId) userIds.push(me.memberId);
    assert.equal(me.signedIn, true);
    assert.equal(me.role, "viewer");
    assert.equal(me.phoneRequired, false);
    assert.equal(me.accessExpiresAt, null);
    assert.equal((await verify(f, query)).status, 400, "a consumed OTP cannot be reused");
    const cookie = response.headers.getSetCookie().map(v => v.split(";")[0]).join("; ");
    assert.ok(cookie.includes("qtone_creator_session="));
    const dash = await request(`member/dashboard${query}`, { headers: { Cookie: cookie } });
    const dashRaw = await dash.json();
    assert.equal(dash.status, 200, JSON.stringify(dashRaw));
    const dashboard = GetMemberDashboardResponse.parse(dashRaw);
    assert.equal(dashboard.market, market);
    assert.equal(dashboard.totalTransactions, 0);
    assert.equal(dashboard.creatorHandle, null);
    assert.equal(dashboard.activeSessions, 1);
    const profile = await request(`member/profile${query}`, { headers: { Cookie: cookie } });
    assert.equal(profile.status, 200, await profile.text());
    const profileSave = await request(`member/profile${query}`, { method: "PATCH", headers: { Cookie: cookie },
      body: JSON.stringify({ username: `test_${randomUUID().slice(0, 8)}`, displayName: "", bio: "" }) });
    assert.equal(profileSave.status, 200, await profileSave.text());
    const missingReceipt = await request(`member/receipts/card/${randomUUID()}${query}`, { headers: { Cookie: cookie } });
    assert.equal(missingReceipt.status, 404);
    assert.equal((await request(`auth/logout${query}`, { method: "POST", headers: { Cookie: cookie } })).status, 200);
    assert.equal((await request(`member/dashboard${query}`, { headers: { Cookie: cookie } })).status, 401);
  }
});
test("real API: expired codes, attempt limits, signed-out access and wrong-origin protection", { skip: !run }, async () => {
  assert.equal((await verify(await fixture(true))).status, 400);
  const f = await fixture();
  for (let i = 0; i < 5; i++) {
    const response = await verify({ ...f, code: "000000" });
    assert.equal(response.status, i === 4 ? 429 : 400);
  }
  assert.equal((await verify(f)).status, 400, "correct code must not revive a locked challenge");
  assert.equal((await request("member/dashboard")).status, 401);
  assert.equal((await request("auth/verify", { method: "POST",
    headers: { Origin: "https://not-our-app.example" }, body: JSON.stringify({ challengeId: f.id, code: f.code }) })).status, 403);
});
test.after(async () => {
  for (const userId of userIds) {
    await db.execute(sql`DELETE FROM qtone_admin_audit WHERE actor_id=${userId} AND entity_type='account_security'`);
    await db.execute(sql`DELETE FROM qtone_creator_sessions WHERE user_id=${userId}`);
    await db.execute(sql`DELETE FROM qtone_creator_identities WHERE user_id=${userId}`);
    await db.execute(sql`DELETE FROM qtone_member_profiles WHERE user_id=${userId}`);
    await db.execute(sql`DELETE FROM qtone_users WHERE clerk_user_id=${userId}`);
  }
  for (const id of fixtureIds) await db.execute(sql`DELETE FROM qtone_auth_challenges WHERE id=${id}`);
  await pool.end();
});
