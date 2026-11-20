import { createHash, createDecipheriv, randomUUID } from "node:crypto";
import { getAuth } from "@clerk/express";
import { ReplitConnectors } from "@replit/connectors-sdk";
import { creatorFundingNumber } from "../lib/company-policy-service";
import { reservedCreatorExchange } from "../lib/fund-exchange";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateQtoneMyCashoutBody,
  CreateQtoneMyCashoutResponse,
  GetQtoneMyCashoutsResponse,
  ListQtoneAdminCashoutsResponse,
  RefreshQtoneAdminCashoutParams,
  RefreshQtoneAdminCashoutResponse,
  StartQtoneAdminCashoutBody,
  StartQtoneAdminCashoutParams,
} from "@workspace/api-zod";
import {
  db,
  qtoneAdminAuditTable,
  qtoneCreatorCashoutAllocationsTable,
  qtoneCreatorCashoutRequestsTable,
  qtoneCreatorPeriodRewardsTable,
  qtoneCreatorPayoutVerificationsTable,
  qtoneCreatorsTable,
  qtoneRewardPeriodsTable,
} from "@workspace/db";
import { resolveBeSoftEndpoints } from "../lib/besoft";
import { getQtoneCreatorForUser, getQtoneUserId, requireQtoneAdmin, requireQtoneCreator } from "../lib/qtone-auth";
import { beSoftRequest } from "../lib/paid-radio";
import { notifyQtoneAdminCashout } from "../lib/email-notifications";
import { WHATSAPP_WABA_ID, WHATSAPP_SENDER_PHONE_ID } from "../lib/qtone-whatsapp-config";
import { batchEvidence } from "../lib/cashout-batch-evidence";
import { creatorFundCashoutAvailableRwf } from "../lib/qtone-creator-fund";
import { liveCreatorRewards, releaseLiveCreatorRewards } from "../lib/qtone-live-rewards";

const router: IRouter = Router();
const OPEN_REQUEST_STATUSES = ["requested", "starting", "awaiting_debit", "processing", "review"] as const;
const ALLOCATING_STATUSES = [...OPEN_REQUEST_STATUSES, "paid"] as const;
const WHATSAPP_TEMPLATE = "qtone_admin_notice";

type CashoutStatus = typeof qtoneCreatorCashoutRequestsTable.$inferSelect.status;

function getActor(req: Parameters<typeof getAuth>[0]): string {
  return getAuth(req).userId ?? "unknown";
}

function normalizeRwandaNumber(value: string): string {
  return value.replace(/\D/g, "");
}

function isRwandaNumber(value: string): boolean {
  return /^2507\d{8}$/.test(value);
}

