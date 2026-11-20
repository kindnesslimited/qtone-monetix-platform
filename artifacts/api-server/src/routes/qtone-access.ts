import { beSoftCollectionAvailable, beSoftRejectedBeforeCharge, collectionDestination, readBeSoftCollection, submitBeSoftCollection } from "../lib/besoft-collections";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { and, count, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import { Router, type IRouter, type Request } from "express";
import {
  CreateQtoneCreatorInvitationBody,
  CreateQtoneCreatorInvitationResponse,
  GetQtoneCreatorFeeRulesResponse,
  GetQtoneCurrentUserResponse,
  ListQtoneAuthAccountsResponse,
  SwitchQtoneAuthAccountBody,
  GetQtoneOtpChallengeParams,
  GetQtoneOtpChallengeResponse,
  GetQtonePayoutVerificationParams,
  GetQtonePayoutVerificationResponse,
  ListQtoneCreatorFeePaymentsResponse,
  ListQtoneCreatorInvitationsResponse,
  ListQtoneMyPayoutVerificationsResponse,
  CompleteQtoneMemberProfilePhotoUploadParams,
  CompleteQtoneMemberProfilePhotoUploadResponse,
  RequestQtoneMemberProfilePhotoUploadBody,
  RequestQtoneMemberProfilePhotoUploadResponse,
  StartQtoneEmailLoginBody,
  StartQtoneEmailLoginResponse,
  StartQtonePayoutVerificationBody,
  StartQtonePayoutVerificationResponse,
  UpdateQtoneCreatorInvitationBody,
  UpdateQtoneCreatorInvitationParams,
  UpdateQtoneCreatorInvitationResponse,
  VerifyQtoneLoginCodeBody,
  VerifyQtoneLoginCodeResponse,
} from "@workspace/api-zod";
import {
  db,
  qtoneAuthChallengesTable,
  qtoneCreatorFeePaymentsTable,
  qtoneCreatorIdentitiesTable,
  qtoneCreatorInvitationsTable,
  qtoneCreatorPayoutVerificationsTable,
  qtoneCreatorSessionsTable,
  qtoneCreatorsTable,
  qtoneUsersTable,
  qtoneUtilityOrdersTable,
  qtoneAdminAuditTable,
  qtoneMediaAssetsTable,
} from "@workspace/db";
import {
  createMonetixPhoneChallenge,
  createQtonePhoneChallenge,
  normalizeMemberPhone,
  normalizeMonetixPhone,
} from "../lib/qtone-phone-onboarding";
import { setQtonePaidAccessCookie } from "../lib/qtone-membership";
import { activeCreatorPageAccessExpiresAt } from "../lib/creator-page-access";
import { hasVerifiedMemberPhone, isQtoneAccountRemoved } from "../lib/qtone-account-controls";
import { qtoneMemberProfilesTable } from "@workspace/db";
import { UpdateQtoneMemberProfileBody } from "@workspace/api-zod";
import { smsConfigurationFor } from "../lib/qtone-sms-routing";
import { readQtoneOtpSettings, readQtoneSmsSender } from "../lib/qtone-receipt-sms";
import { readMonetixWhatsAppProvider } from "../lib/monetix-whatsapp-cloud";
import { isValidQtoneEmailOtpCopy, renderQtoneEmailOtpMessage } from "../lib/qtone-otp-message";
import { ne } from "drizzle-orm";
import { isCountryInPlatformMarket, resolvePlatformMarket } from "../lib/platform-market";
import { getBeSoftConnection } from "../lib/besoft";
import { QtoneObjectNotFoundError, QtoneObjectStorage } from "../lib/qtone-object-storage";
import { sendQtoneEmailOtp } from "../lib/email-notifications";
import { findTransactionId, readCookie } from "../lib/paid-radio";
import {
  getQtoneCreatorForUser,
  getQtoneCreatorSession,
  getQtoneUserId,
  getVerifiedQtoneEmail,
  isQtoneAdmin,
  isQtoneOtpAdminUser,
  isQtoneSameOriginRequest,
  requireQtoneAdmin,
  requireQtoneCreator,
} from "../lib/qtone-auth";
import { toQtoneCreatorProfile } from "../lib/qtone-mappers";
import { qtonePhoneLoginPolicy } from "../lib/qtone-login-policy";
import {
  getQtonePayoutFeeRule,
  listQtonePayoutFeeRules,
  majorAmountFromPayoutFee,
} from "../lib/qtone-payout-fees";

const router: IRouter = Router();
const memberProfileStorage = new QtoneObjectStorage();
router.use("/qtone/auth", (req, res, next) => {
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open QTONE directly to sign in or sign out." });
    return;
  }
  res.setHeader("Cache-Control", "private, no-store");
  next();
});
const OTP_LIFETIME_MS = 5 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const MAX_CHALLENGES_PER_HOUR = 5;
const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE = "qtone_creator_session";
const DEVICE_COOKIE = "qtone_creator_device";
const DEVICE_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

function appSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("QTONE session security is not configured.");
  return secret;
}

function hmac(value: string): string {
  return createHmac("sha256", appSecret()).update(value).digest("hex");
}

function hashOtp(challengeId: string, code: string): string {
  return hmac(`qtone-otp:${challengeId}:${code}`);
}

