import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { Router } from "express";
import {
  CreateMonetixAdminGiftBody,
  CreateMonetixAdminGiftResponse,
  GetMonetixAdminGiftsResponse,
  RefreshMonetixAdminGiftParams,
  RefreshMonetixAdminGiftResponse,
  StartMonetixAdminGiftBody,
  StartMonetixAdminGiftParams,
  StartMonetixAdminGiftResponse,
} from "@workspace/api-zod";
import { db, qtoneAdminAuditTable, monetixAdminGiftsTable } from "@workspace/db";
import { requireAdmin } from "../middlewares/requireAdmin";
import { getQtoneUserId, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { resolveBeSoftEndpoints } from "../lib/besoft";
import { beSoftRequest, findProviderStatus } from "../lib/paid-radio";
import { decryptUtilityData, encryptUtilityData } from "../lib/qtone-utility-crypto";
import {
  PlayPawaRequestError,
  getPlayPawaCollectionStatus,
  getPlayPawaTransferStatus,
  normalizePlayPawaMtnPhone,
  playPawaConfigured,
  playPawaRejectedBeforeCollection,
  playPawaStatusName,
  requestPlayPawaCollectionTransfer,
} from "../lib/qtone-playpawa";
import {
  classifyPlayPawaGiftEvidence,
  classifyGiftEvidence,
  isGiftCountry,
  isGiftRouteAdvertised,
  maskGiftPhone,
  normalizeGiftPhone,
  normalizePlayPawaGiftPayer,
  playPawaGiftRoutes,
  PLAYPAWA_GIFT_PROVIDER,
  PLAYPAWA_GIFT_TYPE_ID,
  type GiftExpectedEvidence,
  type PlayPawaGiftTransferLookup,
} from "../lib/qtone-admin-gifts";

const router = Router();
const basePath = "/monetix/admin/gifts";
router.use(basePath, (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (resolvePlatformMarket(req) !== "monetix") {
    res.status(404).json({ error: "Not found." });
    return;
  }
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open gifts from Monetix Admin Accounts." });
    return;
  }
  next();
});

type GiftRow = typeof monetixAdminGiftsTable.$inferSelect;
type StoredRecipientCredit = { phone: string; amount: number; idempotencyKey: string };
type StoredRecipientSummary = {
  maskedPhone: string;
  amount: number;
  status: "not_started" | "pending" | "succeeded" | "failed" | "review";
  reference: string | null;
  transferId?: string | null;
  transactionId?: string | null;
};
type GiftRecipientData = { recipients: StoredRecipientCredit[]; summaries: StoredRecipientSummary[] | null };

