import { createHmac, randomInt, randomUUID } from "node:crypto";
import { and, count, eq, gt, sql } from "drizzle-orm";
import { db, qtoneAuthChallengesTable } from "@workspace/db";
import { readQtoneOtpSettings, readQtoneSmsSender } from "./qtone-receipt-sms";
import { providerForSmsSender, submitQtoneSms } from "./qtone-sms-routing";
import { renderQtonePhoneOtpMessage } from "./qtone-otp-message";
import { canonicalWhatsAppPhone } from "./whatsapp-provider-state";
import { readMonetixWhatsAppProvider, submitMonetixWhatsAppOtp } from "./monetix-whatsapp-cloud";

export function phoneIdentityHash(value: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("Sign-in security is not configured.");
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function normalizeMemberPhone(input: unknown): string | null {
  if (typeof input !== "string" || !/^[+\d\s().-]+$/.test(input)) return null;
  let phone = input.replace(/\D/g, "");
  if (/^07\d{8}$/.test(phone)) phone = `250${phone.slice(1)}`;
  return /^2507[2389]\d{7}$/.test(phone) ? phone : null;
}

export function normalizeMonetixPhone(input: unknown): string | null {
  if (typeof input !== "string" || !/^[+\d\s().-]+$/.test(input)) return null;
  const phone = canonicalWhatsAppPhone(input);
  return phone && !phone.startsWith("+250") ? phone : null;
}

export async function createQtonePhoneChallenge(input: {
  phone: string; ip: string; linkUserId?: string; utilityOrderId?: string; channel?: "sms" | "whatsapp";
}, sendSms: typeof submitQtoneSms = submitQtoneSms) {
  const channel = input.channel ?? "sms";
  const otpSettings = await readQtoneOtpSettings();
  if ((channel === "sms" && !otpSettings.smsEnabled) ||
    (channel === "whatsapp" && !otpSettings.whatsappEnabled)) {
    return { error: `QTONE phone verification by ${channel === "whatsapp" ? "WhatsApp" : "SMS"} is currently unavailable. Choose another sign-in method.`, status: 503 as const };
  }
  if (channel === "whatsapp" && !(await readMonetixWhatsAppProvider()).otpAvailable) {
    return { error: "The shared Monetix WhatsApp sender is unavailable. Choose SMS or try later.", status: 503 as const };
  }
  const now = new Date();
  const since = new Date(now.getTime() - 60 * 60_000);
  const identifierHash = phoneIdentityHash(`phone:${input.phone}`);
  const requestIpHash = phoneIdentityHash(`phone-signin-ip:${input.ip}`);
  // Serialize rate checks across workers without storing raw IP addresses.
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${requestIpHash}))`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${identifierHash}))`);
    const [byPhone] = await tx.select({ n: count() }).from(qtoneAuthChallengesTable)
      .where(and(eq(qtoneAuthChallengesTable.identifierHash, identifierHash), gt(qtoneAuthChallengesTable.createdAt, since)));
    const [byIp] = await tx.select({ n: count() }).from(qtoneAuthChallengesTable)
      .where(and(eq(qtoneAuthChallengesTable.requestIpHash, requestIpHash), gt(qtoneAuthChallengesTable.createdAt, since)));
    const [recent] = await tx.select({ id: qtoneAuthChallengesTable.id }).from(qtoneAuthChallengesTable)
      .where(and(eq(qtoneAuthChallengesTable.identifierHash, identifierHash),
        gt(qtoneAuthChallengesTable.createdAt, new Date(now.getTime() - 60_000)))).limit(1);
    if (byPhone!.n >= 5 || byIp!.n >= 15 || recent) {
      return { error: "Please wait before requesting another SMS code.", status: 429 as const };
    }
    const id = randomUUID();
    const code = String(randomInt(100000, 1000000));
    const expiresAt = new Date(now.getTime() + 10 * 60_000);
    await tx.insert(qtoneAuthChallengesTable).values({
      id, method: "phone", identifier: input.phone, identifierHash,
      deliveryChannel: channel,
      codeHash: phoneIdentityHash(`qtone-otp:${id}:${code}`), status: "sending_sms",
      expiresAt, requestIpHash, linkUserId: input.linkUserId, utilityOrderId: input.utilityOrderId,
    });
    const senderId = await readQtoneSmsSender();
    let submitted = false;
    try {
      if (channel === "whatsapp") {
        submitted = (await submitMonetixWhatsAppOtp(input.phone, code)).accepted;
      } else {
        const result = await sendSms({
          senderId, provider: providerForSmsSender(senderId), recipient: input.phone,
          message: renderQtonePhoneOtpMessage(otpSettings.smsTemplate, code),
        });
        submitted = result.status === "submitted";
      }
    } catch { /* Failed or uncertain sends never activate a sign-in challenge. */ }
    await tx.update(qtoneAuthChallengesTable).set({
      status: submitted ? "awaiting_otp" : "failed", updatedAt: new Date(),
    }).where(eq(qtoneAuthChallengesTable.id, id));
    if (!submitted) return { error: `The ${channel === "whatsapp" ? "WhatsApp" : "SMS"} code could not be confirmed as sent. Please try again later.`, status: 503 as const };
    return { challengeId: id, expiresAt: expiresAt.toISOString(), message: `Enter the ${channel === "whatsapp" ? "WhatsApp" : "SMS"} code. It expires in 10 minutes.` };
  });
}