function equalHash(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function normalizePhone(value: string): string {
  return value.replace(/\D/g, "");
}

function safeSocialLinks(links: { url: string }[]): boolean {
  return links.every(({ url }) => {
    try {
      const parsed = new URL(url);
      return ["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  });
}

function isValidPhone(countryCode: string, phone: string): boolean {
  if (countryCode === "RW") return /^2507\d{8}$/.test(phone);
  if (countryCode === "TZ") return /^255[67-9]\d{8}$/.test(phone);
  return false;
}

function isValidEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function newCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function phoneHash(phone: string): string {
  return hmac(`qtone-payout-phone:${phone}`);
}

function encryptPhone(phone: string): string {
  const iv = randomBytes(12);
  const key = createHash("sha256").update(appSecret()).digest();
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(phone, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

function decryptPhone(value: string): string {
  const [ivText, tagText, encryptedText] = value.split(".");
  if (!ivText || !tagText || !encryptedText) throw new Error("Invalid encrypted payout number.");
  const key = createHash("sha256").update(appSecret()).digest();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function maskPhone(ciphertext: string): string {
  try {
    const phone = decryptPhone(ciphertext);
    return `•••• ${phone.slice(-4)}`;
  } catch {
    return "••••";
  }
}

function cookieValue(req: Request, name: string): string | null {
  return readCookie(req.headers.cookie, name) ?? null;
}

async function countRecentChallenges(identifierHash: string): Promise<number> {
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const [row] = await db.select({ total: count() })
    .from(qtoneAuthChallengesTable)
    .where(and(
      eq(qtoneAuthChallengesTable.method, "email"),
      eq(qtoneAuthChallengesTable.identifierHash, identifierHash),
      gt(qtoneAuthChallengesTable.createdAt, since),
    ));
  return Number(row?.total ?? 0);
}

async function makeEmailChallenge(email: string, market: "qtone" | "monetix", linkUserId?: string) {
  const identifier = normalizeEmail(email);
  if (!isValidEmail(identifier)) return { error: "Enter a valid email address." as const };
  const identifierHash = hmac(`email:${identifier}`);
  if (await countRecentChallenges(identifierHash) >= MAX_CHALLENGES_PER_HOUR) {
    return { error: "Too many sign-in code requests. Try again later.", rateLimited: true as const };
  }
  const id = randomUUID();
  const code = newCode();
  const expiresAt = new Date(Date.now() + OTP_LIFETIME_MS);
  const otpSettings = market === "qtone" ? await readQtoneOtpSettings() : null;
  const [challenge] = await db.insert(qtoneAuthChallengesTable).values({
    id,
    method: "email",
    identifier,
    identifierHash,
    codeHash: hashOtp(id, code),
    status: "awaiting_otp",
    expiresAt,
    linkUserId,
  }).returning();
  try {
    await sendQtoneEmailOtp(identifier, code, market, otpSettings ? {
      subject: otpSettings.emailSubject,
      message: renderQtoneEmailOtpMessage(otpSettings.emailTemplate, code),
    } : undefined);
  } catch {
    await db.update(qtoneAuthChallengesTable)
      .set({ status: "failed", updatedAt: new Date() })
      .where(eq(qtoneAuthChallengesTable.id, id));
    return { error: "QTONE could not send the email code. Try again later.", unavailable: true as const };
  }
  // A successfully delivered replacement invalidates older codes, not a newer
  // concurrent request, and a delivery failure never invalidates a working code.
  await db.update(qtoneAuthChallengesTable).set({ status: "failed", updatedAt: new Date() })
    .where(and(eq(qtoneAuthChallengesTable.method, "email"),
      eq(qtoneAuthChallengesTable.identifierHash, identifierHash),
      eq(qtoneAuthChallengesTable.status, "awaiting_otp"),
      lt(qtoneAuthChallengesTable.createdAt, challenge.createdAt)));
  return { challenge, expiresAt };
}

export async function startMobileMoneyCharge(input: {
  id: string;
  userId?: string;
  challengeId?: string;
  feeType: "payout_verification";
  countryCode: "RW" | "TZ";
  currencyCode: "RWF" | "TZS";
  amount: number;
  phone: string;
  method: string;
}): Promise<{ transactionId: string | null; status: "pending" | "succeeded" | "failed" }> {
  const idempotencyKey = `qtone-${input.feeType}-${input.id}`;
  if (!await beSoftCollectionAvailable(input.countryCode)) {
    throw new Error("Debit-and-credit checkout is not configured for this country. No payment was started.");
  }
  await collectionDestination(input.countryCode);
  const payerHash = hmac(`qtone-fee-payer:${input.phone}`);
  const [fee] = await db.insert(qtoneCreatorFeePaymentsTable).values({
    id: input.id,
    userId: input.userId ?? null,
    challengeId: input.challengeId ?? null,
    feeType: input.feeType,
    countryCode: input.countryCode,
    currencyCode: input.currencyCode,
    amountMinor: input.amount,
    payerHash,
    paymentMethod: input.method,
    idempotencyKey,
    status: "pending",
  }).returning();
  let response: unknown;
  try {
    response = await submitBeSoftCollection({
      amount: input.amount, currency: input.currencyCode, country: input.countryCode,
      payer: input.phone, key: idempotencyKey,
    });
  } catch (error) {
    if (beSoftRejectedBeforeCharge(error)) {
      await db.update(qtoneCreatorFeePaymentsTable).set({ status: "failed", updatedAt: new Date() })
        .where(eq(qtoneCreatorFeePaymentsTable.id, fee.id));
      return { transactionId: null, status: "failed" };
    }
    // Preserve the idempotency record; a network timeout can occur after the provider accepted a charge.
    return { transactionId: null, status: "pending" };
  }
  const transactionId = findTransactionId(response);
  const providerStatus = "pending" as const;
  await db.update(qtoneCreatorFeePaymentsTable)
    .set({
      providerTransactionId: transactionId,
      status: providerStatus,
      updatedAt: new Date(),
    })
    .where(eq(qtoneCreatorFeePaymentsTable.id, fee.id));
  return { transactionId, status: providerStatus };
}

async function refreshFeePayment(paymentId: string) {
  const [payment] = await db.select().from(qtoneCreatorFeePaymentsTable)
    .where(eq(qtoneCreatorFeePaymentsTable.id, paymentId)).limit(1);
  if (!payment || payment.status !== "pending" || !payment.providerTransactionId) return payment;
  try {
    const { status } = await readBeSoftCollection(payment.providerTransactionId, payment.amountMinor, payment.currencyCode);
    if (status && status !== payment.status) {
      const [updated] = await db.update(qtoneCreatorFeePaymentsTable)
        .set({ status, updatedAt: new Date() })
        .where(and(
          eq(qtoneCreatorFeePaymentsTable.id, payment.id),
          eq(qtoneCreatorFeePaymentsTable.status, "pending"),
        ))
        .returning();
      return updated ?? payment;
    }
  } catch {
    // Keep the payment pending; provider status may be temporarily unavailable.
  }
  return payment;
}

function serializeInvitation(row: typeof qtoneCreatorInvitationsTable.$inferSelect) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function currentUserPayload(userId: string, req: Request) {
  // Verification/account switching authenticates a NEW session; the request
  // still carries the old cookie. Never derive the new account's role from it.
  const isAdmin = await isQtoneOtpAdminUser(userId, resolvePlatformMarket(req));
  const phoneVerified = await hasVerifiedMemberPhone(userId);
  const [phoneIdentity] = phoneVerified ? await db.select().from(qtoneCreatorIdentitiesTable)
    .where(and(eq(qtoneCreatorIdentitiesTable.userId, userId), eq(qtoneCreatorIdentitiesTable.method, "phone"))).limit(1) : [];
  const [phoneChallenge] = phoneIdentity ? await db.select({ identifier: qtoneAuthChallengesTable.identifier })
    .from(qtoneAuthChallengesTable).where(and(
      eq(qtoneAuthChallengesTable.identifierHash, phoneIdentity.identityHash),
      eq(qtoneAuthChallengesTable.method, "phone"),
      eq(qtoneAuthChallengesTable.status, "verified"),
    )).orderBy(desc(qtoneAuthChallengesTable.createdAt)).limit(1) : [];
  const storedCreator = await getQtoneCreatorForUser(userId);
  const creator = storedCreator && (
    isCountryInPlatformMarket(resolvePlatformMarket(req), storedCreator.countryCode) ||
    isAdmin
  ) ? storedCreator : undefined;
  const [user] = await db
    .select({ countryCode: qtoneUsersTable.countryCode })
    .from(qtoneUsersTable)
    .where(eq(qtoneUsersTable.clerkUserId, userId))
    .limit(1);
  const role = isAdmin ? "admin" : creator ? "creator" : "viewer";
  return GetQtoneCurrentUserResponse.parse({
    signedIn: true,
    memberId: userId,
    phoneVerified,
    verifiedLoginPhone: phoneChallenge?.identifier ?? null,
    phoneRequired: false,
    role,
    creatorProfile: creator ? await toQtoneCreatorProfile(creator) : null,
    countryCode: user?.countryCode ?? creator?.countryCode ?? null,
    accessExpiresAt: (await activeCreatorPageAccessExpiresAt(userId, resolvePlatformMarket(req)))?.toISOString() ?? null,
    supportsAccountSwitching: true,
  });
}

function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  if (!local || !domain) return "";
  return `${local.slice(0, 1)}${local.length > 1 ? "•••" : ""}@${domain}`;
}

async function serializeAuthAccount(userId: string, currentUserId: string) {
  const creator = await getQtoneCreatorForUser(userId);
  const [identity] = await db.select({ identityHash: qtoneCreatorIdentitiesTable.identityHash })
    .from(qtoneCreatorIdentitiesTable)
    .where(eq(qtoneCreatorIdentitiesTable.userId, userId))
    .limit(1);
  const [challenge] = identity
    ? await db.select({ identifier: qtoneAuthChallengesTable.identifier })
      .from(qtoneAuthChallengesTable)
      .where(and(
        eq(qtoneAuthChallengesTable.method, "email"),
        eq(qtoneAuthChallengesTable.identifierHash, identity.identityHash),
        eq(qtoneAuthChallengesTable.status, "verified"),
      ))
      .orderBy(desc(qtoneAuthChallengesTable.createdAt))
      .limit(1)
    : [];
  const emailHint = challenge ? maskEmail(challenge.identifier) : null;
  return {
    userId,
    label: creator?.displayName || emailHint || "QTONE member",
    emailHint,
    role: creator ? "creator" as const : "member" as const,
    isCurrent: userId === currentUserId,
  };
}

router.post("/qtone/auth/email/start", async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open sign-in directly from the app." }); return; }
  const parsed = StartQtoneEmailLoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid email address." });
    return;
  }
  try {
    const result = await makeEmailChallenge(parsed.data.email, resolvePlatformMarket(req));
    if ("error" in result) {
      res.status("rateLimited" in result ? 429 : "unavailable" in result ? 503 : 400)
        .json({ error: result.error });
      return;
    }
    res.status(202).json(StartQtoneEmailLoginResponse.parse({
      challengeId: result.challenge.id,
      status: result.challenge.status,
      expiresAt: result.expiresAt.toISOString(),
      amount: 0,
      currency: "RWF",
      message: "Your sign-in code was sent. It expires 10 minutes after you request it.",
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to start QTONE email sign-in");
    res.status(503).json({ error: "QTONE sign-in is temporarily unavailable." });
  }
});

async function memberProfile(userId: string, market: "qtone" | "monetix") {
  const [profile] = await db.select().from(qtoneMemberProfilesTable)
    .where(eq(qtoneMemberProfilesTable.userId, userId)).limit(1);
  const [user] = await db.select().from(qtoneUsersTable)
    .where(eq(qtoneUsersTable.clerkUserId, userId)).limit(1);
  const [creator] = await db.select({
    handle: qtoneCreatorsTable.handle,
    displayName: qtoneCreatorsTable.displayName,
    bio: qtoneCreatorsTable.bio,
    avatarUrl: qtoneCreatorsTable.avatarUrl,
    countryCode: qtoneCreatorsTable.countryCode,
  }).from(qtoneCreatorsTable)
    .where(eq(qtoneCreatorsTable.userId, userId)).limit(1);
  const creatorInMarket = creator && isCountryInPlatformMarket(market, creator.countryCode) ? creator : null;
  const [phone] = await db.select().from(qtoneCreatorIdentitiesTable)
    .where(and(eq(qtoneCreatorIdentitiesTable.userId, userId), eq(qtoneCreatorIdentitiesTable.method, "phone"))).limit(1);
  const [verified] = phone ? await db.select().from(qtoneAuthChallengesTable)
    .where(and(eq(qtoneAuthChallengesTable.identifierHash, phone.identityHash),
      eq(qtoneAuthChallengesTable.status, "verified"))).orderBy(desc(qtoneAuthChallengesTable.createdAt)).limit(1) : [];
  const [access] = await db.select().from(qtoneUtilityOrdersTable)
    .where(and(eq(qtoneUtilityOrdersTable.userId, userId), eq(qtoneUtilityOrdersTable.status, "delivered"),
      gt(qtoneUtilityOrdersTable.accessExpiresAt, new Date())))
    .orderBy(desc(qtoneUtilityOrdersTable.accessExpiresAt)).limit(1);
  return {
    // Existing creators already supplied these values on their public profile.
    // Reuse them in Account instead of asking them to enter them again.
    username: user?.username?.trim() || creatorInMarket?.handle || null,
    displayName: profile?.displayName?.trim() || creatorInMarket?.displayName || "",
    bio: profile?.bio?.trim() || creatorInMarket?.bio || "",
    avatarUrl: profile?.avatarUrl ?? null,
    phoneVerified: !!phone,
    phoneHint: verified ? `•••• ${verified.identifier.slice(-4)}` : null,
    email: await getVerifiedQtoneEmail(userId),
    accessExpiresAt: (await activeCreatorPageAccessExpiresAt(userId, market))?.toISOString() ?? null,
  };
}

router.use("/qtone/member", (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open your account directly." }); return;
  }
  next();
});

router.get("/qtone/member/profile", async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to your account." }); return; }
  res.json(await memberProfile(userId, resolvePlatformMarket(req)));
});

router.patch("/qtone/member/profile", async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to your account." }); return; }
  const body = UpdateQtoneMemberProfileBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Check your username, display name and bio." }); return; }
  const username = body.data.username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,30}$/.test(username)) {
    res.status(400).json({ error: "Use 3–30 letters, numbers or underscores for your username." }); return;
  }
  let avatarUrl: string | null | undefined;
  if (body.data.avatarUrl !== undefined) {
    avatarUrl = body.data.avatarUrl;
    if (avatarUrl !== null) {
      const assetId = /^\/api\/qtone\/media\/([0-9a-f-]{36})$/i.exec(avatarUrl)?.[1];
      const [asset] = assetId ? await db.select({ id: qtoneMediaAssetsTable.id })
        .from(qtoneMediaAssetsTable)
        .where(and(
          eq(qtoneMediaAssetsTable.id, assetId),
          eq(qtoneMediaAssetsTable.ownerUserId, userId),
          eq(qtoneMediaAssetsTable.mediaKind, "image"),
          eq(qtoneMediaAssetsTable.status, "ready"),
        )).limit(1) : [];
      if (!asset) {
        res.status(400).json({ error: "Choose a verified profile photo uploaded to your own account." });
        return;
      }
    }
  }
  try {
    await db.transaction(async tx => {
      await tx.update(qtoneUsersTable).set({ username, updatedAt: new Date() })
        .where(eq(qtoneUsersTable.clerkUserId, userId));
      const changes = { ...(body.data.displayName !== undefined ? { displayName: body.data.displayName.trim() } : {}),
        ...(body.data.bio !== undefined ? { bio: body.data.bio.trim() } : {}),
        ...(avatarUrl !== undefined ? { avatarUrl } : {}), updatedAt: new Date() };
      await tx.insert(qtoneMemberProfilesTable).values({ userId, ...changes })
        .onConflictDoUpdate({ target: qtoneMemberProfilesTable.userId, set: changes });
    });
    res.json(await memberProfile(userId, resolvePlatformMarket(req)));
  } catch (error) {
    const failure = error as { code?: string; cause?: { code?: string } };
    if (failure.code === "23505" || failure.cause?.code === "23505") {
      res.status(409).json({ error: "That username is taken. Choose another." }); return;
    }
    throw error;
  }
});

router.post("/qtone/member/profile-photo/uploads", async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to upload a profile photo." }); return; }
  const parsed = RequestQtoneMemberProfilePhotoUploadBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a JPG, PNG or WebP photo up to 8 MiB." });
    return;
  }
  const { contentType, fileSize, fileName } = parsed.data;
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType) || fileSize > 8 * 1024 * 1024) {
    res.status(400).json({ error: "Choose a JPG, PNG or WebP photo up to 8 MiB." });
    return;
  }
  try {
    const { uploadUrl, objectPath } = await memberProfileStorage.createUpload();
    const cleanName = fileName.replace(/[\/\\\u0000-\u001f\u007f]/g, "_").trim().slice(0, 255) || "profile-photo";
    const [asset] = await db.insert(qtoneMediaAssetsTable).values({
      ownerUserId: userId,
      fileName: cleanName,
      fileSize,
      contentType,
      mediaKind: "image",
      objectPath,
      status: "pending",
    }).returning({ id: qtoneMediaAssetsTable.id });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(RequestQtoneMemberProfilePhotoUploadResponse.parse({ assetId: asset.id, uploadUrl }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to create QTONE member profile photo upload");
    res.status(503).json({ error: "Secure photo upload is temporarily unavailable." });
  }
});

router.post("/qtone/member/profile-photo/uploads/:assetId/complete", async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to confirm your profile photo." }); return; }
  const parsed = CompleteQtoneMemberProfilePhotoUploadParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "This photo upload is not valid." }); return; }
  try {
    const [asset] = await db.select().from(qtoneMediaAssetsTable).where(and(
      eq(qtoneMediaAssetsTable.id, parsed.data.assetId),
      eq(qtoneMediaAssetsTable.ownerUserId, userId),
      eq(qtoneMediaAssetsTable.mediaKind, "image"),
    )).limit(1);
    if (!asset) { res.status(404).json({ error: "Photo upload not found." }); return; }
    if (asset.status === "ready") {
      res.setHeader("Cache-Control", "private, no-store");
      res.json(CompleteQtoneMemberProfilePhotoUploadResponse.parse({
        assetId: asset.id, avatarUrl: `/api/qtone/media/${asset.id}`,
      }));
      return;
    }
    if (asset.status !== "pending") {
      res.status(400).json({ error: "This photo upload expired. Please choose the image again." });
      return;
    }
    const file = await memberProfileStorage.getFile(asset.objectPath);
    const [metadata] = await file.getMetadata();
    const actualSize = Number(metadata.size ?? 0);
    const actualType = String(metadata.contentType ?? "").toLowerCase().split(";")[0].trim();
    if (actualSize !== asset.fileSize || actualType !== asset.contentType ||
        actualSize > 8 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(actualType)) {
      await memberProfileStorage.deleteFile(asset.objectPath).catch((error) => {
        req.log.error({ err: error, assetId: asset.id }, "Unable to remove invalid member profile photo");
      });
      await db.update(qtoneMediaAssetsTable)
        .set({ status: "failed", updatedAt: new Date() })
        .where(eq(qtoneMediaAssetsTable.id, asset.id));
      res.status(400).json({ error: "The uploaded photo did not match its verified file details." });
      return;
    }
    await db.update(qtoneMediaAssetsTable)
      .set({ status: "ready", updatedAt: new Date() })
      .where(eq(qtoneMediaAssetsTable.id, asset.id));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(CompleteQtoneMemberProfilePhotoUploadResponse.parse({
      assetId: asset.id, avatarUrl: `/api/qtone/media/${asset.id}`,
    }));
  } catch (error) {
    if (error instanceof QtoneObjectNotFoundError) {
      res.status(404).json({ error: "The uploaded photo was not found in secure storage." });
      return;
    }
    req.log.error({ err: error }, "Unable to verify QTONE member profile photo");
    res.status(503).json({ error: "Photo verification failed. Please try again." });
  }
});