function giftRecipientData(row: GiftRow): GiftRecipientData {
  const decrypted = decryptUtilityData(row.recipientPhoneCipher);
  if (/^[1-9]\d{7,14}$/.test(decrypted)) {
    const phone = decrypted;
    if (!/^[1-9]\d{7,14}$/.test(phone)) throw new Error("Legacy recipient number is invalid.");
    return {
      recipients: [{ phone, amount: Number(row.amount), idempotencyKey: `${row.idempotencyKey}-credit` }],
      summaries: null,
    };
  }
  const parsed: unknown = JSON.parse(decrypted);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Stored recipient list is invalid.");
  }
  const stored = parsed as Record<string, unknown>;
  const recipientValues = stored.recipients;
  if (stored.version !== 2 || !Array.isArray(recipientValues) ||
      recipientValues.length < 1 || recipientValues.length > 20 ||
      !isGiftCountry(row.countryCode)) throw new Error("Stored recipient list is invalid.");
  const recipients = recipientValues.map((value): StoredRecipientCredit => {
    if (!value || typeof value !== "object") throw new Error("Stored recipient is invalid.");
    const candidate = value as Record<string, unknown>;
    const phone = typeof candidate.phone === "string" ? candidate.phone : "";
    const amount = candidate.amount;
    const idempotencyKey = typeof candidate.idempotencyKey === "string" ? candidate.idempotencyKey : "";
    const normalized = normalizeGiftPhone(`+${phone}`, row.countryCode as "RW" | "TZ");
    if (!normalized || normalized !== phone || !Number.isSafeInteger(amount) ||
        (amount as number) < 1 || !idempotencyKey) throw new Error("Stored recipient details are invalid.");
    return { phone, amount: amount as number, idempotencyKey };
  });
  if (new Set(recipients.map(recipient => recipient.phone)).size !== recipients.length ||
      new Set(recipients.map(recipient => recipient.idempotencyKey)).size !== recipients.length ||
      recipients.reduce((sum, recipient) => sum + recipient.amount, 0) !== Number(row.amount)) {
    throw new Error("Stored recipient total does not match the debit.");
  }
  const summaryValues = (parsed as Record<string, unknown>).summaries;
  let summaries: StoredRecipientSummary[] | null = null;
  if (summaryValues !== undefined) {
    if (!Array.isArray(summaryValues) || summaryValues.length !== recipients.length) {
      throw new Error("Stored recipient status is invalid.");
    }
    summaries = summaryValues.map((value, index): StoredRecipientSummary => {
      if (!value || typeof value !== "object") throw new Error("Stored recipient status is invalid.");
      const summary = value as Record<string, unknown>;
      const recipient = recipients[index]!;
      const statuses = ["not_started", "pending", "succeeded", "failed", "review"];
      const transferIdValid = summary.transferId === undefined || summary.transferId === null ||
        typeof summary.transferId === "string";
      const transactionIdValid = summary.transactionId === undefined || summary.transactionId === null ||
        typeof summary.transactionId === "string";
      if (summary.maskedPhone !== maskGiftPhone(recipient.phone) ||
          summary.amount !== recipient.amount || !statuses.includes(String(summary.status)) ||
          (summary.reference !== null && typeof summary.reference !== "string") ||
          !transferIdValid || !transactionIdValid) {
        throw new Error("Stored recipient status is invalid.");
      }
      return {
        maskedPhone: summary.maskedPhone as string,
        amount: summary.amount as number,
        status: summary.status as StoredRecipientSummary["status"],
        reference: summary.reference as string | null,
        ...(summary.transferId !== undefined ? { transferId: summary.transferId as string | null } : {}),
        ...(summary.transactionId !== undefined ? { transactionId: summary.transactionId as string | null } : {}),
      };
    });
  }
  return { recipients, summaries };
}

function giftRecipients(row: GiftRow): StoredRecipientCredit[] {
  return giftRecipientData(row).recipients;
}

function encryptGiftRecipientData(
  recipients: StoredRecipientCredit[],
  summaries: StoredRecipientSummary[],
): string {
  return encryptUtilityData(JSON.stringify({ version: 2, recipients, summaries }));
}

function publicGift(row: GiftRow) {
  const legacyStatus = row.status === "draft" ? "not_started"
    : row.status === "paid" ? "succeeded"
      : row.status === "failed" ? "failed"
        : row.status === "review" ? "review" : "pending";
  const stored = giftRecipientData(row);
  const recipientCredits = stored.summaries ?? stored.recipients.map(recipient => ({
    maskedPhone: maskGiftPhone(recipient.phone),
    amount: recipient.amount,
    status: legacyStatus as StoredRecipientSummary["status"],
    reference: row.creditReference,
  }));
  return {
    id: row.id,
    giftName: row.giftName,
    amount: Number(row.amount),
    countryCode: row.countryCode,
    currencyCode: row.currencyCode,
    provider: row.provider,
    debitMethod: row.debitMethod,
    creditMethod: row.creditMethod,
    maskedPayerPhone: row.maskedPayerPhone,
    maskedRecipientPhone: row.maskedRecipientPhone,
    recipientCredits,
    status: row.status,
    providerTransactionId: row.providerTransactionId,
    providerStatus: row.providerStatus,
    debitReference: row.debitReference,
    creditReference: row.creditReference,
    failureCode: row.failureCode,
    requestedAt: row.requestedAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
  };
}

function giftExpected(row: GiftRow, payer: string, recipients: StoredRecipientCredit[]): GiftExpectedEvidence {
  return {
    amount: Number(row.amount),
    countryCode: row.countryCode,
    currencyCode: row.currencyCode,
    payer,
    recipients,
    debitMethod: row.debitMethod,
    creditMethod: row.creditMethod,
  };
}

