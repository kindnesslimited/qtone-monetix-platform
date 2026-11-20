import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  db,
  pool,
  qtoneAuthChallengesTable,
  qtoneCreatorIdentitiesTable,
  qtoneCreatorSessionsTable,
  qtoneCreatorsTable,
  qtoneUsersTable,
} from "@workspace/db";

const CODE = "381604"; // Synthetic test code; no email is sent.
const token = randomUUID().replaceAll("-", "");
const email = `qtone-profile-${token}@example.test`;
const challengeId = randomUUID();
const baseUrl = process.env.REPLIT_DEV_DOMAIN
  ? `https://${process.env.REPLIT_DEV_DOMAIN}/api`
  : "http://localhost:80/api";
const hash = (value: string) =>
  createHmac("sha256", process.env.SESSION_SECRET!).update(value).digest("hex");

async function request(path: string, method: string, body?: unknown, cookie?: string) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function run() {
  assert.ok(process.env.SESSION_SECRET, "Session security must be configured");
  await db.insert(qtoneAuthChallengesTable).values({
    id: challengeId,
    method: "email",
    identifier: email,
    identifierHash: hash(`email:${email}`),
    codeHash: hash(`qtone-otp:${challengeId}:${CODE}`),
    status: "awaiting_otp",
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });

  let testUserId: string | undefined;
  try {
    assert.equal((await request("/qtone/me/creator-profile", "GET")).status, 401);

    const verified = await request("/qtone/auth/verify", "POST", { challengeId, code: CODE });
    assert.equal(verified.status, 200);
    const sessionCookie = verified.headers.get("set-cookie");
    assert.ok(sessionCookie, "Successful email OTP should establish a session");
    const cookie = sessionCookie.split(";")[0];
    const user = await verified.json() as { role: string; creatorProfile: unknown; countryCode: string | null };
    assert.equal(user.role, "viewer");
    assert.equal(user.creatorProfile, null);
    assert.equal(user.countryCode, null);

    const badHandle = await request("/qtone/me/creator-profile", "PUT", {
      handle: "snapchat.com/add/bruce-melodie",
      displayName: "Bruce Melodie",
      bio: "Here on behalf of Kigali/Rwanda.",
      countryCode: "RW",
      primaryCategory: "Music",
      socialLinks: [],
    }, cookie);
    assert.equal(badHandle.status, 400);
    assert.match((await badHandle.json()).error, /handle.*letters.*numbers.*underscores/i);

    const badCountry = await request("/qtone/me/creator-profile", "PUT", {
      handle: "brucemelodie",
      displayName: "Bruce Melodie",
      bio: "Here on behalf of Kigali/Rwanda.",
      countryCode: "1",
      primaryCategory: "Music",
      socialLinks: [],
    }, cookie);
    assert.equal(badCountry.status, 400);
    assert.match((await badCountry.json()).error, /two-letter country code/i);

    const created = await request("/qtone/me/creator-profile", "PUT", {
      handle: "brucemelodie",
      displayName: "Bruce Melodie",
      bio: "Here on behalf of Kigali/Rwanda.",
      countryCode: "RW",
      primaryCategory: "Music",
      socialLinks: [
        { platform: "youtube", url: "https://www.youtube.com/@BruceMelodie" },
        { platform: "tiktok", url: "https://www.tiktok.com/@brucemelodie" },
      ],
    }, cookie);
    assert.equal(created.status, 200);
    const profile = await created.json() as { handle: string; countryCode: string; status: string };
    assert.equal(profile.handle, "brucemelodie");
    assert.equal(profile.countryCode, "RW");
    assert.equal(profile.status, "active");

    const dashboard = await request("/qtone/me/dashboard", "GET", undefined, cookie);
    assert.equal(dashboard.status, 200);
    const adminRecords = await request("/qtone/admin/creator-invitations", "GET", undefined, cookie);
    assert.equal(adminRecords.status, 401);
    const discovery = await request("/qtone/discovery", "GET");
    assert.equal(discovery.status, 200);
    const publicData = await discovery.json() as { creators: Array<{ handle: string }> };
    assert.equal(publicData.creators.some((creator) => creator.handle === "brucemelodie"), true);

    console.log("PASS anonymous profile access is blocked");
    console.log("PASS email OTP signs in a new viewer");
    console.log("PASS URL-like handles and phone dialing codes return clear validation errors");
    console.log("PASS valid profile saves as active without administrator approval");
    console.log("PASS newly verified creators can access studio tools");
    console.log("PASS active creator profiles appear in public discovery");
  } finally {
    const [identity] = await db.select().from(qtoneCreatorIdentitiesTable)
      .where(and(
        eq(qtoneCreatorIdentitiesTable.method, "email"),
        eq(qtoneCreatorIdentitiesTable.identityHash, hash(`email:${email}`)),
      )).limit(1);
    testUserId = identity?.userId;
    if (testUserId) {
      await db.delete(qtoneCreatorSessionsTable).where(eq(qtoneCreatorSessionsTable.userId, testUserId));
      await db.delete(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.userId, testUserId));
      await db.delete(qtoneUsersTable).where(eq(qtoneUsersTable.clerkUserId, testUserId));
      await db.delete(qtoneCreatorIdentitiesTable).where(eq(qtoneCreatorIdentitiesTable.id, identity.id));
    }
    await db.delete(qtoneAuthChallengesTable).where(eq(qtoneAuthChallengesTable.id, challengeId));
    await pool.end();
  }
}

run().catch((error) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : "Creator profile test failed");
  process.exitCode = 1;
});
