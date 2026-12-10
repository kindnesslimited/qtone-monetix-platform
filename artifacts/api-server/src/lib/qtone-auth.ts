import { clerkClient, getAuth } from "@clerk/express";
import { createHmac } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import {
  db,
  qtoneAuthChallengesTable,
  qtoneCreatorIdentitiesTable,
  qtoneCreatorSessionsTable,
  qtoneCreatorsTable,
  qtoneUsersTable,
  radioOwnerApplicationsTable,
} from "@workspace/db";
import { readCookie } from "./paid-radio";
import { isCountryInPlatformMarket, resolvePlatformMarket } from "./platform-market";
import { isQtoneAccountRemoved } from "./qtone-account-controls";

const sessionUserIds = new WeakMap<Request, string>();
const adminCache = new Map<string, { allowed: boolean; expiresAt: number }>();
const CREATOR_SESSION_COOKIE = "qtone_creator_session";

export async function ensureQtoneUser(userId: string): Promise<void> {
  await db.insert(qtoneUsersTable)
    .values({ clerkUserId: userId, role: "viewer" })
    .onConflictDoNothing({ target: qtoneUsersTable.clerkUserId });
}

export async function getQtoneCreatorForUser(userId: string) {
  let [creator] = await db.select().from(qtoneCreatorsTable)
    .where(eq(qtoneCreatorsTable.userId, userId))
    .limit(1);
  if (!creator) {
    // Add a creator identity for an existing approved broadcaster only after
    // verifying their email. Never invent identities or move station ownership.
    const email = await getVerifiedQtoneEmail(userId);
    if (email) {
      const [application] = await db.select().from(radioOwnerApplicationsTable)
        .where(and(
          eq(radioOwnerApplicationsTable.email, email),
          eq(radioOwnerApplicationsTable.status, "approved"),
        )).orderBy(desc(radioOwnerApplicationsTable.createdAt)).limit(1);
      if (application) {
        const storedCountry = application.country.trim();
        const aliases: Record<string, string> = {
          rwanda: "RW", tanzania: "TZ", "united republic of tanzania": "TZ",
          kenya: "KE", uganda: "UG", burundi: "BI",
          "democratic republic of the congo": "CD", congo: "CG",
        };
        const countryCode = /^[A-Za-z]{2}$/.test(storedCountry)
          ? storedCountry.toUpperCase() : aliases[storedCountry.toLowerCase()];
        if (countryCode) {
          const slug = application.stationName.toLowerCase()
            .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 35) || "broadcaster";
          let website: string | null = null;
          try {
            const parsed = new URL(application.website ?? "");
            if (parsed.protocol === "https:" || parsed.protocol === "http:") website = parsed.href;
          } catch { /* A legacy invalid website must not prevent account linking. */ }
          await db.transaction(async tx => {
            // Claim only a reserved public station profile, and only after the
            // existing verified-email/approved-owner match above.
            const claimed = application.stationSlug ? await tx.update(qtoneCreatorsTable)
              .set({ userId })
              .where(eq(qtoneCreatorsTable.userId, `monetix:broadcaster:${application.stationSlug}`))
              .returning({ id: qtoneCreatorsTable.id }) : [];
            if (!claimed.length) await tx.insert(qtoneCreatorsTable).values({
              userId, handle: `${slug}_${application.id.replaceAll("-", "").slice(0, 10)}`,
              displayName: application.stationName, countryCode,
              primaryCategory: application.mediaType === "both" ? "Radio & TV" : application.mediaType === "tv" ? "TV" : "Radio",
              bio: application.message ?? "",
              socialLinks: website ? [{ platform: "website", url: website }] : [],
              status: "active",
            }).onConflictDoNothing();
            await tx.insert(qtoneUsersTable).values({ clerkUserId: userId, role: "creator", countryCode })
              .onConflictDoUpdate({ target: qtoneUsersTable.clerkUserId, set: { role: "creator" } });
          });
          [creator] = await db.select().from(qtoneCreatorsTable)
            .where(eq(qtoneCreatorsTable.userId, userId)).limit(1);
        }
      }
    }
  }
  // Email-authenticated creators should not be held behind manual approval.
  // Preserve suspension and permanent-block decisions; only lift the legacy
  // pending state when the account owner has authenticated.
  if (creator?.status === "pending_approval") {
    const [activated] = await db.update(qtoneCreatorsTable)
      .set({ status: "active", updatedAt: new Date() })
      .where(and(
        eq(qtoneCreatorsTable.id, creator.id),
        eq(qtoneCreatorsTable.status, "pending_approval"),
      ))
      .returning();
    if (activated) {
      creator = activated;
    } else {
      [creator] = await db.select().from(qtoneCreatorsTable)
        .where(eq(qtoneCreatorsTable.userId, userId))
        .limit(1);
    }
  }
  return creator;
}