function numericPlayPawaCollectionId(value: string | null): string | null {
  return value && /^[1-9]\d{0,14}$/.test(value) ? value : null;
}

async function latestRoutes() {
  const configured = playPawaConfigured();
  return { configured, routes: playPawaGiftRoutes(configured) };
}

router.get(basePath, requireAdmin, async (_req, res): Promise<void> => {
  try {
    const [{ configured, routes }, gifts] = await Promise.all([
      latestRoutes(),
      db.select().from(monetixAdminGiftsTable).orderBy(desc(monetixAdminGiftsTable.requestedAt)).limit(100),
    ]);
    res.json(GetMonetixAdminGiftsResponse.parse({
      generatedAt: new Date().toISOString(),
      providerStatus: configured ? "configured" : "not_configured",
      routes,
      gifts: gifts.map(publicGift),
    }));
  } catch {
    res.status(503).json({ error: "Gift transfer settings are temporarily unavailable." });
  }
});

router.post(basePath, requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreateMonetixAdminGiftBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a gift name, supported country, payer, and at least one recipient credit." });
    return;
  }
  const input = parsed.data;
  if (input.countryCode !== "RW") {
    res.status(409).json({ error: "MoPay currently supports Rwanda gifts only. No payment was sent." });
    return;
  }
  const payer = normalizePlayPawaGiftPayer(input.payerPhone, input.countryCode);
  const recipients = input.recipientCredits.map(recipient => ({
    phone: normalizeGiftPhone(recipient.phone, input.countryCode),
    amount: recipient.amount,
  }));
  const total = recipients.reduce((sum, recipient) => sum + recipient.amount, 0);
  if (input.giftName.trim().length < 2 || !payer ||
      recipients.some(recipient => !recipient.phone || !Number.isSafeInteger(recipient.amount) || recipient.amount < 1) ||
      new Set(recipients.map(recipient => recipient.phone)).size !== recipients.length ||
      !Number.isSafeInteger(total) || total < 1 || total > 1_000_000_000_000) {
    res.status(400).json({ error: "Check the country-specific phone numbers and whole-unit recipient amounts." });
    return;
  }
  const { configured, routes } = await latestRoutes();
  const route = routes.find(candidate => candidate.countryCode === input.countryCode);
  if (!configured) {
    res.status(503).json({ error: "MoPay is not configured for gifts. No payment was sent." });
    return;
  }
  if (!route) {
    res.status(409).json({ error: "MoPay currently supports Rwanda gifts only. No payment was sent." });
    return;
  }
  const actorId = (await getQtoneUserId(req)) ?? "qtone-admin";
  const id = randomUUID();
  const recipientCredits = recipients.map((recipient, index) => ({
    phone: recipient.phone!,
    amount: recipient.amount,
    idempotencyKey: `qtone-admin-gift-${id}-credit-${index + 1}`,
  }));
  const recipientCreditSummary = recipientCredits.map(recipient => ({
    maskedPhone: maskGiftPhone(recipient.phone),
    amount: recipient.amount,
    status: "not_started" as const,
    reference: null,
  }));
  try {
    const [row] = await db.insert(monetixAdminGiftsTable).values({
      id,
      giftName: input.giftName.trim(),
      amount: String(total),
      countryCode: input.countryCode,
      currencyCode: route.currencyCode,
      provider: route.provider,
      debitMethod: route.debitMethod,
      creditMethod: route.creditMethod,
      payerPhoneCipher: encryptUtilityData(payer),
      recipientPhoneCipher: encryptGiftRecipientData(recipientCredits, recipientCreditSummary),
      maskedPayerPhone: maskGiftPhone(payer),
      maskedRecipientPhone: maskGiftPhone(recipientCredits[0]!.phone),
      idempotencyKey: `qtone-admin-gift-${id}`,
      requestedBy: actorId,
    }).returning();
    if (!row) throw new Error("Draft was not created.");
    await db.insert(qtoneAdminAuditTable).values({
      actorId,
      action: "admin_gift_draft_created",
      entityType: "admin_gift",
      entityId: id,
      beforeState: null,
      afterState: {
        giftName: row.giftName,
        amount: Number(row.amount),
        currencyCode: row.currencyCode,
        countryCode: row.countryCode,
        provider: row.provider,
        payer: row.maskedPayerPhone,
        recipientCredits: recipientCreditSummary,
        status: row.status,
      },
      note: "Gift draft created. No payment request was sent.",
    });
    res.status(201).json(CreateMonetixAdminGiftResponse.parse(publicGift(row)));
  } catch {
    res.status(503).json({ error: "The gift draft could not be saved." });
  }
});