router.post("/qtone/member/email/start", async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  if (!userId) { res.status(401).json({ error: "Sign in to your account." }); return; }
  const parsed = StartQtoneEmailLoginBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Enter a valid email address." }); return; }
  const result = await makeEmailChallenge(parsed.data.email, resolvePlatformMarket(req), userId);
  if ("error" in result) {
    res.status("rateLimited" in result ? 429 : "unavailable" in result ? 503 : 400).json({ error: result.error }); return;
  }
  res.status(202).json({ challengeId: result.challenge.id, expiresAt: result.expiresAt.toISOString() });
});

router.post("/qtone/auth/phone/start", async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open sign-in directly from the app." }); return; }
  const channel = req.body?.channel ?? "sms";
  if (channel !== "sms" && channel !== "whatsapp") {
    res.status(400).json({ error: "Choose SMS or WhatsApp." }); return;
  }
  const market = resolvePlatformMarket(req);
  if (market === "monetix") {
    const phone = normalizeMonetixPhone(req.body?.phone);
    if (channel !== "whatsapp") {
      res.status(400).json({ error: "Monetix phone sign-in currently uses WhatsApp. Choose WhatsApp or use email sign-in." });
      return;
    }
    if (!phone) { res.status(400).json({ error: "Enter an international phone number with its country code. Rwanda numbers use QTONE." }); return; }
    try {
      const result = await createMonetixPhoneChallenge({
        phone, ip: req.ip ?? "unknown", linkUserId: await getQtoneUserId(req),
      });
      res.status("error" in result ? result.status ?? 503 : 202).json(result);
    } catch {
      res.status(503).json({ error: "Monetix WhatsApp sign-in is temporarily unavailable." });
    }
    return;
  }
  const phone = normalizeMemberPhone(req.body?.phone);
  if (!phone) { res.status(400).json({ error: "Enter a valid Rwanda phone number." }); return; }
  try {
    const result = await createQtonePhoneChallenge({
      phone, ip: req.ip ?? "unknown", linkUserId: await getQtoneUserId(req),
      channel,
    });
    res.status("error" in result ? result.status ?? 503 : 202).json(result);
  } catch {
    res.status(503).json({ error: "Phone sign-in is temporarily unavailable." });
  }
});
router.get("/qtone/auth/phone/options", async (_req, res) => {
  if (resolvePlatformMarket(_req) === "monetix") {
    const state = await readMonetixWhatsAppProvider();
    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      smsAvailable: false,
      whatsappAvailable: state.otpAvailable,
      whatsappReason: state.reason ?? "Use your email to sign in.",
    });
    return;
  }
  const [whatsapp, otpSettings, sender] = await Promise.all([
    readMonetixWhatsAppProvider(), readQtoneOtpSettings(), readQtoneSmsSender(),
  ]);
  res.setHeader("Cache-Control", "private, no-store");
  const smsAvailable = otpSettings.smsEnabled && smsConfigurationFor(sender).ready;
  const whatsappAvailable = otpSettings.whatsappEnabled && whatsapp.otpAvailable;
  res.json({ smsAvailable, whatsappAvailable,
    whatsappReason: otpSettings.whatsappEnabled ? whatsapp.reason : "WhatsApp OTP is disabled by QTONE administration." });
});