function decryptPhone(ciphertext: string): string {
  const [ivText, tagText, encryptedText] = ciphertext.split(".");
  const secret = process.env.SESSION_SECRET;
  if (!ivText || !tagText || !encryptedText || !secret) {
    throw new Error("Payout number could not be decrypted.");
  }
  const key = createHash("sha256").update(secret).digest();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

async function getAllocationRows(rewardIds: string[]) {
  if (!rewardIds.length) return [];
  return db.select({
    rewardId: qtoneCreatorCashoutAllocationsTable.rewardId,
    amountMinor: qtoneCreatorCashoutAllocationsTable.amountMinor,
    status: qtoneCreatorCashoutRequestsTable.status,
  }).from(qtoneCreatorCashoutAllocationsTable)
    .innerJoin(
      qtoneCreatorCashoutRequestsTable,
      eq(qtoneCreatorCashoutAllocationsTable.cashoutRequestId, qtoneCreatorCashoutRequestsTable.id),
    )
    .where(and(
      inArray(qtoneCreatorCashoutAllocationsTable.rewardId, rewardIds),
      inArray(qtoneCreatorCashoutRequestsTable.status, ALLOCATING_STATUSES),
    ));
}

async function getCreatorCashoutSummary(userId: string, creatorId: string) {
  const rewards = await db.select({
    id: qtoneCreatorPeriodRewardsTable.id,
    amountMinor: qtoneCreatorPeriodRewardsTable.amountMinor,
  }).from(qtoneCreatorPeriodRewardsTable)
    .innerJoin(qtoneRewardPeriodsTable, eq(qtoneCreatorPeriodRewardsTable.periodId, qtoneRewardPeriodsTable.id))
    .where(and(
      eq(qtoneCreatorPeriodRewardsTable.creatorId, creatorId),
      eq(qtoneCreatorPeriodRewardsTable.status, "available"),
      eq(qtoneRewardPeriodsTable.countryCode, "RW"),
      eq(qtoneRewardPeriodsTable.currencyCode, "RWF"),
    ));
  const allocations = await getAllocationRows(rewards.map((reward) => reward.id));
  const usedByReward = new Map<string, number>();
  for (const allocation of allocations) {
    usedByReward.set(
      allocation.rewardId,
      (usedByReward.get(allocation.rewardId) ?? 0) + allocation.amountMinor,
    );
  }
  const rewardAvailableMinor = rewards.reduce(
    (sum, reward) => sum + Math.max(0, reward.amountMinor - (usedByReward.get(reward.id) ?? 0)),
    0,
  );
  const fundedAvailableMinor = await db.transaction(tx => creatorFundCashoutAvailableRwf(tx));
  const live = await db.transaction(tx => liveCreatorRewards(tx));
  const liveShare = live.allocations.find(row => row.creatorId === creatorId)?.amountMinor ?? 0;
  const availableMinor = Math.min(Math.max(0, rewardAvailableMinor + liveShare - await reservedCreatorExchange(db, creatorId, "RWF")), fundedAvailableMinor);
  const [payout] = await db.select({
    id: qtoneCreatorPayoutVerificationsTable.id,
    phoneCiphertext: qtoneCreatorPayoutVerificationsTable.phoneCiphertext,
  }).from(qtoneCreatorPayoutVerificationsTable)
    .where(and(
      eq(qtoneCreatorPayoutVerificationsTable.userId, userId),
      eq(qtoneCreatorPayoutVerificationsTable.countryCode, "RW"),
      eq(qtoneCreatorPayoutVerificationsTable.currencyCode, "RWF"),
      eq(qtoneCreatorPayoutVerificationsTable.status, "verified"),
      eq(qtoneCreatorPayoutVerificationsTable.payoutMethod, "mtn_momo_disbursement"),
    ))
    .orderBy(desc(qtoneCreatorPayoutVerificationsTable.verifiedAt))
    .limit(1);
  let payoutNumberMasked: string | null = null;
  if (payout) {
    const phone = normalizeRwandaNumber(decryptPhone(payout.phoneCiphertext));
    payoutNumberMasked = `••••${phone.slice(-4)}`;
  }
  const requests = await db.select().from(qtoneCreatorCashoutRequestsTable)
    .where(eq(qtoneCreatorCashoutRequestsTable.creatorId, creatorId))
    .orderBy(desc(qtoneCreatorCashoutRequestsTable.requestedAt))
    .limit(500);
  return GetQtoneMyCashoutsResponse.parse({
    availableMinor,
    minimumAmountMinor: 1,
    currencyCode: "RWF",
    payoutVerified: Boolean(payout),
    payoutNumberMasked,
    smsAvailable: false,
    requests: requests.map((request) => ({
      id: request.id,
      amountMinor: request.amountMinor,
      currencyCode: "RWF",
      status: request.status,
      requestedAt: request.requestedAt.toISOString(),
      paidAt: request.paidAt?.toISOString() ?? null,
      emailNotificationStatus: request.emailNotificationStatus,
      whatsappNotificationStatus: request.whatsappNotificationStatus,
      smsNotificationStatus: request.smsNotificationStatus,
      providerTransactionId: request.providerTransactionId,
      batchId: request.batchId,
      creditTransactionId: request.creditTransactionId,
      failureCode: request.failureCode,
    })),
  });
}

async function whatsappTemplateApproved(): Promise<boolean> {
  try {
    const response = await new ReplitConnectors().proxy(
      "whatsapp-business",
      `/v26.0/${WHATSAPP_WABA_ID}/message_templates?name=${WHATSAPP_TEMPLATE}`,
      { method: "GET" },
    );
    if (!response.ok) return false;
    const body = await response.json() as { data?: Array<{ name?: string; status?: string }> };
    return body.data?.some((item) => item.name === WHATSAPP_TEMPLATE && item.status === "APPROVED") ?? false;
  } catch {
    return false;
  }
}

async function sendCashoutAdminWhatsApp(to: string, creatorName: string, amountMinor: number, requestId: string): Promise<string> {
  if (!await whatsappTemplateApproved()) return "template_unapproved";
  try {
    const response = await new ReplitConnectors().proxy(
      "whatsapp-business",
      `/v26.0/${WHATSAPP_SENDER_PHONE_ID}/messages`,
      {
        method: "POST",
        body: {
          messaging_product: "whatsapp",
          to,
          type: "template",
          template: {
            name: WHATSAPP_TEMPLATE,
            language: { code: "en" },
            components: [{
              type: "body",
              parameters: [
                { type: "text", text: "Creator cash-out request" },
                { type: "text", text: `${creatorName} requested ${amountMinor} RWF. Request ${requestId}. Review it in QTONE Admin.` },
              ],
            }],
          },
        },
      },
    );
    const body = await response.json() as { messages?: Array<{ id?: string }> };
    return response.ok && body.messages?.[0]?.id ? "accepted" : "failed";
  } catch {
    return "failed";
  }
}

export async function markCashoutPaid(requestId: string, actorId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [request] = await tx.select().from(qtoneCreatorCashoutRequestsTable)
      .where(eq(qtoneCreatorCashoutRequestsTable.id, requestId))
      .for("update")
      .limit(1);
    if (!request || !OPEN_REQUEST_STATUSES.includes(request.status as typeof OPEN_REQUEST_STATUSES[number])) return;
    const [paid] = await tx.update(qtoneCreatorCashoutRequestsTable).set({
      status: "paid",
      paidAt: new Date(),
      failureCode: null,
      updatedAt: new Date(),
    }).where(eq(qtoneCreatorCashoutRequestsTable.id, requestId)).returning();
    const allocations = await tx.select().from(qtoneCreatorCashoutAllocationsTable)
      .where(eq(qtoneCreatorCashoutAllocationsTable.cashoutRequestId, requestId));
    for (const allocation of allocations) {
      const related = await tx.select({
        amountMinor: qtoneCreatorCashoutAllocationsTable.amountMinor,
        requestStatus: qtoneCreatorCashoutRequestsTable.status,
      }).from(qtoneCreatorCashoutAllocationsTable)
        .innerJoin(
          qtoneCreatorCashoutRequestsTable,
          eq(qtoneCreatorCashoutAllocationsTable.cashoutRequestId, qtoneCreatorCashoutRequestsTable.id),
        )
        .where(and(
          eq(qtoneCreatorCashoutAllocationsTable.rewardId, allocation.rewardId),
          eq(qtoneCreatorCashoutRequestsTable.status, "paid"),
        ));
      const paidMinor = related.reduce((sum, row) => sum + row.amountMinor, 0);
      const [reward] = await tx.select().from(qtoneCreatorPeriodRewardsTable)
        .where(eq(qtoneCreatorPeriodRewardsTable.id, allocation.rewardId))
        .limit(1);
      if (reward && paidMinor >= reward.amountMinor && reward.status === "available") {
        await tx.update(qtoneCreatorPeriodRewardsTable).set({
          status: "paid",
          paidAt: new Date(),
          updatedBy: actorId,
          updatedAt: new Date(),
        }).where(eq(qtoneCreatorPeriodRewardsTable.id, reward.id));
      }
    }
    await tx.insert(qtoneAdminAuditTable).values({
      actorId,
      action: "creator_cashout_paid",
      entityType: "creator_cashout",
      entityId: requestId,
      beforeState: request,
      afterState: paid,
      note: "BeSoft confirmed the debit-and-credit settlement.",
    });
  });
}