router.post(`${basePath}/:giftId/start`, requireAdmin, async (req, res): Promise<void> => {
  const params = StartMonetixAdminGiftParams.safeParse(req.params);
  const parsed = StartMonetixAdminGiftBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "Review the gift and confirm the payer and every recipient number." });
    return;
  }
  const [row] = await db.select().from(monetixAdminGiftsTable)
    .where(eq(monetixAdminGiftsTable.id, params.data.giftId)).limit(1);
  if (!row) { res.status(404).json({ error: "Gift not found." }); return; }
  if (row.status !== "draft") {
    res.status(409).json({ error: "This gift was already submitted or is no longer a draft. Check its existing status; do not create another gift." });
    return;
  }
  if (row.provider !== PLAYPAWA_GIFT_PROVIDER) {
    res.status(409).json({ error: "This draft uses the previous BeSoft route. Create a new MoPay gift draft; no payment was sent." });
    return;
  }
  let payer: string, recipients: StoredRecipientCredit[];
  try {
    payer = decryptUtilityData(row.payerPhoneCipher);
    recipients = giftRecipients(row);
  } catch {
    res.status(409).json({ error: "Stored gift numbers could not be verified. No payment was sent." });
    return;
  }
  if (payer.slice(-4) !== parsed.data.confirmPayerLast4 ||
      parsed.data.confirmRecipientLast4s.length !== recipients.length ||
      recipients.some((recipient, index) => recipient.phone.slice(-4) !== parsed.data.confirmRecipientLast4s[index])) {
    res.status(400).json({ error: "The last four digits must match the payer and every recipient in order." });
    return;
  }
  const normalizedPayer = normalizePlayPawaMtnPhone(payer);
  if (row.countryCode !== "RW" || !normalizedPayer || normalizedPayer !== payer) {
    res.status(409).json({ error: "MoPay collection requires a verified Rwanda MTN payer number. No payment was sent." });
    return;
  }
  const { configured, routes } = await latestRoutes();
  if (!configured || !isGiftRouteAdvertised(routes, row)) {
    res.status(409).json({ error: "The MoPay Rwanda gift route is unavailable. No payment was sent." });
    return;
  }
  const actorId = (await getQtoneUserId(req)) ?? "qtone-admin";
  const pendingRecipientCreditSummary = recipients.map(recipient => ({
    maskedPhone: maskGiftPhone(recipient.phone),
    amount: recipient.amount,
    status: "pending" as const,
    reference: null,
  }));
  const [claimed] = await db.update(monetixAdminGiftsTable).set({
    status: "starting",
    startedBy: actorId,
    startedAt: new Date(),
    recipientPhoneCipher: encryptGiftRecipientData(recipients, pendingRecipientCreditSummary),
    updatedAt: new Date(),
  }).where(and(
    eq(monetixAdminGiftsTable.id, row.id),
    eq(monetixAdminGiftsTable.status, "draft"),
  )).returning();
  if (!claimed) { res.status(409).json({ error: "Another administrator already started this gift." }); return; }

  const description = `Gift: ${row.giftName}`.slice(0, 120);
  let providerResponse: Awaited<ReturnType<typeof requestPlayPawaCollectionTransfer>> | null = null;
  try {
    providerResponse = await requestPlayPawaCollectionTransfer({
      phoneNumber: payer,
      amount: Number(row.amount),
      message: description,
      transfers: recipients.map((recipient, index) => ({
        phoneNumber: recipient.phone,
        typeId: PLAYPAWA_GIFT_TYPE_ID,
        amount: recipient.amount,
        message: `${description} · recipient ${index + 1}`.slice(0, 120),
      })),
    });
    const recipientCreditSummary = recipients.map((recipient, index) => ({
      maskedPhone: maskGiftPhone(recipient.phone),
      amount: recipient.amount,
      status: "pending" as const,
      reference: null,
      transferId: providerResponse!.transfers[index]?.id ?? null,
      transactionId: providerResponse!.transfers[index]?.transactionId ?? null,
    }));
    const providerTransactionId = numericPlayPawaCollectionId(providerResponse.transactionId);
    const transferEvidenceIncomplete = providerResponse.transfers.length !== recipients.length ||
      providerResponse.transfers.some(transfer => !transfer.id);
    const postStatus = providerResponse.providerStatus?.toUpperCase().replace(/[\s-]+/g, "_") ?? "";
    const collectionMayBeProcessed = ["SUCCESS", "SUCCEEDED", "SUCCESSFUL", "COMPLETED", "PAID"].includes(postStatus);
    const nextStatus = transferEvidenceIncomplete ? "review"
      : providerTransactionId ? collectionMayBeProcessed ? "processing" : "awaiting_payer" : "review";
    const [updated] = await db.update(monetixAdminGiftsTable).set({
      status: nextStatus,
      providerTransactionId,
      providerStatus: providerResponse.providerStatus,
      debitReference: providerResponse.collectionReference,
      creditReference: null,
      recipientPhoneCipher: encryptGiftRecipientData(recipients, recipientCreditSummary),
      failureCode: transferEvidenceIncomplete ? "provider_transfer_evidence_incomplete"
        : providerTransactionId ? null : "missing_provider_transaction_id",
      paidAt: null,
      updatedAt: new Date(),
    }).where(eq(monetixAdminGiftsTable.id, row.id)).returning();
    await db.insert(qtoneAdminAuditTable).values({
      actorId,
      action: "admin_gift_transfer_started",
      entityType: "admin_gift",
      entityId: row.id,
      beforeState: { status: "draft" },
      afterState: {
        status: updated?.status ?? nextStatus,
        amount: Number(row.amount),
        currencyCode: row.currencyCode,
        providerTransactionId,
        debitReference: providerResponse.collectionReference,
        recipientCredits: recipientCreditSummary,
        payer: row.maskedPayerPhone,
      },
      note: "Administrator submitted one MoPay collection with Revenue Share type-1 credits. No credit is considered complete until its separate transfer GET is verified.",
    });
    res.json(StartMonetixAdminGiftResponse.parse(publicGift(updated ?? claimed)));
  } catch (error) {
    const requestError = error instanceof PlayPawaRequestError ? error : null;
    const errorTransfers = providerResponse?.transfers ?? requestError?.transfers ?? [];
    const providerTransactionId = numericPlayPawaCollectionId(
      providerResponse?.transactionId ?? requestError?.collectionId ?? null,
    );
    const transferEvidenceIncomplete = (!!providerResponse || !!providerTransactionId) &&
      (errorTransfers.length !== recipients.length || errorTransfers.some(transfer => !transfer.id));
    const recipientCreditSummary = recipients.map((recipient, index) => ({
      maskedPhone: maskGiftPhone(recipient.phone),
      amount: recipient.amount,
      status: "pending" as const,
      reference: null,
      transferId: errorTransfers[index]?.id ?? null,
      transactionId: errorTransfers[index]?.transactionId ?? null,
    }));
    const rejectedBeforeCollection = !!requestError && playPawaRejectedBeforeCollection(requestError);
    const nextStatus = rejectedBeforeCollection && !transferEvidenceIncomplete ? "failed" : "review";
    const [updated] = await db.update(monetixAdminGiftsTable).set({
      status: nextStatus,
      providerTransactionId,
      providerStatus: providerResponse?.providerStatus ?? playPawaStatusName(requestError?.providerBody),
      debitReference: providerResponse?.collectionReference ?? requestError?.collectionReference ?? null,
      creditReference: recipientCreditSummary[0]?.reference ?? null,
      recipientPhoneCipher: encryptGiftRecipientData(recipients, recipientCreditSummary),
      failureCode: transferEvidenceIncomplete ? "provider_transfer_evidence_incomplete"
        : rejectedBeforeCollection && requestError?.payeeAuthorizationBlocked
        ? "recipient_not_authorized_for_revenue_share"
        : rejectedBeforeCollection ? "provider_rejected_before_collection"
        : providerResponse ? "local_recording_requires_review" : "provider_outcome_unknown",
      updatedAt: new Date(),
    }).where(eq(monetixAdminGiftsTable.id, row.id)).returning();
    await db.insert(qtoneAdminAuditTable).values({
      actorId,
      action: "admin_gift_transfer_outcome_unknown",
      entityType: "admin_gift",
      entityId: row.id,
      beforeState: { status: "starting" },
      afterState: {
        status: updated?.status ?? nextStatus,
        failureCode: updated?.failureCode,
        providerTransactionId,
        recipientCredits: recipientCreditSummary,
      },
      note: "No automatic retry was attempted. Check the original MoPay collection and transfer references before taking any further action.",
    });
    res.json(StartMonetixAdminGiftResponse.parse(publicGift(updated ?? claimed)));
  }
});