router.get("/qtone/auth/challenges/:challengeId", async (req, res): Promise<void> => {
  const parsed = GetQtoneOtpChallengeParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(404).json({ error: "Sign-in challenge not found." });
    return;
  }
  try {
    const [challenge] = await db.select().from(qtoneAuthChallengesTable)
      .where(and(
        eq(qtoneAuthChallengesTable.id, parsed.data.challengeId),
      )).limit(1);
    if (!challenge || challenge.expiresAt <= new Date()) {
      res.status(404).json({ error: "Sign-in challenge not found or expired." });
      return;
    }
    res.json(GetQtoneOtpChallengeResponse.parse({
      challengeId: challenge.id,
      status: challenge.status,
      expiresAt: challenge.expiresAt.toISOString(),
      amount: 0,
      currency: "RWF",
      message: challenge.status === "awaiting_payment"
        ? "Waiting for email sign-in."
        : challenge.status === "awaiting_otp"
          ? `Enter the code sent by ${challenge.method === "phone" ? challenge.deliveryChannel === "whatsapp" ? "WhatsApp" : "SMS" : "email"}. It expires in 10 minutes.`
          : challenge.status === "failed"
            ? "This sign-in attempt could not be completed."
            : "Sign-in challenge status updated.",
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to check QTONE sign-in status");
    res.status(503).json({ error: "Sign-in status could not be checked." });
  }
});

router.post("/qtone/auth/verify", async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open sign-in directly from the app." }); return; }
  const parsed = VerifyQtoneLoginCodeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter the six-digit code from your message." });
    return;
  }
  try {
    const now = new Date();
    const rawSessionToken = randomBytes(32).toString("base64url");
    const sessionTokenHash = hmac(`qtone-creator-session:${rawSessionToken}`);
    const deviceToken = cookieValue(req, DEVICE_COOKIE) ?? randomBytes(32).toString("base64url");
    const deviceHash = hmac(`qtone-device:${deviceToken}`);
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
    const linkingUserId = await getQtoneUserId(req);
    const result = await db.transaction(async (tx) => {
      const [challenge] = await tx.update(qtoneAuthChallengesTable)
        .set({ attempts: sql`${qtoneAuthChallengesTable.attempts} + 1`, updatedAt: now })
        .where(and(
          eq(qtoneAuthChallengesTable.id, parsed.data.challengeId),
          eq(qtoneAuthChallengesTable.status, "awaiting_otp"),
          isNull(qtoneAuthChallengesTable.consumedAt),
          gt(qtoneAuthChallengesTable.expiresAt, now),
          lt(qtoneAuthChallengesTable.attempts, MAX_OTP_ATTEMPTS),
        ))
        .returning();
      if (!challenge) return { error: "invalid" as const };
      if (challenge.method === "phone") {
        const market = resolvePlatformMarket(req);
        const matchesMarket = market === "qtone"
          ? normalizeMemberPhone(challenge.identifier) === challenge.identifier
          : normalizeMonetixPhone(challenge.identifier) === challenge.identifier &&
            challenge.deliveryChannel === "whatsapp";
        if (!matchesMarket) return { error: "invalid" as const };
      }
      if (challenge.linkUserId && challenge.linkUserId !== linkingUserId) return { error: "invalid" as const };
      const storedHash = challenge.codeHash;
      if (!storedHash || !equalHash(storedHash, hashOtp(challenge.id, parsed.data.code))) {
        return { error: challenge.attempts >= MAX_OTP_ATTEMPTS ? "locked" as const : "invalid" as const };
      }
      const [consumed] = await tx.update(qtoneAuthChallengesTable)
        .set({ status: "verified", consumedAt: now, updatedAt: now })
        .where(and(
          eq(qtoneAuthChallengesTable.id, challenge.id),
          eq(qtoneAuthChallengesTable.status, "awaiting_otp"),
          isNull(qtoneAuthChallengesTable.consumedAt),
        ))
        .returning();
      if (!consumed) return { error: "invalid" as const };

      const identityHash = hmac(`${challenge.method}:${challenge.identifier}`);
      // Admin-assigned access is granted only after the recipient proves
      // ownership of the invited email or phone. Reuse the retained profile.
      const invitationIdentityMatch = challenge.method === "email"
        ? eq(qtoneCreatorInvitationsTable.contactEmail, challenge.identifier)
        : challenge.method === "phone"
          ? eq(qtoneCreatorInvitationsTable.contactPhone, challenge.identifier)
          : sql`false`;
      const [accessInvitation] = await tx.select().from(qtoneCreatorInvitationsTable)
        .where(and(
          eq(qtoneCreatorInvitationsTable.status, "unclaimed"),
          invitationIdentityMatch,
        )).limit(1).for("update");
      const invitedCreator = accessInvitation?.creatorId
        ? (await tx.select().from(qtoneCreatorsTable)
          .where(eq(qtoneCreatorsTable.id, accessInvitation.creatorId)).limit(1).for("update"))[0]
        : undefined;
      let [identity] = await tx.select().from(qtoneCreatorIdentitiesTable)
        .where(and(
          eq(qtoneCreatorIdentitiesTable.method, challenge.method),
          eq(qtoneCreatorIdentitiesTable.identityHash, identityHash),
        )).limit(1);
      if (!identity) {
        const newUserId = challenge.linkUserId ?? (invitedCreator && !invitedCreator.userId.startsWith("monetix:broadcaster:")
          ? invitedCreator.userId : `qtone-otp:${randomUUID()}`);
        const [inserted] = await tx.insert(qtoneCreatorIdentitiesTable).values({
          userId: newUserId,
          method: challenge.method,
          identityHash,
          verifiedAt: now,
        }).onConflictDoNothing().returning();
        if (inserted) {
          identity = inserted;
        } else {
          [identity] = await tx.select().from(qtoneCreatorIdentitiesTable)
            .where(and(
              eq(qtoneCreatorIdentitiesTable.method, challenge.method),
              eq(qtoneCreatorIdentitiesTable.identityHash, identityHash),
            )).limit(1);
        }
      }
      if (!identity) return { error: "account" as const };
      // Proving a second identity never merges or takes over an existing account.
      if (challenge.linkUserId && identity.userId !== challenge.linkUserId) return { error: "account" as const };
      const userId = identity.userId;
      if (await isQtoneAccountRemoved(userId, tx)) return { error: "removed" as const };
      if (challenge.method === "phone" && challenge.linkUserId) {
        // A verified change replaces the login phone, not the member's history.
        await tx.delete(qtoneCreatorIdentitiesTable).where(and(
          eq(qtoneCreatorIdentitiesTable.userId, userId),
          eq(qtoneCreatorIdentitiesTable.method, "phone"),
          ne(qtoneCreatorIdentitiesTable.id, identity.id),
        ));
      }
      if (invitedCreator && invitedCreator.userId !== userId) {
        const [otherProfile] = await tx.select({ id: qtoneCreatorsTable.id })
          .from(qtoneCreatorsTable).where(eq(qtoneCreatorsTable.userId, userId)).limit(1);
        if (otherProfile || !invitedCreator.userId.startsWith("monetix:broadcaster:")) {
          return { error: "account" as const };
        }
        await tx.update(qtoneCreatorsTable).set({ userId, updatedAt: now })
          .where(eq(qtoneCreatorsTable.id, invitedCreator.id));
      }
      const insertedUsers = await tx.insert(qtoneUsersTable).values({
        clerkUserId: userId, role: "viewer",
        ...(resolvePlatformMarket(req) === "qtone" ? { countryCode: "RW" } : {}),
      }).onConflictDoNothing().returning({ id: qtoneUsersTable.clerkUserId });
      if (challenge.method === "phone" && challenge.utilityOrderId) {
        // The order ID and payer were bound server-side when its receipt holder
        // requested this SMS. Neither field is accepted by the verify endpoint.
        const linkedOrders = await tx.update(qtoneUtilityOrdersTable).set({ userId, updatedAt: now })
          .where(and(eq(qtoneUtilityOrdersTable.id, challenge.utilityOrderId),
            eq(qtoneUtilityOrdersTable.status, "delivered"),
            sql`(${qtoneUtilityOrdersTable.userId} IS NULL OR ${qtoneUtilityOrdersTable.userId} = ${userId})`))
          .returning({ id: qtoneUtilityOrdersTable.id });
        if (!linkedOrders.length) return { error: "account" as const };
      }

       const invitationMatch = challenge.method === "email"
          ? eq(qtoneCreatorInvitationsTable.contactEmail, challenge.identifier)
          : challenge.method === "phone"
            ? eq(qtoneCreatorInvitationsTable.contactPhone, challenge.identifier)
            : sql`false`;
      const [invitation] = await tx.select().from(qtoneCreatorInvitationsTable)
        .where(and(eq(qtoneCreatorInvitationsTable.status, "unclaimed"), invitationMatch))
        .limit(1);
      if (invitation) {
        const creator = invitedCreator ?? (await tx.insert(qtoneCreatorsTable).values({
          userId,
          handle: invitation.handle,
          displayName: invitation.displayName,
          bio: invitation.bio,
          countryCode: invitation.countryCode,
          primaryCategory: invitation.primaryCategory,
          socialLinks: invitation.socialLinks,
          status: "active",
        }).onConflictDoNothing().returning())[0];
        const currentCreator = creator ?? (await tx.select().from(qtoneCreatorsTable)
          .where(eq(qtoneCreatorsTable.userId, userId)).limit(1))[0];
        if (currentCreator) {
          await tx.update(qtoneCreatorInvitationsTable).set({
            status: "claimed",
            userId,
            creatorId: currentCreator.id,
            updatedAt: now,
          }).where(and(
            eq(qtoneCreatorInvitationsTable.id, invitation.id),
            eq(qtoneCreatorInvitationsTable.status, "unclaimed"),
          ));
          await tx.update(qtoneUsersTable)
            .set({ role: "creator" })
            .where(eq(qtoneUsersTable.clerkUserId, userId));
        }
      }
      await tx.insert(qtoneCreatorSessionsTable).values({
        userId,
        sessionTokenHash,
        deviceHash,
        expiresAt,
      });
      await tx.insert(qtoneAdminAuditTable).values({
        actorId: userId, action: insertedUsers.length ? "account_registered" : "account_login",
        entityType: "account_security", entityId: userId, beforeState: {},
        afterState: { market: resolvePlatformMarket(req), method: challenge.method, ip: req.ip ?? "unknown" },
        note: "Successful one-time-code authentication. No credentials recorded.",
      });
      return { userId };
    });
    if ("error" in result) {
      if (result.error === "removed") {
        res.status(403).json({ error: "This account was removed by an administrator. Contact support." }); return;
      }
      res.status(result.error === "locked" ? 429 : 400).json({
        error: result.error === "locked"
          ? "Too many incorrect codes. Request a new code."
          : result.error === "account"
            ? "This phone, email or purchase is linked to another account. Sign in to that account; no accounts were merged."
          : "The code is invalid, expired, or already used.",
      });
      return;
    }
    res.cookie(SESSION_COOKIE, rawSessionToken, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api",
      maxAge: SESSION_LIFETIME_MS,
    });
    res.cookie(DEVICE_COOKIE, deviceToken, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api",
      maxAge: DEVICE_LIFETIME_MS,
    });
    if (resolvePlatformMarket(req) === "qtone") {
      const [access] = await db.select().from(qtoneUtilityOrdersTable)
        .where(and(eq(qtoneUtilityOrdersTable.userId, result.userId),
          eq(qtoneUtilityOrdersTable.status, "delivered"), gt(qtoneUtilityOrdersTable.accessExpiresAt, now)))
        .orderBy(desc(qtoneUtilityOrdersTable.accessExpiresAt)).limit(1);
      if (access?.accessExpiresAt) setQtonePaidAccessCookie(req, res, access.id, access.accessExpiresAt);
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.json(VerifyQtoneLoginCodeResponse.parse(await currentUserPayload(result.userId, req)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to verify QTONE sign-in code");
    res.status(503).json({ error: "The sign-in could not be completed. Request a new code." });
  }
});

router.get("/qtone/auth/accounts", async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  const session = await getQtoneCreatorSession(req);
  if (!userId || !session || session.userId !== userId) {
    res.status(401).json({ error: "Sign in with a QTONE email-code account to switch accounts." });
    return;
  }
  try {
    const deviceToken = cookieValue(req, DEVICE_COOKIE) ?? randomBytes(32).toString("base64url");
    const deviceHash = hmac(`qtone-device:${deviceToken}`);
    if (session.deviceHash !== deviceHash) {
      await db.update(qtoneCreatorSessionsTable)
        .set({ deviceHash })
        .where(eq(qtoneCreatorSessionsTable.id, session.id));
    }
    res.cookie(DEVICE_COOKIE, deviceToken, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api",
      maxAge: DEVICE_LIFETIME_MS,
    });
    const sessions = await db.select({ userId: qtoneCreatorSessionsTable.userId })
      .from(qtoneCreatorSessionsTable)
      .where(and(
        eq(qtoneCreatorSessionsTable.deviceHash, deviceHash),
        isNull(qtoneCreatorSessionsTable.revokedAt),
        gt(qtoneCreatorSessionsTable.expiresAt, new Date()),
      ))
      .orderBy(desc(qtoneCreatorSessionsTable.createdAt))
      .limit(100);
    const userIds = [...new Set([userId, ...sessions.map((row) => row.userId)])].slice(0, 10);
    const accounts = await Promise.all(userIds.map((id) => serializeAuthAccount(id, userId)));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneAuthAccountsResponse.parse({ accounts }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to list QTONE accounts for this device");
    res.status(503).json({ error: "Accounts could not be loaded. Please retry." });
  }
});