async function updateProviderStatus(
  requestId: string,
  actorId: string,
  providerBody: unknown,
): Promise<CashoutStatus> {
  const [request] = await db.select().from(qtoneCreatorCashoutRequestsTable)
    .where(eq(qtoneCreatorCashoutRequestsTable.id, requestId)).limit(1);
  if (!request) throw new Error("Cash-out not found.");
  if (request.status === "paid" || request.status === "failed") return request.status;
  const [payout] = await db.select().from(qtoneCreatorPayoutVerificationsTable)
    .where(eq(qtoneCreatorPayoutVerificationsTable.id, request.payoutVerificationId)).limit(1);
  const payer = await creatorFundingNumber();
  const evidence = batchEvidence({
    payer: payer ? normalizeRwandaNumber(payer) : "",
    debitKey: `${request.providerIdempotencyKey}-debit`,
    total: request.amountMinor,
    credits: [{
      requestId, amountMinor: request.amountMinor,
      payee: payout ? normalizeRwandaNumber(decryptPhone(payout.phoneCiphertext)) : "",
      key: `${request.providerIdempotencyKey}-credit`,
      reference: request.creditTransactionId,
    }],
  }, [providerBody]);
  const credit = evidence.credits[0];
  if (!evidence.hasFee && evidence.debit.state === "failed" && ["unknown", "failed"].includes(credit.state)) {
    await db.update(qtoneCreatorCashoutRequestsTable).set({
      status: "failed",
      failureCode: "provider_failed",
      updatedAt: new Date(),
    }).where(and(
      eq(qtoneCreatorCashoutRequestsTable.id, requestId),
      inArray(qtoneCreatorCashoutRequestsTable.status, OPEN_REQUEST_STATUSES),
    ));
    return "failed";
  }
  if (!evidence.hasFee && evidence.debit.state === "paid" && credit.state === "paid" && credit.reference) {
    await db.update(qtoneCreatorCashoutRequestsTable).set({ creditTransactionId: credit.reference })
      .where(eq(qtoneCreatorCashoutRequestsTable.id, requestId));
    await markCashoutPaid(requestId, actorId);
    return "paid";
  }
  const status: CashoutStatus = evidence.hasFee ? "review" : evidence.debit.state === "pending"
    ? "awaiting_debit"
    : evidence.debit.state === "paid" && credit.state === "pending"
      ? "processing"
      : "review";
  await db.update(qtoneCreatorCashoutRequestsTable).set({
    status,
    updatedAt: new Date(),
  }).where(and(
    eq(qtoneCreatorCashoutRequestsTable.id, requestId),
    inArray(qtoneCreatorCashoutRequestsTable.status, OPEN_REQUEST_STATUSES),
  ));
  return status;
}

