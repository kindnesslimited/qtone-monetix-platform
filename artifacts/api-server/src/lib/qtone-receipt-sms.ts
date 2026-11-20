import { createHash } from "node:crypto";
import { and, count, desc, eq, lt, sql, sum } from "drizzle-orm";
import { db, qtoneSmsSettingsTable, qtoneReceiptSmsTable } from "@workspace/db";
import type { SmsSender } from "./sms-http";
import { providerForSmsSender, smsConfigurationFor, submitQtoneSms } from "./qtone-sms-routing";
import { receiptSmsState } from "./qtone-utility-receipts";
import {
  DEFAULT_QTONE_EMAIL_OTP_SUBJECT,
  DEFAULT_QTONE_EMAIL_OTP_TEMPLATE,
  DEFAULT_QTONE_PHONE_OTP_TEMPLATE,
} from "./qtone-otp-message";

export async function readQtoneSmsSender(): Promise<SmsSender> {
  const [setting] = await db.select().from(qtoneSmsSettingsTable).where(eq(qtoneSmsSettingsTable.id, "qtone")).limit(1);
  if (setting) return setting.senderId;
  return process.env.QTONE_SMS_SENDER_ID === "BEPAY" ? "BEPAY" : "IZERE";
}

export async function readQtoneOtpSettings() {
  const [setting] = await db.select({
    smsEnabled: qtoneSmsSettingsTable.phoneOtpSmsEnabled,
    whatsappEnabled: qtoneSmsSettingsTable.phoneOtpWhatsAppEnabled,
    smsTemplate: qtoneSmsSettingsTable.phoneOtpSmsTemplate,
    emailSubject: qtoneSmsSettingsTable.emailOtpSubject,
    emailTemplate: qtoneSmsSettingsTable.emailOtpTemplate,
  }).from(qtoneSmsSettingsTable).where(eq(qtoneSmsSettingsTable.id, "qtone")).limit(1);
  return {
    smsEnabled: setting?.smsEnabled ?? true,
    whatsappEnabled: setting?.whatsappEnabled ?? true,
    smsTemplate: setting?.smsTemplate ?? DEFAULT_QTONE_PHONE_OTP_TEMPLATE,
    emailSubject: setting?.emailSubject ?? DEFAULT_QTONE_EMAIL_OTP_SUBJECT,
    emailTemplate: setting?.emailTemplate ?? DEFAULT_QTONE_EMAIL_OTP_TEMPLATE,
  };
}

async function reconcileStaleSms() {
  // Process restarts cannot establish whether an in-flight message was sent.
  await db.update(qtoneReceiptSmsTable).set({
    status: "unknown", failureCode: "INTERRUPTED_OUTCOME_UNKNOWN", updatedAt: new Date(),
  }).where(and(eq(qtoneReceiptSmsTable.status, "sending"), lt(qtoneReceiptSmsTable.updatedAt, new Date(Date.now() - 60_000))));
}

export async function getReceiptSmsState(orderId: string, fits: boolean) {
  await reconcileStaleSms();
  const [attempt] = await db.select().from(qtoneReceiptSmsTable).where(eq(qtoneReceiptSmsTable.orderId, orderId)).limit(1);
  const senderId = attempt?.senderId ?? await readQtoneSmsSender();
  const provider = attempt?.provider ?? providerForSmsSender(senderId);
  return {
    senderId, provider,
    ...receiptSmsState(attempt, smsConfigurationFor(senderId, provider).ready, fits),
  };
}

