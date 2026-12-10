import { randomUUID } from "node:crypto";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { Router } from "express";
import {
  CreateMonetixPlayPawaTestBody,
  CreateMonetixPlayPawaTestResponse,
  GetMonetixPlayPawaTestsResponse,
  RefreshMonetixPlayPawaTestParams,
  RefreshMonetixPlayPawaTestResponse,
} from "@workspace/api-zod";
import { db, monetixPlayPawaTestsTable, qtoneAdminAuditTable } from "@workspace/db";
import { requireAdmin } from "../middlewares/requireAdmin";
import { getQtoneUserId, isQtoneSameOriginRequest } from "../lib/qtone-auth";
import { resolvePlatformMarket } from "../lib/platform-market";
import { decryptUtilityData, encryptUtilityData } from "../lib/qtone-utility-crypto";
import {
  classifyPlayPawaStatus,
  classifyPlayPawaTransfer,
  getPlayPawaCollectionStatus,
  getPlayPawaTransferStatus,
  normalizePlayPawaMtnPhone,
  playPawaConfigured,
  playPawaCollectionPayer,
  playPawaStatusName,
  requestPlayPawaCollectionTransfer,
  PlayPawaRequestError,
} from "../lib/qtone-playpawa";
import { aggregateMonetixPlayPawaTestStatus } from "../lib/monetix-playpawa-test";

const router = Router();
const basePath = "/monetix/admin/playpawa-tests";
const ACTIVE_STATUSES = ["starting", "awaiting_payer", "processing", "review"] as const;
router.use(basePath, (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (resolvePlatformMarket(req) !== "monetix") {
    res.status(404).json({ error: "Not found." });
    return;
  }
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open this test from Monetix Admin Accounts." });
    return;
  }
  next();
});

type TestRow = typeof monetixPlayPawaTestsTable.$inferSelect;
function maskPhone(phone: string) {
  return `••••${phone.slice(-4)}`;
}

function publicTest(row: TestRow) {
  return {
    id: row.id,
    maskedPhone: row.maskedPhone,
    amount: 100 as const,
    collectionAmount: 98 as const,
    cashbackAmount: 2 as const,
    status: row.status,
    providerStatus: row.providerStatus,
    collectionId: row.collectionId,
    collectionReference: row.collectionReference,
    collectionStatus: row.collectionStatus,
    collectionTransferId: row.collectionTransferId,
    collectionTransferReference: row.collectionTransferReference,
    collectionTransferStatus: row.collectionTransferStatus,
    collectionNetworkReference: row.collectionNetworkReference,
    cashbackTransferId: row.cashbackTransferId,
    cashbackTransferReference: row.cashbackTransferReference,
    cashbackTransferStatus: row.cashbackTransferStatus,
    cashbackNetworkReference: row.cashbackNetworkReference,
    failureCode: row.failureCode,
    requestedAt: row.requestedAt.toISOString(),
    paidAt: row.paidAt?.toISOString() ?? null,
  };
}

router.get(basePath, requireAdmin, async (_req, res): Promise<void> => {
  const tests = await db.select().from(monetixPlayPawaTestsTable)
    .orderBy(desc(monetixPlayPawaTestsTable.requestedAt)).limit(20);
  res.json(GetMonetixPlayPawaTestsResponse.parse({
    providerConfigured: playPawaConfigured(),
    tests: tests.map(publicTest),
  }));
});