router.post(`${basePath}/:giftId/refresh`, requireAdmin, async (req, res): Promise<void> => {
  const params = RefreshMonetixAdminGiftParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid gift reference." }); return; }
  const [row] = await db.select().from(monetixAdminGiftsTable)
    .where(eq(monetixAdminGiftsTable.id, params.data.giftId)).limit(1);
  if (!row) { res.status(404).json({ error: "Gift not found." }); return; }
  if (!row.providerTransactionId || ["draft", "paid", "failed"].includes(row.status)) {
    res.json(RefreshMonetixAdminGiftResponse.parse(publicGift(row)));
    return;
  }
  let payer: string, recipients: StoredRecipientCredit[];
  try {
    payer = decryptUtilityData(row.payerPhoneCipher);
    recipients = giftRecipients(row);
  } catch {
    res.status(409).json({ error: "Stored gift numbers could not be verified. No new payment was sent." });
    return;
  }
  if (row.provider === PLAYPAWA_GIFT_PROVIDER) {
    try {
      const collectionBody = await getPlayPawaCollectionStatus(row.providerTransactionId);
      const storedSummaries: StoredRecipientSummary[] = giftRecipientData(row).summaries ?? recipients.map(recipient => ({
        maskedPhone: maskGiftPhone(recipient.phone),
        amount: recipient.amount,
        status: "pending" as const,
        reference: null,
      }));
      const transferLookups: PlayPawaGiftTransferLookup[] = await Promise.all(
        recipients.map(async (_recipient, index) => {
          const summary = storedSummaries[index];
          const transferId = summary?.transferId ?? null;
          const transactionId = summary?.transactionId ?? null;
          if (!transferId) return { transferId, transactionId, body: null };
          try {
            return { transferId, transactionId, body: await getPlayPawaTransferStatus(transferId) };
          } catch {
            return { transferId, transactionId, body: null };
          }
        }),
      );
      const transferEvidenceComplete = row.failureCode !== "provider_transfer_evidence_incomplete";
      const evidence = classifyPlayPawaGiftEvidence(collectionBody, transferLookups, {
        collectionId: row.providerTransactionId,
        amount: Number(row.amount),
        payer,
        transferEvidenceComplete,
        recipients: recipients.map((recipient, index) => ({
          transferId: storedSummaries[index]?.transferId ?? null,
          transactionId: storedSummaries[index]?.transactionId ?? null,
          phone: recipient.phone,
          amount: recipient.amount,
        })),
      });
      const recipientCreditSummary = recipients.map((recipient, index) => ({
        maskedPhone: maskGiftPhone(recipient.phone),
        amount: recipient.amount,
        status: evidence.recipientCredits[index]?.status ?? "pending" as const,
        reference: evidence.recipientCredits[index]?.reference ?? null,
        transferId: transferLookups[index]?.transferId ?? null,
        transactionId: transferLookups[index]?.transactionId ?? null,
      }));
      const [updated] = await db.update(monetixAdminGiftsTable).set({
        status: evidence.status,
        providerStatus: evidence.providerStatus ?? row.providerStatus,
        debitReference: evidence.debitReference ?? row.debitReference,
        creditReference: recipientCreditSummary[0]?.reference ?? row.creditReference,
        recipientPhoneCipher: encryptGiftRecipientData(recipients, recipientCreditSummary),
        failureCode: !transferEvidenceComplete ? row.failureCode
          : evidence.status === "review" ? "provider_collection_or_credit_requires_review" : null,
        paidAt: evidence.status === "paid" ? row.paidAt ?? new Date() : row.paidAt,
        updatedAt: new Date(),
      }).where(eq(monetixAdminGiftsTable.id, row.id)).returning();
      const current = updated ?? row;
      await db.insert(qtoneAdminAuditTable).values({
        actorId: (await getQtoneUserId(req)) ?? "qtone-admin",
        action: "admin_gift_status_checked",
        entityType: "admin_gift",
        entityId: row.id,
        beforeState: { status: row.status },
        afterState: {
          status: current.status,
          debitReference: current.debitReference,
          creditReference: current.creditReference,
          recipientCredits: recipientCreditSummary,
          providerStatus: current.providerStatus,
        },
        note: "MoPay collection and each type-1 Revenue Share transfer were checked using separate GET requests. No new payment was submitted.",
      });
      res.json(RefreshMonetixAdminGiftResponse.parse(publicGift(current)));
    } catch {
      res.status(503).json({ error: "The existing MoPay collection or transfer status could not be checked. No new payment was sent." });
    }
    return;
  }
  if (row.provider !== "BeSoft") {
    res.status(409).json({ error: "This gift provider cannot be reconciled automatically. No new payment was sent." });
    return;
  }
  try {
    const endpoints = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "");
    const [statusBody, detailBody] = await Promise.all([
      beSoftRequest(endpoints.transactionStatus(row.providerTransactionId), "GET"),
      beSoftRequest(endpoints.transactionDetails(row.providerTransactionId), "GET"),
    ]);
    const evidence = classifyGiftEvidence([statusBody, detailBody], giftExpected(row, payer, recipients));
    const recipientCreditSummary = recipients.map((recipient, index) => ({
      maskedPhone: maskGiftPhone(recipient.phone),
      amount: recipient.amount,
      status: evidence.recipientCredits[index]?.status ?? "pending" as const,
      reference: evidence.recipientCredits[index]?.reference ?? null,
    }));
    const [updated] = await db.update(monetixAdminGiftsTable).set({
      status: evidence.status,
      providerStatus: evidence.providerStatus ?? findProviderStatus(detailBody) ?? findProviderStatus(statusBody),
      debitReference: evidence.debitReference ?? row.debitReference,
      creditReference: recipientCreditSummary[0]?.reference ?? row.creditReference,
      recipientPhoneCipher: encryptGiftRecipientData(recipients, recipientCreditSummary),
      failureCode: evidence.status === "review" ? "provider_credit_or_fee_requires_review" : null,
      paidAt: evidence.status === "paid" ? row.paidAt ?? new Date() : row.paidAt,
      updatedAt: new Date(),
    }).where(eq(monetixAdminGiftsTable.id, row.id)).returning();
    const current = updated ?? row;
    await db.insert(qtoneAdminAuditTable).values({
      actorId: (await getQtoneUserId(req)) ?? "qtone-admin",
      action: "admin_gift_status_checked",
      entityType: "admin_gift",
      entityId: row.id,
      beforeState: { status: row.status },
      afterState: {
        status: current.status,
        debitReference: current.debitReference,
        creditReference: current.creditReference,
        recipientCredits: recipientCreditSummary,
        providerStatus: current.providerStatus,
      },
      note: "Existing BeSoft references were checked. This status check cannot create another debit or credit.",
    });
    res.json(RefreshMonetixAdminGiftResponse.parse(publicGift(current)));
  } catch {
    res.status(503).json({ error: "The existing gift status could not be checked. No new payment was sent." });
  }
});

export default router;
