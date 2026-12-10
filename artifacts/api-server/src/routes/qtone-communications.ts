import { createHash, createDecipheriv } from "node:crypto";
import { clerkClient } from "@clerk/express";
import { and, count, desc, eq, inArray, lt } from "drizzle-orm";
import { ReplitConnectors } from "@replit/connectors-sdk";
import { Router, type IRouter, type RequestHandler } from "express";
import {
  CreateQtoneAdminCommunicationCampaignBody,
  CreateQtoneAdminCommunicationCampaignResponse,
  GetQtoneAdminCommunicationsResponse,
  GetQtoneCommunicationPreferencesResponse,
  SendQtoneAdminCommunicationBatchParams,
  SendQtoneAdminCommunicationBatchResponse,
  SubmitQtoneWhatsAppAdminTemplateResponse,
  SetQtoneCommunicationPreferencesBody,
  SetQtoneCommunicationPreferencesResponse,
} from "@workspace/api-zod";
import {
  db,
  qtoneAdminCommunicationCampaignsTable,
  qtoneAdminCommunicationDeliveriesTable,
  qtoneCreatorCommunicationPreferencesTable,
  qtoneCreatorPayoutVerificationsTable,
  qtoneCreatorsTable,
} from "@workspace/db";
import {
  getQtoneCreatorForUser,
  getQtoneUserId,
  requireQtoneAdmin,
  requireQtoneCreator,
} from "../lib/qtone-auth";
import { sendQtoneAdminAnnouncement } from "../lib/email-notifications";
import { resolvePlatformMarket } from "../lib/platform-market";
import { WHATSAPP_WABA_ID, WHATSAPP_SENDER_PHONE_ID } from "../lib/qtone-whatsapp-config";
import { whatsappCampaignBlockReason } from "../lib/whatsapp-campaign-limits";

const router: IRouter = Router();
const WHATSAPP_ADMIN_TEMPLATE_NAME = "qtone_admin_notice";
const SEND_BATCH_SIZE = 20;

const safe = (handler: RequestHandler): RequestHandler => async (req, res, next) => {
  try { await handler(req, res, next); }
  catch (error) {
    req.log.error({ err: error }, "QTONE communication request failed");
    res.status(503).json({ error: "This action could not be completed. Please retry." });
  }
};

type Channel = "email" | "whatsapp" | "sms";
type DeliveryStatus = "queued" | "sending" | "accepted" | "failed";
type WhatsAppTemplateStatus = "pending" | "approved" | "unavailable";

function blankCounts() {
  return { queued: 0, accepted: 0, failed: 0, smsInbound: 0 };
}

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("QTONE session security is not configured.");
  return secret;
}