export async function getVerifiedQtoneEmail(userId: string): Promise<string | null> {
  if (userId.startsWith("user_")) {
    const user = await clerkClient.users.getUser(userId);
    if (user.banned) return null;
    const address = user.emailAddresses.find(email =>
      email.id === user.primaryEmailAddressId && email.verification?.status === "verified");
    if (address) return address.emailAddress.trim().toLowerCase();
  }
  const identities = await db.select({ identityHash: qtoneCreatorIdentitiesTable.identityHash })
    .from(qtoneCreatorIdentitiesTable)
    .where(and(
      eq(qtoneCreatorIdentitiesTable.userId, userId),
      eq(qtoneCreatorIdentitiesTable.method, "email"),
    ))
    .orderBy(desc(qtoneCreatorIdentitiesTable.verifiedAt))
    .limit(3);
  for (const identity of identities) {
    const [challenge] = await db.select({ identifier: qtoneAuthChallengesTable.identifier })
      .from(qtoneAuthChallengesTable)
      .where(and(
        eq(qtoneAuthChallengesTable.method, "email"),
        eq(qtoneAuthChallengesTable.identifierHash, identity.identityHash),
        eq(qtoneAuthChallengesTable.status, "verified"),
      ))
      .orderBy(desc(qtoneAuthChallengesTable.createdAt))
      .limit(1);
    const email = challenge?.identifier.trim().toLowerCase();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email;
  }
  return null;
}

// Preview proxies may rewrite SameSite attributes for iframe compatibility.
// Never rely on the cookie's SameSite value as the only cross-site protection.
export function isQtoneSameOriginRequest(req: Request): boolean {
  const site = req.get("sec-fetch-site");
  if (site === "same-origin") return true;
  if (site && site !== "none") return false;
  const origin = req.get("origin");
  if (!origin) return true; // Non-browser API clients must still possess the session token.
  try {
    return new URL(origin).host === req.get("host");
  } catch {
    return false;
  }
}

export async function getQtoneUserId(req: Request): Promise<string | undefined> {
  const clerkUserId = getAuth(req).userId;
  if (clerkUserId) return await isQtoneAccountRemoved(clerkUserId) ? undefined : clerkUserId;
  const cachedUserId = sessionUserIds.get(req);
  if (cachedUserId) return await isQtoneAccountRemoved(cachedUserId) ? undefined : cachedUserId;
  const session = await getQtoneCreatorSession(req);
  if (!session) return undefined;
  sessionUserIds.set(req, session.userId);
  return session.userId;
}

export async function getQtoneCreatorSession(req: Request) {
  if (!isQtoneSameOriginRequest(req)) return undefined;
  const token = readCookie(req.headers.cookie, CREATOR_SESSION_COOKIE);
  if (!token || !process.env.SESSION_SECRET) return undefined;
  const tokenHash = createHmac("sha256", process.env.SESSION_SECRET)
    .update(`qtone-creator-session:${token}`)
    .digest("hex");
  const [session] = await db.select().from(qtoneCreatorSessionsTable)
    .where(and(
      eq(qtoneCreatorSessionsTable.sessionTokenHash, tokenHash),
      isNull(qtoneCreatorSessionsTable.revokedAt),
      gt(qtoneCreatorSessionsTable.expiresAt, new Date()),
    ))
    .limit(1);
  return session && !await isQtoneAccountRemoved(session.userId) ? session : undefined;
}

export async function isQtoneAdmin(req: Request): Promise<boolean> {
  const market = resolvePlatformMarket(req);
  const configured = market === "monetix"
    ? process.env.MONETIX_ADMIN_EMAILS ?? ""
    : process.env.QTONE_ADMIN_EMAILS ?? "";
  const allowedEmails = new Set(
    configured.split(",").map((email) => email.trim().toLowerCase()).filter(Boolean),
  );
  if (allowedEmails.size === 0) return false;

  const clerkUserId = getAuth(req).userId;
  if (clerkUserId) {
    const clerkKey = `clerk:${clerkUserId}:${configured}`;
    const cached = adminCache.get(clerkKey);
    if (cached && cached.expiresAt > Date.now() && cached.allowed) return true;
    const user = await clerkClient.users.getUser(clerkUserId);
    const clerkAllowed = !user.banned && user.emailAddresses.some(
      (email) => email.verification?.status === "verified" &&
        allowedEmails.has(email.emailAddress.toLowerCase()),
    );
    if (adminCache.size > 1000) adminCache.clear();
    adminCache.set(clerkKey, { allowed: clerkAllowed, expiresAt: Date.now() + 30_000 });
    if (clerkAllowed) return true;
  }

  const creatorSession = await getQtoneCreatorSession(req);
  if (!creatorSession) return false;
  return isQtoneOtpAdminUser(creatorSession.userId, market);
}