router.post("/qtone/auth/accounts/switch", async (req, res): Promise<void> => {
  const parsed = SwitchQtoneAuthAccountBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose an account already verified on this device." });
    return;
  }
  const userId = await getQtoneUserId(req);
  const session = await getQtoneCreatorSession(req);
  const deviceToken = cookieValue(req, DEVICE_COOKIE);
  if (!userId || !session || session.userId !== userId || !deviceToken) {
    res.status(401).json({ error: "Sign in again to switch QTONE accounts." });
    return;
  }
  const deviceHash = hmac(`qtone-device:${deviceToken}`);
  if (!session.deviceHash || session.deviceHash !== deviceHash) {
    res.status(401).json({ error: "This browser is not trusted for account switching. Sign in again." });
    return;
  }
  try {
    const now = new Date();
    const [targetSession] = await db.select({ userId: qtoneCreatorSessionsTable.userId })
      .from(qtoneCreatorSessionsTable)
      .where(and(
        eq(qtoneCreatorSessionsTable.userId, parsed.data.userId),
        eq(qtoneCreatorSessionsTable.deviceHash, deviceHash),
        isNull(qtoneCreatorSessionsTable.revokedAt),
        gt(qtoneCreatorSessionsTable.expiresAt, now),
      ))
      .limit(1);
    if (!targetSession) {
      res.status(404).json({ error: "That account has not been verified on this device, or its session has expired." });
      return;
    }
    const rawSessionToken = randomBytes(32).toString("base64url");
    await db.insert(qtoneCreatorSessionsTable).values({
      userId: targetSession.userId,
      sessionTokenHash: hmac(`qtone-creator-session:${rawSessionToken}`),
      deviceHash,
      expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
    });
    res.cookie(SESSION_COOKIE, rawSessionToken, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api",
      maxAge: SESSION_LIFETIME_MS,
    });
    res.cookie(DEVICE_COOKIE, deviceToken, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api",
      maxAge: DEVICE_LIFETIME_MS,
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(await currentUserPayload(targetSession.userId, req));
  } catch (error) {
    req.log.error({ err: error }, "Unable to switch QTONE account");
    res.status(503).json({ error: "The account could not be switched. Please retry." });
  }
});