function decryptPayoutNumber(ciphertext: string): string {
  const [ivText, tagText, encryptedText] = ciphertext.split(".");
  if (!ivText || !tagText || !encryptedText) throw new Error("Invalid encrypted payout number.");
  const key = createHash("sha256").update(sessionSecret()).digest();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

async function getWhatsAppTemplateStatus(): Promise<WhatsAppTemplateStatus> {
  try {
    const response = await new ReplitConnectors().proxy(
      "whatsapp-business",
      `/v26.0/${WHATSAPP_WABA_ID}/message_templates?name=${WHATSAPP_ADMIN_TEMPLATE_NAME}`,
      { method: "GET" },
    );
    if (!response.ok) return "unavailable";
    const result = await response.json() as { data?: Array<{ name?: string; status?: string }> };
    const template = result.data?.find((item) => item.name === WHATSAPP_ADMIN_TEMPLATE_NAME);
    return template?.status === "APPROVED" ? "approved" : template ? "pending" : "unavailable";
  } catch {
    return "unavailable";
  }
}

async function campaignCounts(campaignId: string) {
  const rows = await db.select({
    channel: qtoneAdminCommunicationDeliveriesTable.channel,
    status: qtoneAdminCommunicationDeliveriesTable.status,
    total: count(),
  }).from(qtoneAdminCommunicationDeliveriesTable)
    .where(eq(qtoneAdminCommunicationDeliveriesTable.campaignId, campaignId))
    .groupBy(qtoneAdminCommunicationDeliveriesTable.channel, qtoneAdminCommunicationDeliveriesTable.status);
  const result: Record<Channel, ReturnType<typeof blankCounts>> = {
    email: blankCounts(),
    whatsapp: blankCounts(),
    sms: blankCounts(),
  };
  for (const row of rows) {
    const channel = row.channel as Channel;
    const status = row.status as DeliveryStatus;
    if (status === "sending" || status === "queued") result[channel].queued += Number(row.total);
    else result[channel][status] += Number(row.total);
  }
  return result;
}

async function campaignResponse(campaign: typeof qtoneAdminCommunicationCampaignsTable.$inferSelect) {
  return {
    id: campaign.id,
    subject: campaign.subject,
    message: campaign.message,
    channels: campaign.channels as Channel[],
    status: campaign.status,
    createdAt: campaign.createdAt.toISOString(),
    ...(await campaignCounts(campaign.id)),
  };
}

router.post("/qtone/admin/communications/whatsapp-template", requireQtoneAdmin, safe(async (req, res) => {
  const current = await getWhatsAppTemplateStatus();
  if (current === "approved") {
    res.json(SubmitQtoneWhatsAppAdminTemplateResponse.parse({
      status: "approved",
      message: "The QTONE admin WhatsApp template is approved.",
    }));
    return;
  }
  if (current === "pending") {
    res.json(SubmitQtoneWhatsAppAdminTemplateResponse.parse({
      status: "pending",
      message: "The QTONE admin WhatsApp template is awaiting Meta review.",
    }));
    return;
  }
  const response = await new ReplitConnectors().proxy(
    "whatsapp-business",
    `/v26.0/${WHATSAPP_WABA_ID}/message_templates`,
    {
      method: "POST",
      body: {
        name: WHATSAPP_ADMIN_TEMPLATE_NAME,
        language: "en",
        category: "MARKETING",
        components: [{
          type: "BODY",
          text: "QTONE administration update: {{1}}. {{2}} Reply STOP to opt out of QTONE WhatsApp notices.",
          example: {
            body_text: [["QTONE Team", "Please review your creator dashboard for an account update."]],
          },
        }],
      },
    },
  );
  const result = await response.json() as { id?: string; status?: string; error?: { code?: number } };
  if (!response.ok || !result.id) {
    req.log.warn({ providerStatus: response.status, providerCode: result.error?.code }, "Meta rejected QTONE WhatsApp template submission");
    res.status(503).json({ error: "Meta did not accept the QTONE WhatsApp template submission. Check the WhatsApp Business account and retry." });
    return;
  }
  res.json(SubmitQtoneWhatsAppAdminTemplateResponse.parse({
    status: "submitted",
    message: "The QTONE WhatsApp template was submitted. Campaign sends will unlock after Meta approves it.",
  }));
}));

router.get("/qtone/me/communication-preferences", requireQtoneCreator, safe(async (req, res) => {
  const userId = (await getQtoneUserId(req))!;
  const creator = await getQtoneCreatorForUser(userId);
  if (!creator) { res.status(403).json({ error: "A creator profile is required." }); return; }
  const [preferences] = await db.select()
    .from(qtoneCreatorCommunicationPreferencesTable)
    .where(eq(qtoneCreatorCommunicationPreferencesTable.creatorId, creator.id))
    .limit(1);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(GetQtoneCommunicationPreferencesResponse.parse({
    whatsappOptIn: preferences?.whatsappOptIn ?? false,
    whatsappAvailable: true,
    smsAvailable: false,
  }));
}));

router.put("/qtone/me/communication-preferences", requireQtoneCreator, safe(async (req, res) => {
  const parsed = SetQtoneCommunicationPreferencesBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Choose whether to receive QTONE WhatsApp notices." }); return; }
  const userId = (await getQtoneUserId(req))!;
  const creator = await getQtoneCreatorForUser(userId);
  if (!creator) { res.status(403).json({ error: "A creator profile is required." }); return; }
  const now = new Date();
  await db.insert(qtoneCreatorCommunicationPreferencesTable).values({
    creatorId: creator.id,
    userId,
    whatsappOptIn: parsed.data.whatsappOptIn,
    whatsappConsentedAt: parsed.data.whatsappOptIn ? now : null,
  }).onConflictDoUpdate({
    target: qtoneCreatorCommunicationPreferencesTable.creatorId,
    set: {
      userId,
      whatsappOptIn: parsed.data.whatsappOptIn,
      whatsappConsentedAt: parsed.data.whatsappOptIn ? now : null,
      updatedAt: now,
    },
  });
  res.setHeader("Cache-Control", "private, no-store");
  res.json(SetQtoneCommunicationPreferencesResponse.parse({
    whatsappOptIn: parsed.data.whatsappOptIn,
    whatsappAvailable: true,
    smsAvailable: false,
  }));
}));

router.get("/qtone/admin/communications", requireQtoneAdmin, safe(async (_req, res) => {
  const [creatorCountRow] = await db.select({ total: count() }).from(qtoneCreatorsTable);
  const [whatsappOptInRow] = await db.select({ total: count() })
    .from(qtoneCreatorCommunicationPreferencesTable)
    .where(eq(qtoneCreatorCommunicationPreferencesTable.whatsappOptIn, true));
  const totalsRows = await db.select({
    channel: qtoneAdminCommunicationDeliveriesTable.channel,
    status: qtoneAdminCommunicationDeliveriesTable.status,
    total: count(),
  }).from(qtoneAdminCommunicationDeliveriesTable)
    .groupBy(qtoneAdminCommunicationDeliveriesTable.channel, qtoneAdminCommunicationDeliveriesTable.status);
  const totals = {
    emailAccepted: 0, emailFailed: 0,
    whatsappAccepted: 0, whatsappFailed: 0,
    smsAccepted: 0, smsFailed: 0, smsInbound: 0,
  };
  for (const row of totalsRows) {
    const channel = row.channel as Channel;
    const status = row.status as DeliveryStatus;
    if (status === "accepted" || status === "failed") {
      totals[`${channel}${status === "accepted" ? "Accepted" : "Failed"}` as keyof typeof totals] += Number(row.total);
    }
  }
  const campaigns = await db.select().from(qtoneAdminCommunicationCampaignsTable)
    .orderBy(desc(qtoneAdminCommunicationCampaignsTable.createdAt))
    .limit(20);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(GetQtoneAdminCommunicationsResponse.parse({
    creatorCount: Number(creatorCountRow?.total ?? 0),
    emailEligible: Number(creatorCountRow?.total ?? 0),
    whatsappEligible: Number(whatsappOptInRow?.total ?? 0),
    smsSendingEnabled: false,
    smsReceivingEnabled: false,
    smsBlockReason: "This campaign composer does not send SMS. SMS is reserved for phone verification codes; utility receipt SMS is disabled. Inbound SMS is unavailable.",
    whatsappTemplateStatus: await getWhatsAppTemplateStatus(),
    totals,
    campaigns: await Promise.all(campaigns.map(campaignResponse)),
  }));
}));

router.post("/qtone/admin/communications/campaigns", requireQtoneAdmin, safe(async (req, res) => {
  const parsed = CreateQtoneAdminCommunicationCampaignBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Check the selected channels, subject, and message." }); return; }
  const channels = [...new Set(parsed.data.channels)] as Channel[];
  if (channels.includes("sms")) {
    res.status(409).json({ error: "SMS campaigns are not enabled in this composer. QTONE receipt SMS is managed separately." });
    return;
  }
  const subject = parsed.data.subject.trim();
  const message = parsed.data.message.trim();
  if (!subject || !message) { res.status(400).json({ error: "Subject and message cannot be blank." }); return; }
  if (channels.includes("whatsapp") && await getWhatsAppTemplateStatus() !== "approved") {
    res.status(409).json({ error: "WhatsApp admin notices need an approved QTONE admin-message template in Meta before they can be queued." });
    return;
  }
  const userId = (await getQtoneUserId(req))!;
  const campaign = await db.transaction(async (tx) => {
    const [created] = await tx.insert(qtoneAdminCommunicationCampaignsTable).values({
      subject,
      message,
      channels,
      createdBy: userId,
      status: "queued",
    }).returning();
    const creatorRows = await tx.select({
      id: qtoneCreatorsTable.id,
      userId: qtoneCreatorsTable.userId,
    }).from(qtoneCreatorsTable);
    const deliveries: Array<{ campaignId: string; creatorId: string; channel: Channel }> = [];
    if (channels.includes("email")) {
      for (const creator of creatorRows) deliveries.push({ campaignId: created.id, creatorId: creator.id, channel: "email" });
    }
    if (channels.includes("whatsapp")) {
      const optedIn = await tx.select({
        creatorId: qtoneCreatorCommunicationPreferencesTable.creatorId,
      }).from(qtoneCreatorCommunicationPreferencesTable)
        .where(eq(qtoneCreatorCommunicationPreferencesTable.whatsappOptIn, true));
      for (const preference of optedIn) deliveries.push({ campaignId: created.id, creatorId: preference.creatorId, channel: "whatsapp" });
    }
    // Bound each SQL statement, not the total audience or number of campaigns.
    for (let offset = 0; offset < deliveries.length; offset += 500) {
      await tx.insert(qtoneAdminCommunicationDeliveriesTable).values(deliveries.slice(offset, offset + 500)).onConflictDoNothing();
    }
    return created;
  });
  res.status(201).json(CreateQtoneAdminCommunicationCampaignResponse.parse(await campaignResponse(campaign)));
}));

router.post("/qtone/admin/communications/campaigns/:campaignId/send", requireQtoneAdmin, safe(async (req, res) => {
  const params = SendQtoneAdminCommunicationBatchParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Choose a valid campaign." }); return; }
  const [campaign] = await db.select().from(qtoneAdminCommunicationCampaignsTable)
    .where(eq(qtoneAdminCommunicationCampaignsTable.id, params.data.campaignId))
    .limit(1);
  if (!campaign) { res.status(404).json({ error: "Campaign not found." }); return; }
  if (campaign.channels.includes("sms")) {
    res.status(409).json({ error: "This campaign includes SMS, but the current gateway cannot be used safely over HTTP." });
    return;
  }
  if (campaign.channels.includes("whatsapp") && await getWhatsAppTemplateStatus() !== "approved") {
    res.status(409).json({ error: "The QTONE WhatsApp admin template is not approved yet." });
    return;
  }

  const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
  await db.update(qtoneAdminCommunicationDeliveriesTable)
    .set({ status: "failed", failureCode: "outcome_unknown", updatedAt: new Date() })
    .where(and(
      eq(qtoneAdminCommunicationDeliveriesTable.campaignId, campaign.id),
      eq(qtoneAdminCommunicationDeliveriesTable.status, "sending"),
      lt(qtoneAdminCommunicationDeliveriesTable.updatedAt, staleBefore),
    ));

  const candidates = await db.select({
    id: qtoneAdminCommunicationDeliveriesTable.id,
    creatorId: qtoneAdminCommunicationDeliveriesTable.creatorId,
    channel: qtoneAdminCommunicationDeliveriesTable.channel,
    userId: qtoneCreatorsTable.userId,
  }).from(qtoneAdminCommunicationDeliveriesTable)
    .innerJoin(qtoneCreatorsTable, eq(qtoneAdminCommunicationDeliveriesTable.creatorId, qtoneCreatorsTable.id))
    .where(and(
      eq(qtoneAdminCommunicationDeliveriesTable.campaignId, campaign.id),
      eq(qtoneAdminCommunicationDeliveriesTable.status, "queued"),
    ))
    .orderBy(qtoneAdminCommunicationDeliveriesTable.createdAt)
    .limit(SEND_BATCH_SIZE);
  const candidateIds = candidates.map((item) => item.id);
  const claimed = candidateIds.length
    ? await db.update(qtoneAdminCommunicationDeliveriesTable)
      .set({ status: "sending", updatedAt: new Date() })
      .where(and(
        inArray(qtoneAdminCommunicationDeliveriesTable.id, candidateIds),
        eq(qtoneAdminCommunicationDeliveriesTable.status, "queued"),
      ))
      .returning({ id: qtoneAdminCommunicationDeliveriesTable.id })
    : [];
  const claimedIds = new Set(claimed.map((item) => item.id));
  const batch = candidates.filter((item) => claimedIds.has(item.id));
  let accepted = 0;
  let failed = 0;
  let blockedReason: string | undefined;

  for (const [index, delivery] of batch.entries()) {
    let providerMessageId: string | null = null;
    let failureCode: string | null = null;
    let providerAttempted = false;
    try {
      if (delivery.channel === "email") {
        const user = await clerkClient.users.getUser(delivery.userId);
        const email = user.emailAddresses.find((item) => item.id === user.primaryEmailAddressId)?.emailAddress
          ?? user.emailAddresses.find((item) => item.verification?.status === "verified")?.emailAddress;
        if (!email) throw new Error("email_not_found");
        providerAttempted = true;
        await sendQtoneAdminAnnouncement(email, campaign.subject, campaign.message, resolvePlatformMarket(req));
      } else if (delivery.channel === "whatsapp") {
        const [preference] = await db.select({ optIn: qtoneCreatorCommunicationPreferencesTable.whatsappOptIn })
          .from(qtoneCreatorCommunicationPreferencesTable)
          .where(eq(qtoneCreatorCommunicationPreferencesTable.creatorId, delivery.creatorId))
          .limit(1);
        if (!preference?.optIn) throw new Error("consent_revoked");
        const [payout] = await db.select({ phoneCiphertext: qtoneCreatorPayoutVerificationsTable.phoneCiphertext })
          .from(qtoneCreatorPayoutVerificationsTable)
          .where(and(
            eq(qtoneCreatorPayoutVerificationsTable.userId, delivery.userId),
            eq(qtoneCreatorPayoutVerificationsTable.status, "verified"),
          ))
          .orderBy(desc(qtoneCreatorPayoutVerificationsTable.verifiedAt))
          .limit(1);
        if (!payout) throw new Error("no_verified_number");
        const phone = decryptPayoutNumber(payout.phoneCiphertext);
        providerAttempted = true;
        const response = await new ReplitConnectors().proxy(
          "whatsapp-business",
          `/v26.0/${WHATSAPP_SENDER_PHONE_ID}/messages`,
          {
            method: "POST",
            body: {
              messaging_product: "whatsapp",
              to: phone,
              type: "template",
              template: {
                name: WHATSAPP_ADMIN_TEMPLATE_NAME,
                language: { code: "en" },
                components: [{ type: "body", parameters: [
                  { type: "text", text: campaign.subject.slice(0, 180) },
                  { type: "text", text: campaign.message.slice(0, 1000) },
                ] }],
              },
            },
          },
        );
        const result = await response.json() as { messages?: Array<{ id?: string }>; error?: { code?: number } };
        providerMessageId = result.messages?.[0]?.id ?? null;
        if (!response.ok || !providerMessageId) {
          const providerCode = result.error?.code;
          failureCode = `whatsapp_${providerCode ?? response.status}`;
          blockedReason = whatsappCampaignBlockReason(providerCode, response.status);
          throw new Error(failureCode);
        }
      } else {
        throw new Error("sms_transport_disabled");
      }
    } catch (error) {
      if (providerAttempted && !failureCode) {
        failureCode = "outcome_unknown";
        blockedReason = "A provider request did not complete reliably. Review its outcome before resuming; it will not be retried automatically.";
      }
      failureCode = failureCode ?? (error instanceof Error && /^[a-z_]+$/.test(error.message)
        ? error.message
        : "send_failed");
      req.log.warn({ deliveryId: delivery.id, channel: delivery.channel, failureCode }, "QTONE campaign delivery failed");
    }
    if (failureCode) {
      failed += 1;
      await db.update(qtoneAdminCommunicationDeliveriesTable)
        .set({ status: "failed", failureCode, updatedAt: new Date() })
        .where(eq(qtoneAdminCommunicationDeliveriesTable.id, delivery.id));
    } else {
      accepted += 1;
      await db.update(qtoneAdminCommunicationDeliveriesTable)
        .set({ status: "accepted", providerMessageId, failureCode: null, updatedAt: new Date() })
        .where(eq(qtoneAdminCommunicationDeliveriesTable.id, delivery.id));
    }
    if (blockedReason) {
      // We claimed this batch, but have not contacted providers for these rows.
      // Release only our own unsent claims; never retry the failed/unknown send.
      const unsentIds = batch.slice(index + 1).map(item => item.id);
      if (unsentIds.length) await db.update(qtoneAdminCommunicationDeliveriesTable)
        .set({ status: "queued", updatedAt: new Date() })
        .where(and(
          inArray(qtoneAdminCommunicationDeliveriesTable.id, unsentIds),
          eq(qtoneAdminCommunicationDeliveriesTable.status, "sending"),
        ));
      break;
    }
  }

  const [remainingRow] = await db.select({ total: count() })
    .from(qtoneAdminCommunicationDeliveriesTable)
    .where(and(
      eq(qtoneAdminCommunicationDeliveriesTable.campaignId, campaign.id),
      inArray(qtoneAdminCommunicationDeliveriesTable.status, ["queued", "sending"]),
    ));
  const [failedRow] = await db.select({ total: count() })
    .from(qtoneAdminCommunicationDeliveriesTable)
    .where(and(
      eq(qtoneAdminCommunicationDeliveriesTable.campaignId, campaign.id),
      eq(qtoneAdminCommunicationDeliveriesTable.status, "failed"),
    ));
  const remaining = Number(remainingRow?.total ?? 0);
  await db.update(qtoneAdminCommunicationCampaignsTable)
    .set({
      status: blockedReason ? "blocked" : remaining > 0 ? "sending" : Number(failedRow?.total ?? 0) > 0 ? "partial" : "complete",
      updatedAt: new Date(),
    })
    .where(eq(qtoneAdminCommunicationCampaignsTable.id, campaign.id));
  res.json(SendQtoneAdminCommunicationBatchResponse.parse({ accepted, failed, remaining, blockedReason }));
}));

export default router;