/** The approved Monetix sender carries OTP only; QTONE/Monetix identities stay separate. */
export async function createMonetixPhoneChallenge(input: {
  phone: string; ip: string; linkUserId?: string;
}) {
  if (!(await readMonetixWhatsAppProvider()).otpAvailable) {
    return { error: "Monetix WhatsApp OTP is not ready. Choose email sign-in or try later.", status: 503 as const };
  }
  const now = new Date();
  const since = new Date(now.getTime() - 60 * 60_000);
  const identifierHash = phoneIdentityHash(`phone:${input.phone}`);
  const requestIpHash = phoneIdentityHash(`phone-signin-ip:${input.ip}`);
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${requestIpHash}))`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${identifierHash}))`);
    const [byPhone] = await tx.select({ n: count() }).from(qtoneAuthChallengesTable)
      .where(and(eq(qtoneAuthChallengesTable.identifierHash, identifierHash), gt(qtoneAuthChallengesTable.createdAt, since)));
    const [byIp] = await tx.select({ n: count() }).from(qtoneAuthChallengesTable)
      .where(and(eq(qtoneAuthChallengesTable.requestIpHash, requestIpHash), gt(qtoneAuthChallengesTable.createdAt, since)));
    const [recent] = await tx.select({ id: qtoneAuthChallengesTable.id }).from(qtoneAuthChallengesTable)
      .where(and(eq(qtoneAuthChallengesTable.identifierHash, identifierHash),
        gt(qtoneAuthChallengesTable.createdAt, new Date(now.getTime() - 60_000)))).limit(1);
    if (byPhone!.n >= 5 || byIp!.n >= 15 || recent) {
      return { error: "Please wait before requesting another WhatsApp code.", status: 429 as const };
    }
    const id = randomUUID();
    const code = String(randomInt(100000, 1000000));
    const expiresAt = new Date(now.getTime() + 10 * 60_000);
    await tx.insert(qtoneAuthChallengesTable).values({
      id, method: "phone", identifier: input.phone, identifierHash,
      deliveryChannel: "whatsapp",
      codeHash: phoneIdentityHash(`qtone-otp:${id}:${code}`), status: "sending_sms",
      expiresAt, requestIpHash, linkUserId: input.linkUserId,
    });
    let submitted = false;
    try { submitted = (await submitMonetixWhatsAppOtp(input.phone, code)).accepted; }
    catch { /* An uncertain provider send never activates a sign-in challenge. */ }
    await tx.update(qtoneAuthChallengesTable).set({
      status: submitted ? "awaiting_otp" : "failed", updatedAt: new Date(),
    }).where(eq(qtoneAuthChallengesTable.id, id));
    if (!submitted) return { error: "WhatsApp could not confirm the code was sent. Please try again later.", status: 503 as const };
    return { challengeId: id, expiresAt: expiresAt.toISOString(), message: "Enter the WhatsApp code. It expires in 10 minutes." };
  });
}