router.post("/qtone/auth/logout", async (req, res): Promise<void> => {
  const token = cookieValue(req, SESSION_COOKIE);
  if (token) {
    await db.update(qtoneCreatorSessionsTable)
      .set({ revokedAt: new Date() })
      .where(eq(qtoneCreatorSessionsTable.sessionTokenHash, hmac(`qtone-creator-session:${token}`)));
  }
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: true, sameSite: "lax", path: "/api" });
  res.json({ success: true });
});

router.get("/qtone/creator/fee-rules", async (req, res): Promise<void> => {
  try {
    const connection = await getBeSoftConnection();
    const configuredRules = (await listQtonePayoutFeeRules())
      .filter((rule) => rule.countryCode !== "DEFAULT");
    const hasMethod = (code: string, country: string, currency: string) =>
      connection.status === "connected" && connection.methods.some((method) =>
        method.code === code && method.country === country &&
        method.currency === currency && method.direction === "debit");
    const rules = configuredRules.map((rule) => ({
      countryCode: rule.countryCode,
      countryName: rule.countryName,
      currencyCode: rule.currencyCode,
      payoutVerificationAmount: majorAmountFromPayoutFee(rule),
      paymentEnabled: rule.countryCode === "RW"
        ? hasMethod(rule.paymentMethod, "RW", rule.currencyCode)
        : rule.countryCode === "TZ"
          ? hasMethod(rule.paymentMethod, "TZ", rule.currencyCode)
          : false,
      paymentMethod: rule.paymentMethod,
    }));
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json(GetQtoneCreatorFeeRulesResponse.parse({
      phoneLoginPolicy: {
        ...qtonePhoneLoginPolicy,
        enabled: resolvePlatformMarket(req) === "qtone",
        countries: [{ countryCode: "RW", currencyCode: "RWF", amount: 0 }],
      },
      phoneLoginAmount: 0,
      phoneLoginCurrency: "RWF",
      phoneLoginEnabled: resolvePlatformMarket(req) === "qtone",
      emailLoginAmount: 0,
      payoutVerifications: rules,
    }));
  } catch (error) {
    res.status(503).json({ error: "Creator payment options could not be checked." });
  }
});

function serializePayoutVerification(row: typeof qtoneCreatorPayoutVerificationsTable.$inferSelect, amount: number) {
  return {
    id: row.id,
    countryCode: row.countryCode,
    currencyCode: row.currencyCode,
    amount,
    maskedPhone: maskPhone(row.phoneCiphertext),
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/qtone/me/payout-verifications", requireQtoneCreator, async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Sign in to view payout verification." });
    return;
  }
  try {
    const rows = await db.select({
      verification: qtoneCreatorPayoutVerificationsTable,
      fee: qtoneCreatorFeePaymentsTable,
    }).from(qtoneCreatorPayoutVerificationsTable)
      .innerJoin(qtoneCreatorFeePaymentsTable, eq(
        qtoneCreatorPayoutVerificationsTable.feePaymentId,
        qtoneCreatorFeePaymentsTable.id,
      ))
      .where(eq(qtoneCreatorPayoutVerificationsTable.userId, userId))
      .orderBy(desc(qtoneCreatorPayoutVerificationsTable.createdAt));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneMyPayoutVerificationsResponse.parse(
      rows.map(({ verification, fee }) => serializePayoutVerification(verification, fee.amountMinor)),
    ));
  } catch (error) {
    req.log.error({ err: error }, "Unable to list QTONE payout verifications");
    res.status(503).json({ error: "Payout verification records could not be loaded." });
  }
});