export async function requestReceiptSms(
  orderId: string,
  recipient: string,
  message: string,
  options: { retryFailed?: boolean } = {},
): Promise<void> {
  if (!/^2507[2389]\d{7}$/.test(recipient)) throw new Error("SMS_RECIPIENT_INVALID");
  await reconcileStaleSms();
  const [existing] = await db.select().from(qtoneReceiptSmsTable).where(eq(qtoneReceiptSmsTable.orderId, orderId)).limit(1);
  if (existing && existing.status !== "failed") return;
  const senderId = existing?.senderId ?? await readQtoneSmsSender();
  const provider = existing?.provider ?? providerForSmsSender(senderId);
  if (!smsConfigurationFor(senderId, provider).ready) throw new Error("SMS_NOT_CONFIGURED");
  const values = {
    orderId, senderId, provider, status: "sending" as const,
    messageHash: createHash("sha256").update(message).digest("hex"),
  };
  // Durable claim BEFORE contacting the gateway. Unique orderId prevents two
  // devices, double clicks, retries or deployment instances from sending twice.
  let [claimed] = await db.insert(qtoneReceiptSmsTable).values(values).onConflictDoNothing().returning();
  if (!claimed) {
    // Only a definite rejection may be retried deliberately, after a cooldown.
    if (options.retryFailed !== false) {
      [claimed] = await db.update(qtoneReceiptSmsTable).set({
        status: "sending", messageHash: values.messageHash,
        attempts: sql`${qtoneReceiptSmsTable.attempts} + 1`,
        httpStatus: null, failureCode: null, updatedAt: new Date(),
      }).where(and(
        eq(qtoneReceiptSmsTable.orderId, orderId), eq(qtoneReceiptSmsTable.status, "failed"),
        lt(qtoneReceiptSmsTable.updatedAt, new Date(Date.now() - 60_000)),
      )).returning();
    }
  }
  if (!claimed) return;
  const result = await submitQtoneSms({
    senderId: claimed.senderId, provider: claimed.provider, recipient, message,
  }).catch(() => ({ status: "failed" as const, httpStatus: null, failureCode: "SMS_PROVIDER_NOT_CONFIGURED" }));
  await db.update(qtoneReceiptSmsTable).set({ ...result, updatedAt: new Date() })
    .where(and(eq(qtoneReceiptSmsTable.id, claimed.id), eq(qtoneReceiptSmsTable.status, "sending")));
}

export async function qtoneSmsAdminOverview() {
  await reconcileStaleSms();
  const [senderId, otpSettings, grouped, summary, recent] = await Promise.all([
    readQtoneSmsSender(),
    readQtoneOtpSettings(),
    db.select({ status: qtoneReceiptSmsTable.status, total: count() }).from(qtoneReceiptSmsTable).groupBy(qtoneReceiptSmsTable.status),
    db.select({ requests: count(), attempts: sum(qtoneReceiptSmsTable.attempts) }).from(qtoneReceiptSmsTable),
    db.select().from(qtoneReceiptSmsTable).orderBy(desc(qtoneReceiptSmsTable.updatedAt)).limit(20),
  ]);
  const totals = {
    requests: Number(summary[0]?.requests ?? 0), attempts: Number(summary[0]?.attempts ?? 0),
    sending: 0, submitted: 0, failed: 0, unknown: 0,
  };
  for (const item of grouped) totals[item.status] = Number(item.total);
  const provider = providerForSmsSender(senderId);
  const config = smsConfigurationFor(senderId, provider);
  return {
    senderId, provider, configured: config.ready, httpRiskAccepted: config.httpApproved,
    phoneOtpSmsEnabled: otpSettings.smsEnabled,
    phoneOtpWhatsAppEnabled: otpSettings.whatsappEnabled,
    phoneOtpSmsTemplate: otpSettings.smsTemplate,
    emailOtpSubject: otpSettings.emailSubject,
    emailOtpTemplate: otpSettings.emailTemplate,
    providers: (["IZERE", "BEPAY"] as const).map(sender => {
      const settings = smsConfigurationFor(sender);
      return { senderId: sender, provider: providerForSmsSender(sender), configured: settings.ready, configurationMessage: settings.message };
    }),
    configurationMessage: config.message, inboundAvailable: false,
    totals, recent: recent.map(item => ({
      id: item.id, orderId: item.orderId, senderId: item.senderId, provider: item.provider, status: item.status,
      attempts: item.attempts, httpStatus: item.httpStatus, failureCode: item.failureCode,
      createdAt: item.createdAt.toISOString(), updatedAt: item.updatedAt.toISOString(),
    })),
  };
}