async function getAdminCashout(requestId: string) {
  const [row] = await db.select({
    request: qtoneCreatorCashoutRequestsTable,
    creatorName: qtoneCreatorsTable.displayName,
    creatorHandle: qtoneCreatorsTable.handle,
    payoutCiphertext: qtoneCreatorPayoutVerificationsTable.phoneCiphertext,
  }).from(qtoneCreatorCashoutRequestsTable)
    .innerJoin(qtoneCreatorsTable, eq(qtoneCreatorCashoutRequestsTable.creatorId, qtoneCreatorsTable.id))
    .innerJoin(
      qtoneCreatorPayoutVerificationsTable,
      eq(qtoneCreatorCashoutRequestsTable.payoutVerificationId, qtoneCreatorPayoutVerificationsTable.id),
    )
    .where(eq(qtoneCreatorCashoutRequestsTable.id, requestId))
    .limit(1);
  if (!row) return null;
  const payer = await creatorFundingNumber();
  return {
    id: row.request.id,
    creatorName: row.creatorName,
    creatorHandle: row.creatorHandle,
    payoutNumber: decryptPhone(row.payoutCiphertext),
    payerNumber: payer ? normalizeRwandaNumber(payer) : null,
    amountMinor: row.request.amountMinor,
    currencyCode: "RWF" as const,
    status: row.request.status,
    requestedAt: row.request.requestedAt.toISOString(),
    emailNotificationStatus: row.request.emailNotificationStatus,
    whatsappNotificationStatus: row.request.whatsappNotificationStatus,
    smsNotificationStatus: row.request.smsNotificationStatus,
    providerTransactionId: row.request.providerTransactionId,
    batchId: row.request.batchId,
    creditTransactionId: row.request.creditTransactionId,
    failureCode: row.request.failureCode,
  };
}