router.post("/qtone/me/payout-verifications", requireQtoneCreator, async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  const parsed = StartQtonePayoutVerificationBody.safeParse(req.body);
  if (!userId) {
    res.status(401).json({ error: "Sign in to verify a payout number." });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a supported country and enter the mobile-money number." });
    return;
  }
  const countryCode = parsed.data.countryCode.toUpperCase();
  const rule = await getQtonePayoutFeeRule(countryCode);
  const payoutPhone = normalizePhone(parsed.data.phone);
  if (!rule) {
    res.status(400).json({ error: "Choose a listed payout country." });
    return;
  }
  if (!rule.paymentMethod || (countryCode !== "RW" && countryCode !== "TZ")) {
    res.status(409).json({ error: "Mobile-money verification is not available for this country yet." });
    return;
  }
  if (!isValidPhone(countryCode, payoutPhone)) {
    res.status(400).json({ error: "The phone number does not match the selected country." });
    return;
  }
  try {
    const connection = await getBeSoftConnection();
    const routeEnabled = rule.paymentMethod && connection.status === "connected" &&
      connection.methods.some((method) =>
        method.code === rule.paymentMethod &&
        method.country === rule.countryCode &&
        method.currency === rule.currencyCode &&
        method.direction === "debit");
    if (!routeEnabled) {
      res.status(409).json({ error: "Mobile-money verification is not available for this country yet." });
      return;
    }
    const destinationHash = phoneHash(payoutPhone);
    const [existing] = await db.select().from(qtoneCreatorPayoutVerificationsTable)
      .where(and(
        eq(qtoneCreatorPayoutVerificationsTable.userId, userId),
        eq(qtoneCreatorPayoutVerificationsTable.countryCode, countryCode),
        eq(qtoneCreatorPayoutVerificationsTable.phoneHash, destinationHash),
      )).limit(1);
    if (existing) {
      const [fee] = await db.select().from(qtoneCreatorFeePaymentsTable)
        .where(eq(qtoneCreatorFeePaymentsTable.id, existing.feePaymentId)).limit(1);
      if (fee?.status === "pending") await refreshFeePayment(fee.id);
      const [currentFee] = await db.select().from(qtoneCreatorFeePaymentsTable)
        .where(eq(qtoneCreatorFeePaymentsTable.id, existing.feePaymentId)).limit(1);
      const [currentVerification] = await db.select().from(qtoneCreatorPayoutVerificationsTable)
        .where(eq(qtoneCreatorPayoutVerificationsTable.id, existing.id)).limit(1);
      if (currentFee?.status === "succeeded" && currentVerification?.status !== "verified") {
        await db.update(qtoneCreatorPayoutVerificationsTable)
          .set({ status: "verified", verifiedAt: new Date() })
          .where(eq(qtoneCreatorPayoutVerificationsTable.id, existing.id));
        if (currentVerification) currentVerification.status = "verified";
      }
      res.status(202).json(
        StartQtonePayoutVerificationResponse.parse(
          serializePayoutVerification(
            currentVerification ?? existing,
            currentFee ? currentFee.amountMinor / 10 ** rule.currencyExponent : majorAmountFromPayoutFee(rule),
          ),
        ),
      );
      return;
    }

    const [recent] = await db.select({ total: count() }).from(qtoneCreatorFeePaymentsTable)
      .where(and(
        eq(qtoneCreatorFeePaymentsTable.userId, userId),
        eq(qtoneCreatorFeePaymentsTable.feeType, "payout_verification"),
        gt(qtoneCreatorFeePaymentsTable.createdAt, new Date(Date.now() - 60 * 60 * 1000)),
      ));
    if (Number(recent?.total ?? 0) >= 3) {
      res.status(429).json({ error: "Too many payout verification requests. Try again later." });
      return;
    }
    const feeId = randomUUID();
    // Reserve the unique destination BEFORE contacting BeSoft. Concurrent/retried requests
    // cannot submit a second charge for the same creator and payout number.
    const [reserved] = await db.insert(qtoneCreatorPayoutVerificationsTable).values({
      id: randomUUID(),
      userId,
      countryCode: rule.countryCode,
      currencyCode: rule.currencyCode,
      payoutMethod: countryCode === "RW" ? "mtn_momo_disbursement" : "azam_pay_disbursement",
      phoneCiphertext: encryptPhone(payoutPhone),
      phoneHash: destinationHash,
      feePaymentId: feeId,
      status: "pending",
    }).onConflictDoNothing().returning();
    if (!reserved) {
      res.status(409).json({ error: "This payout number already has a verification request. Refresh its status instead of paying again." });
      return;
    }
    // The same normalized number is collected by BeSoft and stored as the payout destination.
    const payment = await startMobileMoneyCharge({
      id: feeId,
      userId,
      feeType: "payout_verification",
      countryCode: rule.countryCode as "RW" | "TZ",
      currencyCode: rule.currencyCode as "RWF" | "TZS",
      amount: rule.amountMinor / 10 ** rule.currencyExponent,
      phone: payoutPhone,
      method: rule.paymentMethod,
    });
    const [fee] = await db.select().from(qtoneCreatorFeePaymentsTable)
      .where(eq(qtoneCreatorFeePaymentsTable.id, feeId)).limit(1);
    if (!fee) {
      res.status(503).json({ error: "Payment request could not be recorded." });
      return;
    }
    const [verification] = await db.update(qtoneCreatorPayoutVerificationsTable).set({
      status: fee.status === "succeeded" ? "verified" : fee.status === "failed" ? "failed" : "pending",
      verifiedAt: fee.status === "succeeded" ? new Date() : null,
    }).where(eq(qtoneCreatorPayoutVerificationsTable.id, reserved.id)).returning();
    if (!verification) {
      res.status(503).json({ error: "Payout verification could not be saved." });
      return;
    }
    res.status(202).json(
      StartQtonePayoutVerificationResponse.parse(
        serializePayoutVerification(verification, fee.amountMinor / 10 ** rule.currencyExponent),
      ),
    );
  } catch (error) {
    req.log.error({ err: error }, "Unable to start QTONE payout verification");
    res.status(503).json({ error: "Mobile-money verification could not be started." });
  }
});

router.get("/qtone/me/payout-verifications/:verificationId", requireQtoneCreator, async (req, res): Promise<void> => {
  const userId = await getQtoneUserId(req);
  const params = GetQtonePayoutVerificationParams.safeParse(req.params);
  if (!userId) {
    res.status(401).json({ error: "Sign in to view payout verification." });
    return;
  }
  if (!params.success) {
    res.status(404).json({ error: "Payout verification not found." });
    return;
  }
  try {
    const [row] = await db.select({
      verification: qtoneCreatorPayoutVerificationsTable,
      fee: qtoneCreatorFeePaymentsTable,
    }).from(qtoneCreatorPayoutVerificationsTable)
      .innerJoin(qtoneCreatorFeePaymentsTable, eq(
        qtoneCreatorPayoutVerificationsTable.feePaymentId,
        qtoneCreatorFeePaymentsTable.id,
      ))
      .where(and(
        eq(qtoneCreatorPayoutVerificationsTable.id, params.data.verificationId),
        eq(qtoneCreatorPayoutVerificationsTable.userId, userId),
      )).limit(1);
    if (!row) {
      res.status(404).json({ error: "Payout verification not found." });
      return;
    }
    const fee = row.fee.status === "pending" ? await refreshFeePayment(row.fee.id) : row.fee;
    let verification = row.verification;
    if (fee?.status === "succeeded" && verification.status !== "verified") {
      const [updated] = await db.update(qtoneCreatorPayoutVerificationsTable)
        .set({ status: "verified", verifiedAt: new Date() })
        .where(eq(qtoneCreatorPayoutVerificationsTable.id, verification.id))
        .returning();
      verification = updated ?? verification;
    } else if (fee?.status === "failed" && verification.status !== "failed") {
      const [updated] = await db.update(qtoneCreatorPayoutVerificationsTable)
        .set({ status: "failed" })
        .where(eq(qtoneCreatorPayoutVerificationsTable.id, verification.id))
        .returning();
      verification = updated ?? verification;
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetQtonePayoutVerificationResponse.parse(
      serializePayoutVerification(verification, row.fee.amountMinor),
    ));
  } catch (error) {
    req.log.error({ err: error }, "Unable to check QTONE payout verification");
    res.status(503).json({ error: "Payout verification status could not be checked." });
  }
});