router.post(basePath, requireAdmin, async (req, res): Promise<void> => {
  const parsed = CreateMonetixPlayPawaTestBody.safeParse(req.body);
  if (!parsed.success || parsed.data.acknowledgeExactSplit !== true) {
    res.status(400).json({ error: "Confirm the phone and the exact RWF 100 debit with RWF 98 and RWF 2 credits." });
    return;
  }
  const phone = normalizePlayPawaMtnPhone(parsed.data.phoneNumber);
  if (!phone || phone.slice(-4) !== parsed.data.confirmPhoneLast4) {
    res.status(400).json({ error: "The final four digits do not match a valid Rwanda Mobile Money number." });
    return;
  }
  if (!playPawaConfigured()) {
    res.status(503).json({ error: "PlayPawa Mobile Money is not configured. No request was sent." });
    return;
  }
  const actorId = (await getQtoneUserId(req)) ?? "monetix-admin";
  const masked = maskPhone(phone);
  const id = randomUUID();
  let row: TestRow | undefined;
  try {
    row = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${phone}))`);
      const activeRows = await tx.select({
        phoneCipher: monetixPlayPawaTestsTable.phoneCipher,
      }).from(monetixPlayPawaTestsTable).where(inArray(monetixPlayPawaTestsTable.status, [...ACTIVE_STATUSES]));
      for (const active of activeRows) {
        if (decryptUtilityData(active.phoneCipher) === phone) return undefined;
      }
      const [created] = await tx.insert(monetixPlayPawaTestsTable).values({
        id,
        phoneCipher: encryptUtilityData(phone),
        maskedPhone: masked,
        requestKey: `monetix-playpawa-test-${id}`,
        status: "starting",
        requestedBy: actorId,
      }).returning();
      return created;
    });
  } catch (error) {
    req.log.error({ err: error }, "Unable to reserve Monetix PlayPawa test");
    res.status(503).json({ error: "The test request could not be safely recorded. No payment was sent." });
    return;
  }
  if (!row) {
    res.status(409).json({ error: "An unresolved PlayPawa test already exists for this number. Check that request; do not submit another." });
    return;
  }

  try {
    await db.insert(qtoneAdminAuditTable).values({
      actorId,
      action: "monetix_playpawa_test_started",
      entityType: "monetix_playpawa_test",
      entityId: id,
      beforeState: null,
      afterState: { amount: 100, collectionAmount: 98, cashbackAmount: 2, phone: masked, status: "starting" },
      note: "Monetix administrator explicitly submitted one PlayPawa RWF 100 collection with RWF 98 type-1 collection and RWF 2 type-2 cashback credits to the same number. Payer approval is required.",
    });
  } catch (error) {
    req.log.error({ err: error }, "Unable to audit Monetix PlayPawa test before submission");
    const [failed] = await db.update(monetixPlayPawaTestsTable).set({
      status: "failed",
      failureCode: "audit_write_failed_before_submission",
      updatedAt: new Date(),
    }).where(eq(monetixPlayPawaTestsTable.id, id)).returning();
    res.status(503).json({ error: failed ? "The test could not be audited. No payment was sent." : "The test could not be safely recorded. No payment was sent." });
    return;
  }

  let providerResult: Awaited<ReturnType<typeof requestPlayPawaCollectionTransfer>> | null = null;
  try {
    providerResult = await requestPlayPawaCollectionTransfer({
      phoneNumber: phone,
      amount: 100,
      message: `MONETIX test ${id}`,
      transfers: [
        { phoneNumber: phone, typeId: 1, amount: 98, message: "MONETIX test collection" },
        { phoneNumber: phone, typeId: 2, amount: 2, message: "MONETIX utility cashback" },
      ],
    });
    const collectionId = providerResult.transactionId;
    const collectionEvidence = collectionId
      ? classifyPlayPawaStatus(providerResult.body, collectionId)
      : null;
    const transferIds = providerResult.transfers.length === 2 &&
      providerResult.transfers.every(transfer => transfer.id) ? providerResult.transfers : [];
    const completeReferences = Boolean(collectionId && transferIds.length === 2);
    const collectionMatches = collectionEvidence?.collectedAmount === null ||
      collectionEvidence?.collectedAmount === undefined || collectionEvidence.collectedAmount === 100;
    const initialStatus: TestRow["status"] = !completeReferences || !collectionMatches
      ? "review"
      : collectionEvidence?.state === "failed" ? "review"
        : collectionEvidence?.state === "succeeded" ? "processing" : "awaiting_payer";
    const [updated] = await db.update(monetixPlayPawaTestsTable).set({
      status: initialStatus,
      providerStatus: providerResult.providerStatus,
      collectionId,
      collectionReference: providerResult.collectionReference,
      collectionStatus: collectionEvidence?.state ?? "review",
      collectionTransferId: transferIds[0]?.id ?? null,
      collectionTransferReference: transferIds[0]?.transactionId ?? null,
      collectionTransferStatus: transferIds[0]?.providerStatus ?? "review",
      cashbackTransferId: transferIds[1]?.id ?? null,
      cashbackTransferReference: transferIds[1]?.transactionId ?? null,
      cashbackTransferStatus: transferIds[1]?.providerStatus ?? "review",
      failureCode: initialStatus === "review" ? "provider_references_or_collection_amount_require_review" : null,
      updatedAt: new Date(),
    }).where(eq(monetixPlayPawaTestsTable.id, id)).returning();
    const finalRow = updated ?? row;
    try {
      await db.insert(qtoneAdminAuditTable).values({
        actorId,
        action: "monetix_playpawa_test_provider_response",
        entityType: "monetix_playpawa_test",
        entityId: id,
        beforeState: { status: "starting" },
        afterState: {
          status: finalRow.status,
          providerStatus: finalRow.providerStatus,
          collectionId: finalRow.collectionId,
          collectionTransferId: finalRow.collectionTransferId,
          cashbackTransferId: finalRow.cashbackTransferId,
        },
        note: "PlayPawa accepted the combined request; this record does not treat acceptance as confirmed collection or wallet credit.",
      });
    } catch (error) {
      req.log.error({ err: error, provider: "playpawa" }, "Could not record PlayPawa test response in the admin audit log");
    }
    res.status(202).json(CreateMonetixPlayPawaTestResponse.parse(publicTest(finalRow)));
  } catch (error) {
    const providerError = error instanceof PlayPawaRequestError ? error : null;
    const errorTransfers = providerResult?.transfers ?? providerError?.transfers ?? [];
    const collectionId = providerResult?.transactionId ?? providerError?.collectionId ?? null;
    const collectionReference = providerResult?.collectionReference ?? providerError?.collectionReference ?? null;
    const hasReferences = Boolean(collectionId || errorTransfers.some(transfer => transfer.id));
    const statusCode = providerError?.statusCode ?? null;
    const rejected = statusCode !== null && statusCode >= 400 && statusCode < 500 && !hasReferences;
    const [updated] = await db.update(monetixPlayPawaTestsTable).set({
      status: rejected ? "failed" : "review",
      providerStatus: providerResult?.providerStatus ?? (providerError ? playPawaStatusName(providerError.providerBody) : null),
      collectionId,
      collectionReference,
      collectionTransferId: errorTransfers[0]?.id ?? null,
      collectionTransferReference: errorTransfers[0]?.transactionId ?? null,
      collectionTransferStatus: errorTransfers[0]?.providerStatus ?? null,
      cashbackTransferId: errorTransfers[1]?.id ?? null,
      cashbackTransferReference: errorTransfers[1]?.transactionId ?? null,
      cashbackTransferStatus: errorTransfers[1]?.providerStatus ?? null,
      failureCode: rejected ? "provider_rejected_before_acceptance" : "provider_outcome_unknown",
      updatedAt: new Date(),
    }).where(eq(monetixPlayPawaTestsTable.id, id)).returning();
    await db.insert(qtoneAdminAuditTable).values({
      actorId,
      action: "monetix_playpawa_test_outcome_unknown",
      entityType: "monetix_playpawa_test",
      entityId: id,
      beforeState: { status: "starting" },
      afterState: { status: updated?.status ?? "review", failureCode: updated?.failureCode },
      note: "No automatic retry was attempted. Check the original PlayPawa request before any further action.",
    });
    if (!rejected) req.log.warn({ provider: "playpawa" }, "Monetix test result requires manual reconciliation");
    res.status(202).json(CreateMonetixPlayPawaTestResponse.parse(publicTest(updated ?? row)));
  }
});

router.post(`${basePath}/:testId/refresh`, requireAdmin, async (req, res): Promise<void> => {
  const params = RefreshMonetixPlayPawaTestParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid PlayPawa test reference." });
    return;
  }
  const [row] = await db.select().from(monetixPlayPawaTestsTable)
    .where(eq(monetixPlayPawaTestsTable.id, params.data.testId)).limit(1);
  if (!row) {
    res.status(404).json({ error: "Test transfer not found." });
    return;
  }
  if (!row.collectionId || !row.collectionTransferId || !row.cashbackTransferId) {
    res.status(409).json({ error: "Provider references are incomplete. Do not submit this test again; request manual review." });
    return;
  }
  if (row.status === "paid" || row.status === "failed") {
    res.json(RefreshMonetixPlayPawaTestResponse.parse(publicTest(row)));
    return;
  }

  try {
    const phone = decryptUtilityData(row.phoneCipher);
    const [collectionBody, collectionTransferBody, cashbackTransferBody] = await Promise.all([
      getPlayPawaCollectionStatus(row.collectionId),
      getPlayPawaTransferStatus(row.collectionTransferId),
      getPlayPawaTransferStatus(row.cashbackTransferId),
    ]);
    const collection = classifyPlayPawaStatus(collectionBody, row.collectionId);
    const collectionPayer = playPawaCollectionPayer(collectionBody);
    const collectionMatches = collection.collectedAmount === 100;
    const collectionPayerMatches = collectionPayer === phone;
    const collectionTransfer = classifyPlayPawaTransfer(collectionTransferBody, {
      id: row.collectionTransferId,
      transactionId: row.collectionTransferReference,
      phone,
      amount: 98,
      typeId: 1,
      collectionId: row.collectionId,
    });
    const cashbackTransfer = classifyPlayPawaTransfer(cashbackTransferBody, {
      id: row.cashbackTransferId,
      transactionId: row.cashbackTransferReference,
      phone,
      amount: 2,
      typeId: 2,
      collectionId: row.collectionId,
    });
    const status = aggregateMonetixPlayPawaTestStatus({
      collection: collection.state,
      collectionMatches,
      collectionPayerMatches,
      collectionTransfer,
      cashbackTransfer,
    });
    const [updated] = await db.update(monetixPlayPawaTestsTable).set({
      status,
      providerStatus: collection.providerStatus,
      collectionStatus: collectionMatches && collectionPayerMatches ? collection.state : "review",
      collectionTransferStatus: collectionTransfer.state,
      collectionNetworkReference: collectionTransfer.mobileMoneyTransactionId ?? null,
      cashbackTransferStatus: cashbackTransfer.state,
      cashbackNetworkReference: cashbackTransfer.mobileMoneyTransactionId ?? null,
      failureCode: status === "review" ? "provider_evidence_requires_review" : null,
      paidAt: status === "paid" ? row.paidAt ?? new Date() : row.paidAt,
      updatedAt: new Date(),
    }).where(eq(monetixPlayPawaTestsTable.id, row.id)).returning();
    const finalRow = updated ?? row;
    await db.insert(qtoneAdminAuditTable).values({
      actorId: (await getQtoneUserId(req)) ?? "monetix-admin",
      action: "monetix_playpawa_test_status_checked",
      entityType: "monetix_playpawa_test",
      entityId: row.id,
      beforeState: { status: row.status },
      afterState: {
        status: finalRow.status,
        collectionStatus: finalRow.collectionStatus,
        collectionTransferStatus: finalRow.collectionTransferStatus,
        cashbackTransferStatus: finalRow.cashbackTransferStatus,
        collectionNetworkReference: finalRow.collectionNetworkReference,
        cashbackNetworkReference: finalRow.cashbackNetworkReference,
      },
      note: "Checked existing PlayPawa references only; this operation cannot create another debit or credit.",
    });
    res.json(RefreshMonetixPlayPawaTestResponse.parse(publicTest(finalRow)));
  } catch (error) {
    req.log.warn({ err: error, provider: "playpawa" }, "Unable to reconcile Monetix test references");
    res.status(503).json({ error: "Existing PlayPawa references could not be checked. No new payment was sent." });
  }
});

export default router;
