import { Router } from "express";
import { eq } from "drizzle-orm";
import { GetQtoneAdminSmsResponse, UpdateQtoneSmsSenderBody, UpdateQtoneSmsSenderResponse } from "@workspace/api-zod";
import { db, qtoneSmsSettingsTable, qtoneAdminAuditTable } from "@workspace/db";
import { getQtoneUserId, requireQtoneAdmin, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { qtoneSmsAdminOverview } from "../lib/qtone-receipt-sms";
import { isValidQtoneEmailOtpCopy, isValidQtonePhoneOtpTemplate } from "../lib/qtone-otp-message";

const router = Router();
router.get("/qtone/admin/sms", requireQtoneAdmin, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  try { res.json(GetQtoneAdminSmsResponse.parse(await qtoneSmsAdminOverview())); }
  catch { res.status(503).json({ error: "SMS configuration could not be loaded." }); }
});
router.patch("/qtone/admin/sms", requireQtoneAdmin, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open QTONE administration directly." }); return; }
  const body = UpdateQtoneSmsSenderBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Check the sender and customer OTP settings." }); return; }
  const template = body.data.phoneOtpSmsTemplate?.trim();
  const emailSubject = body.data.emailOtpSubject?.trim();
  const emailTemplate = body.data.emailOtpTemplate?.trim();
  if (template !== undefined && !isValidQtonePhoneOtpTemplate(template)) {
    res.status(400).json({ error: "The SMS must include {{code}}, fit within 160 characters, and tell customers not to share the code." }); return;
  }
  if ((emailSubject !== undefined || emailTemplate !== undefined) &&
    (emailSubject === undefined || emailTemplate === undefined || !isValidQtoneEmailOtpCopy(emailSubject, emailTemplate))) {
    res.status(400).json({ error: "The email subject must identify QTONE; its message must include {{code}} once and tell customers not to share the code." }); return;
  }
  if (body.data.phoneOtpSmsEnabled === false && body.data.phoneOtpWhatsAppEnabled === false) {
    res.status(400).json({ error: "Keep at least one phone OTP channel enabled. Email sign-in remains available." }); return;
  }
  try {
    const actorId = (await getQtoneUserId(req))!;
    await db.transaction(async tx => {
      await tx.insert(qtoneSmsSettingsTable).values({
        id: "qtone", senderId: process.env.QTONE_SMS_SENDER_ID === "BEPAY" ? "BEPAY" : "IZERE",
      }).onConflictDoNothing();
      const [previous] = await tx.select().from(qtoneSmsSettingsTable)
        .where(eq(qtoneSmsSettingsTable.id, "qtone")).for("update");
      const next = {
        senderId: body.data.senderId,
        phoneOtpSmsEnabled: body.data.phoneOtpSmsEnabled ?? previous.phoneOtpSmsEnabled,
        phoneOtpWhatsAppEnabled: body.data.phoneOtpWhatsAppEnabled ?? previous.phoneOtpWhatsAppEnabled,
        phoneOtpSmsTemplate: template ?? previous.phoneOtpSmsTemplate,
        emailOtpSubject: emailSubject ?? previous.emailOtpSubject,
        emailOtpTemplate: emailTemplate ?? previous.emailOtpTemplate,
      };
      if (previous.senderId === next.senderId &&
        previous.phoneOtpSmsEnabled === next.phoneOtpSmsEnabled &&
        previous.phoneOtpWhatsAppEnabled === next.phoneOtpWhatsAppEnabled &&
        previous.phoneOtpSmsTemplate === next.phoneOtpSmsTemplate &&
        previous.emailOtpSubject === next.emailOtpSubject &&
        previous.emailOtpTemplate === next.emailOtpTemplate) return;
      await tx.update(qtoneSmsSettingsTable).set({
        ...next, updatedBy: actorId, updatedAt: new Date(),
      }).where(eq(qtoneSmsSettingsTable.id, "qtone"));
      await tx.insert(qtoneAdminAuditTable).values({
        actorId, action: "customer_otp_settings_changed", entityType: "sms_settings", entityId: "qtone",
        beforeState: {
          senderId: previous.senderId, phoneOtpSmsEnabled: previous.phoneOtpSmsEnabled,
          phoneOtpWhatsAppEnabled: previous.phoneOtpWhatsAppEnabled,
          phoneOtpSmsTemplate: previous.phoneOtpSmsTemplate,
          emailOtpSubject: previous.emailOtpSubject,
          emailOtpTemplate: previous.emailOtpTemplate,
        },
        afterState: { ...next, ip: req.ip ?? null },
        note: "Applies to new customer phone OTP requests; active OTP challenges retain their original message.",
      });
    });
    res.json(UpdateQtoneSmsSenderResponse.parse(await qtoneSmsAdminOverview()));
  } catch { res.status(503).json({ error: "The SMS sender could not be saved. Reload settings before retrying." }); }
});
export default router;