/** Internal use only: userId must come from a verified OTP or authenticated session. */
export async function isQtoneOtpAdminUser(userId: string, market: "qtone" | "monetix"): Promise<boolean> {
  const configured = market === "monetix" ? process.env.MONETIX_ADMIN_EMAILS ?? "" : process.env.QTONE_ADMIN_EMAILS ?? "";
  const allowedEmails = new Set(configured.split(",").map(email => email.trim().toLowerCase()).filter(Boolean));
  if (!allowedEmails.size) return false;
  const otpKey = `email:${userId}:${configured}`;
  const cachedOtp = adminCache.get(otpKey);
  if (cachedOtp && cachedOtp.expiresAt > Date.now()) return cachedOtp.allowed;

  const secret = process.env.SESSION_SECRET;
  if (!secret) return false;
  const identityHashes = [...allowedEmails].map((email) =>
    createHmac("sha256", secret).update(`email:${email}`).digest("hex"));
  const [identity] = await db.select({ userId: qtoneCreatorIdentitiesTable.userId })
    .from(qtoneCreatorIdentitiesTable)
    .where(and(
      eq(qtoneCreatorIdentitiesTable.userId, userId),
      eq(qtoneCreatorIdentitiesTable.method, "email"),
      inArray(qtoneCreatorIdentitiesTable.identityHash, identityHashes),
    ))
    .limit(1);
  const otpAllowed = Boolean(identity);
  if (adminCache.size > 1000) adminCache.clear();
  adminCache.set(otpKey, { allowed: otpAllowed, expiresAt: Date.now() + 30_000 });
  return otpAllowed;
}

export const requireQtoneAuth: RequestHandler = async (req, res, next) => {
  try {
    const userId = await getQtoneUserId(req);
    if (!userId) {
      res.status(401).json({ error: "Sign in to access this QTONE feature." });
      return;
    }
    next();
  } catch (error) {
    req.log.error({ err: error }, "Unable to verify QTONE sign-in");
    res.status(503).json({ error: "QTONE sign-in could not be verified. Please retry." });
  }
};

export const requireQtoneCreator: RequestHandler = async (req, res, next) => {
  const userId = await getQtoneUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Sign in to access the creator workspace." });
    return;
  }
  try {
    const creator = await getQtoneCreatorForUser(userId);
    if (!creator || creator.status !== "active") {
      res.status(403).json({ error: "An active QTONE creator profile is required." });
      return;
    }
    if (!isCountryInPlatformMarket(resolvePlatformMarket(req), creator.countryCode) &&
      !await isQtoneAdmin(req)) {
      res.status(403).json({
        error: resolvePlatformMarket(req) === "qtone"
          ? "QTONE is for Rwanda. Open Monetix to manage this creator profile."
          : "Monetix serves creators outside Rwanda. Open QTONE for this profile.",
      });
      return;
    }
    res.locals.qtoneCreator = creator;
    next();
  } catch (error) {
    req.log.error({ err: error }, "Unable to verify QTONE creator access");
    res.status(503).json({ error: "Creator access could not be verified. Please retry." });
  }
};

export const requireQtoneAdmin: RequestHandler = async (req, res, next) => {
  try {
    if (!await getQtoneUserId(req)) {
      res.status(401).json({ error: "Sign in to administer QTONE." });
      return;
    }
    if (!await isQtoneAdmin(req)) {
      res.status(403).json({ error: "This account does not have QTONE administrator access." });
      return;
    }
    // Only the country-scoped creator management endpoints are shared so far.
    // Do not let Monetix mutate Rwanda's financial rules or view its ledgers.
    const scopedCreatorAudit = req.method === "GET" && req.path === "/qtone/admin/audit" && req.query.entityType === "creator";
    if (resolvePlatformMarket(req) === "monetix" && !scopedCreatorAudit &&
      !/^\/qtone\/admin\/(?:dashboard|content-views|ayrshare(?:\/metrics|\/[0-9a-f-]{36})?|creators(?:\/[^/]+)?|content(?:\/[^/]+)?)$/.test(req.path)) {
      res.status(409).json({
        error: "Separate Monetix financial management is not configured yet. Use the existing Monetix payment reports; Rwanda QTONE financial records remain protected.",
      });
      return;
    }
    next();
  } catch (error) {
    req.log.error({ err: error }, "Unable to verify QTONE administrator access");
    res.status(503).json({ error: "Administrator access could not be verified. Please retry." });
  }
};