router.get("/qtone/admin/creator-invitations", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    const invitations = await db.select().from(qtoneCreatorInvitationsTable)
      .orderBy(desc(qtoneCreatorInvitationsTable.createdAt));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneCreatorInvitationsResponse.parse(invitations.map(serializeInvitation)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to list QTONE creator invitations");
    res.status(503).json({ error: "Creator invitations could not be loaded." });
  }
});

router.post("/qtone/admin/creator-invitations", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = CreateQtoneCreatorInvitationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check the creator name, handle, country, and profile links." });
    return;
  }
  const handle = parsed.data.handle.trim().replace(/^@/, "").toLowerCase();
  const contactEmail = normalizeEmail(parsed.data.contactEmail ?? "") || null;
  const contactPhone = parsed.data.contactPhone ? normalizePhone(parsed.data.contactPhone) : null;
  if ((contactEmail && !isValidEmail(contactEmail)) || (!contactEmail && !contactPhone)) {
    res.status(400).json({ error: "Provide a valid verified email or phone number for the creator to claim this profile." });
    return;
  }
  if (!/^[a-z0-9][a-z0-9_-]{1,49}$/.test(handle) ||
      !/^[A-Z]{2}$/.test(parsed.data.countryCode.toUpperCase()) ||
      !safeSocialLinks(parsed.data.socialLinks) ||
      (contactPhone && !/^[1-9]\d{7,14}$/.test(contactPhone))) {
    res.status(400).json({ error: "Use a valid handle, country code, public web links and international phone number." });
    return;
  }
  try {
    const [row] = await db.insert(qtoneCreatorInvitationsTable).values({
      ...parsed.data,
      handle,
      displayName: parsed.data.displayName.trim(),
      countryCode: parsed.data.countryCode.toUpperCase(),
      contactEmail,
      contactPhone,
      createdBy: getAuth(req).userId!,
    }).onConflictDoNothing().returning();
    if (!row) {
      res.status(409).json({ error: "That creator handle is already in use." });
      return;
    }
    res.status(201).json(CreateQtoneCreatorInvitationResponse.parse(serializeInvitation(row)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to create QTONE creator invitation");
    res.status(503).json({ error: "Creator invitation could not be created." });
  }
});

router.patch("/qtone/admin/creator-invitations/:invitationId", requireQtoneAdmin, async (req, res): Promise<void> => {
  const params = UpdateQtoneCreatorInvitationParams.safeParse(req.params);
  const parsed = UpdateQtoneCreatorInvitationBody.safeParse(req.body);
  if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
    res.status(400).json({ error: "Choose valid invitation fields to update." });
    return;
  }
  try {
    const [existing] = await db.select().from(qtoneCreatorInvitationsTable)
      .where(eq(qtoneCreatorInvitationsTable.id, params.data.invitationId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Creator invitation not found." });
      return;
    }
    if (existing.status !== "unclaimed" &&
        (parsed.data.contactEmail !== undefined || parsed.data.contactPhone !== undefined)) {
      res.status(409).json({ error: "This invitation is already claimed. Its sign-in identity cannot be changed here." });
      return;
    }
    const contactEmail = parsed.data.contactEmail === undefined
      ? existing.contactEmail
      : normalizeEmail(parsed.data.contactEmail ?? "") || null;
    const contactPhone = parsed.data.contactPhone === undefined
      ? existing.contactPhone
      : normalizePhone(parsed.data.contactPhone ?? "") || null;
    if ((contactEmail && !isValidEmail(contactEmail)) || (!contactEmail && !contactPhone)) {
      res.status(400).json({ error: "Keep a valid verified email or phone number so the creator can claim this profile." });
      return;
    }
    if ((parsed.data.socialLinks && !safeSocialLinks(parsed.data.socialLinks)) ||
        (contactPhone && !/^[1-9]\d{7,14}$/.test(contactPhone)) ||
        (parsed.data.countryCode && !/^[A-Z]{2}$/.test(parsed.data.countryCode.toUpperCase()))) {
      res.status(400).json({ error: "Check the profile links, country and international phone number." });
      return;
    }
    const values = {
      ...parsed.data,
      ...(parsed.data.countryCode !== undefined ? { countryCode: parsed.data.countryCode.toUpperCase() } : {}),
      ...(parsed.data.contactEmail !== undefined ? { contactEmail } : {}),
      ...(parsed.data.contactPhone !== undefined ? { contactPhone } : {}),
      updatedAt: new Date(),
    };
    const [row] = await db.update(qtoneCreatorInvitationsTable)
      .set(values)
      .where(and(
        eq(qtoneCreatorInvitationsTable.id, params.data.invitationId),
        eq(qtoneCreatorInvitationsTable.status, existing.status),
      ))
      .returning();
    if (!row) {
      res.status(404).json({ error: "Creator invitation not found." });
      return;
    }
    res.json(UpdateQtoneCreatorInvitationResponse.parse(serializeInvitation(row)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to update QTONE creator invitation");
    res.status(503).json({ error: "Creator invitation could not be updated." });
  }
});

router.get("/qtone/admin/creator-fee-payments", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    const rows = await db.select().from(qtoneCreatorFeePaymentsTable)
      .orderBy(desc(qtoneCreatorFeePaymentsTable.createdAt))
      .limit(500);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneCreatorFeePaymentsResponse.parse(rows.map((row) => ({
      id: row.id,
      feeType: row.feeType,
      countryCode: row.countryCode,
      currencyCode: row.currencyCode,
      amount: row.amountMinor,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    }))));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE creator fee report");
    res.status(503).json({ error: "Creator payment report could not be loaded." });
  }
});

export async function seedQtoneSampleInvitations(): Promise<void> {
  const createdBy = "system-seed";
  const samples: (typeof qtoneCreatorInvitationsTable.$inferInsert)[] = [
    {
      handle: "alynsano",
      displayName: "Alyn Sano",
      bio: "Official YouTube Channel of Alyn Sano. Listen to the debut album #RUMURI.",
      countryCode: "RW",
      primaryCategory: "Music",
      socialLinks: [
        { platform: "youtube", url: "https://www.youtube.com/@AlynSano" },
        { platform: "instagram", url: "https://www.instagram.com/alynsano/" },
        { platform: "x", url: "https://www.twitter.com/alynsano/" },
        { platform: "facebook", url: "https://www.facebook.com/sanoalyn/" },
        { platform: "tiktok", url: "https://www.tiktok.com/@alynsano" },
        { platform: "website", url: "https://onerpm.link/alyn-sano-rumuri" },
      ],
      createdBy,
    },
    {
      handle: "brucemelodie",
      displayName: "Bruce Melodie",
      bio: "Here on behalf of Kigali/Rwanda. African King of Sweet Melodies.",
      countryCode: "RW",
      primaryCategory: "Music",
      socialLinks: [
        { platform: "youtube", url: "https://www.youtube.com/@BruceMelodie" },
        { platform: "instagram", url: "https://www.instagram.com/brucemelodie" },
        { platform: "tiktok", url: "https://www.tiktok.com/@brucemelodie" },
        { platform: "x", url: "https://x.com/BruceMelodie" },
        { platform: "facebook", url: "https://www.facebook.com/brucemelodierw" },
        { platform: "other", url: "https://www.snapchat.com/add/bruce-melodie" },
        { platform: "website", url: "https://orcd.co/colorfulgeneration" },
      ],
      createdBy,
    },
  ];
  await db.insert(qtoneCreatorInvitationsTable).values(samples).onConflictDoNothing();
}

export default router;