router.get("/qtone/me/cashouts", requireQtoneCreator, async (req, res): Promise<void> => {
  try {
    const userId = await getQtoneUserId(req);
    const creator = userId ? await getQtoneCreatorForUser(userId) : null;
    if (!userId || !creator) {
      res.status(403).json({ error: "An active creator profile is required." });
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.json(await getCreatorCashoutSummary(userId, creator.id));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE cash-out requests");
    res.status(503).json({ error: "Cash-out details could not be loaded." });
  }
});

router.post("/qtone/me/cashouts", requireQtoneCreator, async (req, res): Promise<void> => {
  const parsed = CreateQtoneMyCashoutBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a whole RWF amount of at least 1." });
    return;
  }
  if (!Number.isSafeInteger(parsed.data.amountMinor)) {
    res.status(400).json({ error: "Enter a valid whole RWF amount." });
    return;
  }
  try {
    const userId = await getQtoneUserId(req);
    const creator = userId ? await getQtoneCreatorForUser(userId) : null;
    if (!userId || !creator) {
      res.status(403).json({ error: "An active creator profile is required." });
      return;
    }
    const [payout] = await db.select().from(qtoneCreatorPayoutVerificationsTable)
      .where(and(
        eq(qtoneCreatorPayoutVerificationsTable.userId, userId),
        eq(qtoneCreatorPayoutVerificationsTable.countryCode, "RW"),
        eq(qtoneCreatorPayoutVerificationsTable.currencyCode, "RWF"),
        eq(qtoneCreatorPayoutVerificationsTable.payoutMethod, "mtn_momo_disbursement"),
        eq(qtoneCreatorPayoutVerificationsTable.status, "verified"),
      ))
      .orderBy(desc(qtoneCreatorPayoutVerificationsTable.verifiedAt))
      .limit(1);
    if (!payout) {
      res.status(403).json({ error: "Verify a Rwanda RWF payout number before requesting a cash-out." });
      return;
    }

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-fund-cashouts'))`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-fund-rewards'))`);
      await tx.select({ id: qtoneCreatorsTable.id }).from(qtoneCreatorsTable)
        .where(eq(qtoneCreatorsTable.id, creator.id))
        .for("update")
        .limit(1);
      const [duplicate] = await tx.select().from(qtoneCreatorCashoutRequestsTable)
        .where(and(
          eq(qtoneCreatorCashoutRequestsTable.userId, userId),
          eq(qtoneCreatorCashoutRequestsTable.idempotencyKey, parsed.data.idempotencyKey),
        ))
        .limit(1);
      if (duplicate) {
        if (duplicate.amountMinor !== parsed.data.amountMinor) return { kind: "idempotency_conflict" as const };
        return { kind: "existing" as const, request: duplicate };
      }
      const [open] = await tx.select({ id: qtoneCreatorCashoutRequestsTable.id })
        .from(qtoneCreatorCashoutRequestsTable)
        .where(and(
          eq(qtoneCreatorCashoutRequestsTable.creatorId, creator.id),
          inArray(qtoneCreatorCashoutRequestsTable.status, OPEN_REQUEST_STATUSES),
        ))
        .limit(1);
      if (open) return { kind: "open_request" as const };
      if (parsed.data.amountMinor > await creatorFundCashoutAvailableRwf(tx)) {
        return { kind: "insufficient_fund" as const };
      }

      const rewards = await tx.select({
        id: qtoneCreatorPeriodRewardsTable.id,
        amountMinor: qtoneCreatorPeriodRewardsTable.amountMinor,
      }).from(qtoneCreatorPeriodRewardsTable)
        .innerJoin(qtoneRewardPeriodsTable, eq(qtoneCreatorPeriodRewardsTable.periodId, qtoneRewardPeriodsTable.id))
        .where(and(
          eq(qtoneCreatorPeriodRewardsTable.creatorId, creator.id),
          eq(qtoneCreatorPeriodRewardsTable.status, "available"),
          eq(qtoneRewardPeriodsTable.countryCode, "RW"),
          eq(qtoneRewardPeriodsTable.currencyCode, "RWF"),
        ))
        .orderBy(qtoneRewardPeriodsTable.periodStart)
        .for("update");
      const rewardIds = rewards.map((reward) => reward.id);
      const usedRows = rewardIds.length
        ? await tx.select({
            rewardId: qtoneCreatorCashoutAllocationsTable.rewardId,
            amountMinor: qtoneCreatorCashoutAllocationsTable.amountMinor,
          }).from(qtoneCreatorCashoutAllocationsTable)
            .innerJoin(
              qtoneCreatorCashoutRequestsTable,
              eq(qtoneCreatorCashoutAllocationsTable.cashoutRequestId, qtoneCreatorCashoutRequestsTable.id),
            )
            .where(and(
              inArray(qtoneCreatorCashoutAllocationsTable.rewardId, rewardIds),
              inArray(qtoneCreatorCashoutRequestsTable.status, ALLOCATING_STATUSES),
            ))
        : [];
      const used = new Map<string, number>();
      for (const row of usedRows) used.set(row.rewardId, (used.get(row.rewardId) ?? 0) + row.amountMinor);
      const reservedExchange = await reservedCreatorExchange(tx, creator.id, "RWF");
      let unreservedRewards = rewards.reduce((sum, reward) => sum + Math.max(0, reward.amountMinor - (used.get(reward.id) ?? 0)), 0);
      if (parsed.data.amountMinor > unreservedRewards - reservedExchange) {
        const live = await liveCreatorRewards(tx);
        const share = live.allocations.find(row => row.creatorId === creator.id)?.amountMinor ?? 0;
        if (parsed.data.amountMinor > unreservedRewards + share - reservedExchange) return { kind: "insufficient_balance" as const };
        const released = await releaseLiveCreatorRewards(tx, live, userId);
        rewards.push(...released.filter(row => row.creatorId === creator.id).map(row => ({
          id: row.id, amountMinor: row.amountMinor,
        })));
        unreservedRewards += share;
      }
      let remaining = parsed.data.amountMinor;
      const allocations: Array<{ rewardId: string; amountMinor: number }> = [];
      for (const reward of rewards) {
        const available = Math.max(0, reward.amountMinor - (used.get(reward.id) ?? 0));
        const allocation = Math.min(available, remaining);
        if (allocation > 0) allocations.push({ rewardId: reward.id, amountMinor: allocation });
        remaining -= allocation;
        if (remaining === 0) break;
      }
      if (remaining > 0) return { kind: "insufficient_balance" as const };
      const [request] = await tx.insert(qtoneCreatorCashoutRequestsTable).values({
        creatorId: creator.id,
        userId,
        payoutVerificationId: payout.id,
        amountMinor: parsed.data.amountMinor,
        currencyCode: "RWF",
        status: "requested",
        idempotencyKey: parsed.data.idempotencyKey,
        providerIdempotencyKey: `qtone-cashout-${randomUUID()}`,
        emailNotificationStatus: "queued",
        whatsappNotificationStatus: "queued",
        smsNotificationStatus: "unavailable",
      }).returning();
      await tx.insert(qtoneCreatorCashoutAllocationsTable).values(
        allocations.map((allocation) => ({ ...allocation, cashoutRequestId: request.id })),
      );
      await tx.insert(qtoneAdminAuditTable).values({
        actorId: userId,
        action: "creator_cashout_requested",
        entityType: "creator_cashout",
        entityId: request.id,
        beforeState: null,
        afterState: { amountMinor: request.amountMinor, currencyCode: request.currencyCode, status: request.status },
        note: "Creator requested a cash-out from available Rwanda earnings.",
      });
      return { kind: "created" as const, request };
    });
    if (result.kind === "open_request") {
      res.status(409).json({ error: "You already have a cash-out request awaiting review or payment." });
      return;
    }
    if (result.kind === "insufficient_balance") {
      res.status(409).json({ error: "The requested amount is above your available RWF earnings." });
      return;
    }
    if (result.kind === "insufficient_fund") {
      res.status(409).json({ error: "The Creator Fund does not yet have enough confirmed funds for this request." });
      return;
    }
    if (result.kind === "idempotency_conflict") {
      res.status(409).json({ error: "This request key was already used for a different amount." });
      return;
    }

    if (result.kind === "created") {
      const creatorLabel = `${creator.displayName} (@${creator.handle})`;
      let emailStatus = "failed";
      try {
        await notifyQtoneAdminCashout(
          "Creator cash-out request",
          `${creatorLabel} requested ${result.request.amountMinor} RWF.\nRequest: ${result.request.id}\nOpen QTONE Admin → Finance → Cash-outs to review.`,
        );
        emailStatus = "accepted";
      } catch {
        req.log.warn({ cashoutId: result.request.id }, "QTONE cash-out admin email notification failed");
      }
      let whatsappStatus = "not_configured";
      const payer = await creatorFundingNumber();
      if (payer && isRwandaNumber(normalizeRwandaNumber(payer))) {
        whatsappStatus = await sendCashoutAdminWhatsApp(
          normalizeRwandaNumber(payer),
          creatorLabel,
          result.request.amountMinor,
          result.request.id,
        );
      }
      await db.update(qtoneCreatorCashoutRequestsTable).set({
        emailNotificationStatus: emailStatus,
        whatsappNotificationStatus: whatsappStatus,
        smsNotificationStatus: "unavailable",
        updatedAt: new Date(),
      }).where(eq(qtoneCreatorCashoutRequestsTable.id, result.request.id));
    }

    res.status(result.kind === "created" ? 201 : 200)
      .json(CreateQtoneMyCashoutResponse.parse(await getCreatorCashoutSummary(userId, creator.id)));
  } catch (error) {
    req.log.error({ err: error }, "Unable to create QTONE cash-out request");
    res.status(503).json({ error: "Cash-out request could not be recorded." });
  }
});

router.get("/qtone/admin/cashouts", requireQtoneAdmin, async (req, res): Promise<void> => {
  try {
    const rows = await db.select({
      request: qtoneCreatorCashoutRequestsTable,
      creatorName: qtoneCreatorsTable.displayName,
      creatorHandle: qtoneCreatorsTable.handle,
      payoutCiphertext: qtoneCreatorPayoutVerificationsTable.phoneCiphertext,
    }).from(qtoneCreatorCashoutRequestsTable)
      .innerJoin(qtoneCreatorsTable, eq(qtoneCreatorCashoutRequestsTable.creatorId, qtoneCreatorsTable.id))
      .innerJoin(
        qtoneCreatorPayoutVerificationsTable,
        eq(qtoneCreatorCashoutRequestsTable.payoutVerificationId, qtoneCreatorPayoutVerificationsTable.id),
      )
      .orderBy(desc(qtoneCreatorCashoutRequestsTable.requestedAt))
      .limit(100);
    const payer = await creatorFundingNumber();
    const requests = rows.map((row) => ({
      id: row.request.id,
      creatorName: row.creatorName,
      creatorHandle: row.creatorHandle,
      payoutNumber: decryptPhone(row.payoutCiphertext),
      payerNumber: payer ? normalizeRwandaNumber(payer) : null,
      amountMinor: row.request.amountMinor,
      currencyCode: "RWF" as const,
      status: row.request.status,
      requestedAt: row.request.requestedAt.toISOString(),
      emailNotificationStatus: row.request.emailNotificationStatus,
      whatsappNotificationStatus: row.request.whatsappNotificationStatus,
      smsNotificationStatus: row.request.smsNotificationStatus,
      providerTransactionId: row.request.providerTransactionId,
      batchId: row.request.batchId,
      creditTransactionId: row.request.creditTransactionId,
      failureCode: row.request.failureCode,
    }));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(ListQtoneAdminCashoutsResponse.parse({
      payerNumber: (await creatorFundingNumber()) ? normalizeRwandaNumber(await creatorFundingNumber()) : null,
      smsAvailable: false,
      requests: requests.filter(Boolean),
    }));
  } catch (error) {
    req.log.error({ err: error }, "Unable to load QTONE admin cash-outs");
    res.status(503).json({ error: "Cash-out report could not be loaded." });
  }
});

router.post("/qtone/admin/cashouts/:cashoutId/start", requireQtoneAdmin, async (req, res): Promise<void> => {
  const params = StartQtoneAdminCashoutParams.safeParse(req.params);
  const body = StartQtoneAdminCashoutBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Confirm the last four digits of the funding number." });
    return;
  }
  const payer = await creatorFundingNumber();
  const normalizedPayer = payer ? normalizeRwandaNumber(payer) : "";
  if (!isRwandaNumber(normalizedPayer)) {
    res.status(409).json({ error: "Configure a valid Rwanda funding number in Replit Secrets before approving cash-outs." });
    return;
  }
  if (normalizedPayer.slice(-4) !== body.data.confirmPayerLast4) {
    res.status(400).json({ error: "The funding number confirmation did not match." });
    return;
  }

  const requestId = params.data.cashoutId;
  const [request] = await db.select().from(qtoneCreatorCashoutRequestsTable)
    .where(eq(qtoneCreatorCashoutRequestsTable.id, requestId))
    .limit(1);
  if (!request) {
    res.status(404).json({ error: "Cash-out request not found." });
    return;
  }
  if (request.batchId) {
    res.status(409).json({ error: "This cash-out belongs to an approved batch. Check its batch status instead." });
    return;
  }
  if (request.status !== "requested") {
    res.status(409).json({ error: "This request is not waiting for approval. Refresh its existing status instead." });
    return;
  }
  res.status(409).json({ error: "New Rwanda payouts use PlayPawa. Select this request in the Creator Fund batch approval panel; one request can form a batch." });
});

router.post("/qtone/admin/cashouts/:cashoutId/refresh", requireQtoneAdmin, async (req, res): Promise<void> => {
  const params = RefreshQtoneAdminCashoutParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Choose a valid cash-out request." });
    return;
  }
  const requestId = params.data.cashoutId;
  const [request] = await db.select().from(qtoneCreatorCashoutRequestsTable)
    .where(eq(qtoneCreatorCashoutRequestsTable.id, requestId))
    .limit(1);
  if (!request) {
    res.status(404).json({ error: "Cash-out request not found." });
    return;
  }
  if (request.batchId) {
    res.status(409).json({ error: "Use the batch status check so each creator credit is verified separately." });
    return;
  }
  if (!request.providerTransactionId) {
    res.status(409).json({ error: "No provider transaction is available. Do not retry an unknown debit." });
    return;
  }
  if (!["awaiting_debit", "processing", "review"].includes(request.status)) {
    const settled = await getAdminCashout(requestId);
    if (settled) res.json(RefreshQtoneAdminCashoutResponse.parse(settled));
    return;
  }
  try {
    const endpoints = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "");
    const statusBody = await beSoftRequest(endpoints.transactionStatus(request.providerTransactionId), "GET");
    await updateProviderStatus(requestId, getActor(req), statusBody);
  } catch {
    req.log.warn({ cashoutId: requestId }, "Could not refresh QTONE cash-out status from BeSoft");
  }
  const result = await getAdminCashout(requestId);
  if (!result) {
    res.status(503).json({ error: "Cash-out status could not be loaded." });
    return;
  }
  res.json(RefreshQtoneAdminCashoutResponse.parse(result));
});

export default router;
