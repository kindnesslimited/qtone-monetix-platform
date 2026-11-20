import { createCipheriv, createHash, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  StartQtoneCashoutBatchBody, RefreshQtoneCashoutBatchParams,
  StartQtoneCashoutBatchResponse,
} from "@workspace/api-zod";
import {
  db, qtoneCashoutBatchesTable, qtoneCreatorCashoutRequestsTable,
  qtoneCreatorPayoutVerificationsTable, qtoneCreatorsTable, qtoneAdminAuditTable,
} from "@workspace/db";
import { getQtoneUserId, isQtoneSameOriginRequest, requireQtoneAdmin } from "../lib/qtone-auth";
import { getBeSoftConnection, resolveBeSoftEndpoints } from "../lib/besoft";
import { beSoftRequest, findTransactionId } from "../lib/paid-radio";
import { batchEvidence, type BatchSnapshot } from "../lib/cashout-batch-evidence";
import { markCashoutPaid } from "./qtone-cashouts";
import { creatorFundingNumber } from "../lib/company-policy-service";
import {
  PlayPawaRequestError, playPawaConfigured, submitPlayPawaCombined, getPlayPawaCollectionStatus, getPlayPawaTransferStatus,
} from "../lib/qtone-playpawa";
import { playPawaCreatorPayload, playPawaCreatorReferences, playPawaCreatorEvidence } from "../lib/playpawa-cashout-evidence";

const router: IRouter = Router();
const batches = qtoneCashoutBatchesTable;
const requests = qtoneCreatorCashoutRequestsTable;
router.use("/qtone/admin/cashout-batches", (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method === "POST" && !isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open the administrator payout screen before approving or checking a batch." });
    return;
  }
  next();
});
const normalize = (phone: string) => phone.replace(/\D/g, "");
const validPhone = (phone: string) => /^2507\d{8}$/.test(phone);
function key() {
  if (!process.env.SESSION_SECRET) throw new Error("Funding encryption is unavailable.");
  return createHash("sha256").update(process.env.SESSION_SECRET).digest();
}
function encrypt(value: string) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map(part => part.toString("base64url")).join(".");
}
function decrypt(value: string) {
  const [iv, tag, body] = value.split(".").map(part => Buffer.from(part, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", key(), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(body), cipher.final()]).toString("utf8");
}
class Conflict extends Error {}

async function getBatch(id: string) {
  const [batch] = await db.select().from(batches).where(eq(batches.id, id));
  if (!batch) return null;
  const members = await db.select({ id: requests.id, status: requests.status })
    .from(requests).where(eq(requests.batchId, id));
  const snapshot = JSON.parse(decrypt(batch.snapshotCiphertext)) as BatchSnapshot;
  return StartQtoneCashoutBatchResponse.parse({
    id: batch.id, amountMinor: batch.amountMinor, currencyCode: "RWF", status: batch.status,
    payerLast4: batch.payerLast4, requestedAt: batch.requestedAt.toISOString(),
    requestIds: snapshot.credits.map(credit => credit.requestId), requestCount: snapshot.credits.length,
    paidCount: batch.status === "paid" ? snapshot.credits.length : members.filter(member => member.status === "paid").length,
    providerTransactionId: batch.providerTransactionId, failureCode: batch.failureCode,
    provider: snapshot.provider ?? "besoft",
    collectionTransactionReference: snapshot.playpawa?.collectionReference ?? null,
  });
}

async function reconcile(id: string, actorId: string, responses: unknown[]) {
  const [batch] = await db.select().from(batches).where(eq(batches.id, id));
  if (!batch || ["paid", "failed"].includes(batch.status)) return;
  const snapshot = JSON.parse(decrypt(batch.snapshotCiphertext)) as BatchSnapshot;
  const previous = await db.select().from(requests).where(eq(requests.batchId, id));
  if (previous.length !== snapshot.credits.length) {
    await db.update(batches).set({
      status: "review", failureCode: "missing_financial_request", updatedAt: new Date(),
    }).where(eq(batches.id, id));
    return;
  }
  snapshot.debitReference = batch.providerTransactionId;
  for (const credit of snapshot.credits) {
    credit.reference = previous.find(row => row.id === credit.requestId)?.creditTransactionId;
  }
  const evidence = snapshot.provider === "playpawa"
    ? playPawaCreatorEvidence(snapshot, responses) : batchEvidence(snapshot, responses);
  const hasAnyCredit = evidence.credits.some(credit => credit.state === "paid");
  const alreadyPaid = previous.some(row => row.status === "paid");
  // Failed credit after a successful debit stays reserved for reconciliation, not automatically retried.
  const definitiveDebitFailure = !evidence.hasFee && evidence.debit.state === "failed" && !hasAnyCredit && !alreadyPaid &&
    (snapshot.provider !== "playpawa" || evidence.credits.every(credit => credit.state === "failed"));
  for (const credit of evidence.credits) {
    if (credit.reference) {
      await db.update(requests).set({ creditTransactionId: credit.reference })
        .where(and(eq(requests.id, credit.requestId), eq(requests.batchId, id)));
    }
    if (evidence.debit.state === "paid" && !evidence.hasFee && credit.state === "paid" && credit.reference) {
      await db.update(requests).set({ creditTransactionId: credit.reference, updatedAt: new Date() })
        .where(and(eq(requests.id, credit.requestId), eq(requests.batchId, id)));
      await markCashoutPaid(credit.requestId, actorId);
      continue;
    }
    const state = definitiveDebitFailure ? "failed"
      : evidence.hasFee || credit.state === "failed" || evidence.debit.state === "unknown" || evidence.debit.state === "failed" ? "review"
        : evidence.debit.state === "paid" ? "processing" : "awaiting_debit";
    await db.update(requests).set({
      status: state, failureCode: definitiveDebitFailure ? "batch_debit_failed"
        : state === "review" ? "batch_requires_reconciliation" : null,
      updatedAt: new Date(),
    }).where(and(eq(requests.id, credit.requestId), eq(requests.batchId, id),
      inArray(requests.status, ["starting", "awaiting_debit", "processing", "review"])));
  }
  // Lock the batch while computing the final aggregate so overlapping refreshes cannot regress it.
  await db.transaction(async tx => {
    await tx.select({ id: batches.id }).from(batches).where(eq(batches.id, id)).for("update");
    const rows = await tx.select({ status: requests.status }).from(requests).where(eq(requests.batchId, id));
    const state = rows.length !== snapshot.credits.length ? "review"
      : rows.every(row => row.status === "paid") ? "paid"
      : rows.every(row => row.status === "failed") ? "failed"
        : rows.some(row => row.status === "review") ? "review"
          : rows.some(row => ["processing", "paid"].includes(row.status)) ? "processing" : "awaiting_debit";
    await tx.update(batches).set({
      status: state, updatedAt: new Date(),
      failureCode: state === "review" ? "per_credit_evidence_or_fee_review"
        : state === "failed" ? "batch_debit_failed" : null,
    }).where(and(eq(batches.id, id), inArray(batches.status, ["starting", "awaiting_debit", "processing", "review"])));
  });
}

router.get("/qtone/admin/cashout-batches", requireQtoneAdmin, async (req, res) => {
  try {
    const rows = await db.select({ id: batches.id }).from(batches).orderBy(desc(batches.requestedAt)).limit(50);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(await Promise.all(rows.map(row => getBatch(row.id))));
  } catch {
    req.log.error("Could not load creator payout batches.");
    res.status(503).json({ error: "Payout batches could not be loaded." });
  }
});

async function refreshPlayPawaBatch(id: string, actorId: string) {
  const [batch] = await db.select().from(batches).where(eq(batches.id, id));
  if (!batch?.providerTransactionId || ["paid", "failed"].includes(batch.status)) return;
  const snapshot = JSON.parse(decrypt(batch.snapshotCiphertext)) as BatchSnapshot;
  if (snapshot.provider !== "playpawa") throw new Error("Provider mismatch.");
  const collection = await getPlayPawaCollectionStatus(batch.providerTransactionId);
  const responses: unknown[] = [collection];
  const ids = Object.values(snapshot.playpawa?.credits ?? {}).map(credit => credit.id);
  for (let offset = 0; offset < ids.length; offset += 4) {
    const results = await Promise.allSettled(ids.slice(offset, offset + 4).map(getPlayPawaTransferStatus));
    results.forEach(result => { if (result.status === "fulfilled") responses.push(result.value); });
  }
  await reconcile(id, actorId, responses);
}

router.post("/qtone/admin/cashout-batches", requireQtoneAdmin, async (req, res) => {
  const parsed = StartQtoneCashoutBatchBody.safeParse(req.body);
  if (!parsed.success || new Set(parsed.data.requestIds).size !== parsed.data.requestIds.length) {
    res.status(400).json({ error: "Select 1–20 distinct pending requests and confirm the funding number." }); return;
  }
  const body = parsed.data;
  const provider = body.provider ?? "besoft";
  const ids = [...body.requestIds].sort();
  const actor = (await getQtoneUserId(req))!;
  const [existing] = await db.select().from(batches).where(eq(batches.idempotencyKey, body.idempotencyKey));
  if (existing) {
    const saved = await getBatch(existing.id);
    if (existing.approvedBy !== actor || saved?.payerLast4 !== body.confirmPayerLast4 ||
        saved?.provider !== provider ||
        JSON.stringify(saved?.requestIds.slice().sort()) !== JSON.stringify(ids)) {
      res.status(409).json({ error: "This approval key belongs to a different selection." }); return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.json(saved); return; // An approval replay NEVER sends another provider request.
  }
  const payer = normalize(await creatorFundingNumber());
  if (!validPhone(payer) || payer.slice(-4) !== body.confirmPayerLast4) {
    res.status(400).json({ error: "Confirm the last four digits of the configured Creator Fund phone." }); return;
  }
  if (provider === "playpawa" && (!playPawaConfigured() || !/^2507[89]\d{7}$/.test(payer))) {
    res.status(409).json({ error: "Configure PlayPawa credentials and an MTN Rwanda Creator Fund phone before approval." }); return;
  }
  if (provider === "besoft") {
    const connection = await getBeSoftConnection();
    const available = (code: string, direction: string) => connection.methods.some(method =>
      method.code === code && method.direction === direction && method.country === "RW" && method.currency === "RWF");
    if (connection.status !== "connected" || !available("mtn_momo_collection", "debit") ||
        !available("mtn_momo_disbursement", "credit")) {
      res.status(409).json({ error: "BeSoft Rwanda collection and disbursement must both be available." }); return;
    }
  }
  const id = randomUUID(), providerKey = `qtone-batch-${id}`;
  let snapshot: BatchSnapshot;
  try {
    snapshot = await db.transaction(async tx => {
      const selected = await tx.select().from(requests)
        .where(inArray(requests.id, ids)).orderBy(asc(requests.id)).for("update");
      if (selected.length !== ids.length || selected.some(row =>
        row.status !== "requested" || row.batchId || row.currencyCode !== "RWF" ||
        !Number.isSafeInteger(row.amountMinor) || row.amountMinor < 1)) {
        throw new Conflict("A selected request is no longer available. Refresh the request list.");
      }
      const credits: BatchSnapshot["credits"] = [];
      for (const row of selected) {
        const [verification] = await tx.select().from(qtoneCreatorPayoutVerificationsTable).where(and(
          eq(qtoneCreatorPayoutVerificationsTable.id, row.payoutVerificationId),
          eq(qtoneCreatorPayoutVerificationsTable.userId, row.userId),
          eq(qtoneCreatorPayoutVerificationsTable.status, "verified"),
          eq(qtoneCreatorPayoutVerificationsTable.countryCode, "RW"),
          eq(qtoneCreatorPayoutVerificationsTable.currencyCode, "RWF"),
          eq(qtoneCreatorPayoutVerificationsTable.payoutMethod, "mtn_momo_disbursement"),
        )).for("share");
        const [creator] = await tx.select({ status: qtoneCreatorsTable.status }).from(qtoneCreatorsTable)
          .where(eq(qtoneCreatorsTable.id, row.creatorId));
        if (!verification || creator?.status !== "active") throw new Conflict("A selected creator or verified payout account is unavailable.");
        const payee = normalize(decrypt(verification.phoneCiphertext));
        if (!validPhone(payee) || payee === payer) throw new Conflict("A creator payout must be valid and different from the funding number.");
        credits.push({ requestId: row.id, amountMinor: row.amountMinor, payee, key: `${row.providerIdempotencyKey}-credit` });
      }
      const total = credits.reduce((sum, credit) => sum + credit.amountMinor, 0);
      if (!Number.isSafeInteger(total)) throw new Conflict("The selected total exceeds the supported amount.");
      const frozen: BatchSnapshot = { provider, payer, total, debitKey: `${providerKey}-debit`, credits };
      if (provider === "playpawa") playPawaCreatorPayload(frozen);
      await tx.insert(batches).values({
        id, idempotencyKey: body.idempotencyKey, amountMinor: total, status: "starting",
        snapshotCiphertext: encrypt(JSON.stringify(frozen)), payerLast4: payer.slice(-4), approvedBy: actor,
      });
      await tx.update(requests).set({
        batchId: id, status: "starting", approvedBy: actor, approvedAt: new Date(), updatedAt: new Date(),
      }).where(inArray(requests.id, ids));
      await tx.insert(qtoneAdminAuditTable).values({
        actorId: actor, action: "creator_cashout_batch_approved", entityType: "creator_cashout_batch",
        entityId: id, beforeState: null,
        afterState: { provider, requestIds: ids, amountMinor: total, currencyCode: "RWF", payerLast4: payer.slice(-4), ip: req.ip },
        note: `Administrator selected ${provider} for one Creator Fund phone debit and separately tracked creator credits. Phone approval is still required.`,
      });
      return frozen;
    });
  } catch (error) {
    const [duplicate] = await db.select({ id: batches.id }).from(batches).where(eq(batches.idempotencyKey, body.idempotencyKey));
    if (duplicate) { res.status(409).json({ error: "This approval already exists. Refresh batches; do not approve another debit." }); return; }
    if (error instanceof Conflict) { res.status(409).json({ error: error.message }); return; }
    req.log.error("Could not reserve creator payout batch. No debit was submitted.");
    res.status(503).json({ error: "The payout selection could not be reserved. No debit was submitted." }); return;
  }
  // The DB claim is committed before the external call. A crash or timeout remains reserved for review.
  try {
    if (provider === "besoft") {
      const response = await beSoftRequest(resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "").debitCredit, "POST", {
        idempotency_key: providerKey,
        debit: { amount: snapshot.total, currency: "RWF", country: "RW", payer_identifier: snapshot.payer,
          payment_method: "mtn_momo_collection", description: `QTONE creator batch ${id}`, idempotency_key: snapshot.debitKey },
        credits: snapshot.credits.map(credit => ({
          amount: credit.amountMinor, currency: "RWF", country: "RW", payee_identifier: credit.payee,
          payment_method: "mtn_momo_disbursement", description: `QTONE cash-out ${credit.requestId}`, idempotency_key: credit.key,
        })),
      });
      const data = response && typeof response === "object" && "data" in response
        ? response.data as { debit?: { id?: unknown } } | null : null;
      const reference = typeof data?.debit?.id === "string" ? data.debit.id : findTransactionId(response);
      await db.update(batches).set({ providerTransactionId: reference, status: reference ? "awaiting_debit" : "review",
        failureCode: reference ? null : "missing_provider_reference", updatedAt: new Date() }).where(eq(batches.id, id));
      await db.update(requests).set({ providerTransactionId: reference, status: reference ? "awaiting_debit" : "review",
        failureCode: reference ? null : "missing_provider_reference", updatedAt: new Date() }).where(eq(requests.batchId, id));
      if (reference) await reconcile(id, actor, [response]);
      res.setHeader("Cache-Control", "private, no-store");
      res.json(await getBatch(id)); return;
    }
    const response = await submitPlayPawaCombined(playPawaCreatorPayload(snapshot));
    const reference = response.transactionId && /^[1-9]\d{0,14}$/.test(response.transactionId) ? response.transactionId : null;
    snapshot.playpawaSubmission = response.body;
    // Save the debit lookup before correlating credits, even if the latter is incomplete.
    await db.update(batches).set({
      providerTransactionId: reference, status: reference ? "awaiting_debit" : "review",
      snapshotCiphertext: encrypt(JSON.stringify(snapshot)),
      failureCode: reference ? null : "missing_provider_reference", updatedAt: new Date(),
    }).where(eq(batches.id, id));
    if (!reference) throw new Error("Missing collection lookup.");
    snapshot.playpawa = playPawaCreatorReferences(snapshot, response.body, reference);
    await db.update(batches).set({ snapshotCiphertext: encrypt(JSON.stringify(snapshot)), updatedAt: new Date() })
      .where(eq(batches.id, id));
    await db.update(requests).set({
      providerTransactionId: reference, status: reference ? "awaiting_debit" : "review",
      failureCode: reference ? null : "missing_provider_reference", updatedAt: new Date(),
    }).where(eq(requests.batchId, id));
    // Acceptance is never settlement. Only GET evidence can mark a creator paid.
    try { await refreshPlayPawaBatch(id, actor); } catch { /* Preserve the original pending request. */ }
  } catch (error) {
    if (provider === "playpawa" && error instanceof PlayPawaRequestError && error.providerBody) {
      snapshot.playpawaSubmission = error.providerBody;
      if (error.collectionId) {
        try { snapshot.playpawa = playPawaCreatorReferences(snapshot, error.providerBody, error.collectionId); } catch { /* Retain uncorrelated raw evidence encrypted. */ }
      }
      await db.update(batches).set({
        snapshotCiphertext: encrypt(JSON.stringify(snapshot)), providerTransactionId: error.collectionId,
      }).where(eq(batches.id, id));
      if (error.collectionId) await db.update(requests).set({ providerTransactionId: error.collectionId })
        .where(eq(requests.batchId, id));
    }
    const code = error && typeof error === "object" && "statusCode" in error ? error.statusCode : null;
    // An HTTP rejection is not independently verified proof that no debit occurred.
    // Keep every submission exception reserved; only correlated provider evidence can release it.
    const rejected = code === 400 || code === 422;
    const status = "review";
    const failureCode = rejected ? "provider_rejected_requires_reconciliation" : "provider_outcome_unknown";
    await db.update(batches).set({ status, failureCode, updatedAt: new Date() }).where(eq(batches.id, id));
    await db.update(requests).set({ status, failureCode, updatedAt: new Date() })
      .where(and(eq(requests.batchId, id), inArray(requests.status, ["starting", "awaiting_debit", "processing", "review"])));
    req.log.warn({ batchId: id }, "Batch submission did not produce a confirmed outcome; no automatic retry.");
  }
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await getBatch(id));
});

router.post("/qtone/admin/cashout-batches/:batchId/refresh", requireQtoneAdmin, async (req, res) => {
  const parsed = RefreshQtoneCashoutBatchParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Choose a valid payout batch." }); return; }
  const id = parsed.data.batchId;
  const [batch] = await db.select().from(batches).where(eq(batches.id, id));
  if (!batch) { res.status(404).json({ error: "Payout batch not found." }); return; }
  if (["paid", "failed"].includes(batch.status)) { res.json(await getBatch(id)); return; }
  if (!batch.providerTransactionId) {
    res.status(409).json({ error: "No provider reference is available. Reconcile this batch with its recorded provider; do not create another debit." }); return;
  }
  const snapshot = JSON.parse(decrypt(batch.snapshotCiphertext)) as BatchSnapshot;
  try {
    if (snapshot.provider === "playpawa") {
      await refreshPlayPawaBatch(id, (await getQtoneUserId(req))!);
      res.json(await getBatch(id)); return;
    }
    const endpoint = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "").transactionStatus(batch.providerTransactionId);
    const statusBody = await beSoftRequest(endpoint, "GET");
    const detailsEndpoint = new URL(endpoint);
    detailsEndpoint.pathname = detailsEndpoint.pathname.replace(/\/status$/, "");
    const details = await beSoftRequest(detailsEndpoint, "GET");
    const children = await db.select({ reference: requests.creditTransactionId }).from(requests)
      .where(and(eq(requests.batchId, id), inArray(requests.status, ["starting", "awaiting_debit", "processing", "review"])));
    const creditBodies: unknown[] = [];
    const references = [...new Set(children.map(child => child.reference).filter((value): value is string => !!value))];
    for (let offset = 0; offset < references.length; offset += 4) {
      const results = await Promise.allSettled(references.slice(offset, offset + 4).map(reference => {
        const url = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "").transactionStatus(reference);
        url.pathname = url.pathname.replace(/\/status$/, "");
        return beSoftRequest(url, "GET");
      }));
      results.forEach(result => { if (result.status === "fulfilled") creditBodies.push(result.value); });
    }
    await reconcile(id, (await getQtoneUserId(req))!, [statusBody, details, ...creditBodies]);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(await getBatch(id));
  } catch {
    req.log.warn({ batchId: id }, "Batch status could not be confirmed. No debit or credit was retried.");
    res.status(503).json({ error: "Payment status could not be verified. Existing funds remain reserved." });
  }
});

export async function reconcileApprovedCreatorBatches() {
  const rows = await db.select().from(batches).where(and(
    inArray(batches.status, ["awaiting_debit", "processing"]), isNotNull(batches.providerTransactionId),
  )).orderBy(asc(batches.updatedAt)).limit(3);
  for (const batch of rows) {
    try {
      const snapshot = JSON.parse(decrypt(batch.snapshotCiphertext)) as BatchSnapshot;
      if (snapshot.provider === "playpawa") {
        await refreshPlayPawaBatch(batch.id, "system:playpawa-reconciliation");
        continue;
      }
      const endpoint = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "").transactionStatus(batch.providerTransactionId!);
      const details = new URL(endpoint); details.pathname = details.pathname.replace(/\/status$/, "");
      const responses = await Promise.all([beSoftRequest(endpoint, "GET"), beSoftRequest(details, "GET")]);
      const children = await db.select({ reference: requests.creditTransactionId }).from(requests).where(and(
        eq(requests.batchId, batch.id), inArray(requests.status, ["starting", "awaiting_debit", "processing", "review"]),
      ));
      const references = [...new Set(children.map(child => child.reference).filter((ref): ref is string => !!ref))];
      for (let offset = 0; offset < references.length; offset += 4) {
        const values = await Promise.allSettled(references.slice(offset, offset + 4).map(ref => {
          const url = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "").transactionStatus(ref);
          url.pathname = url.pathname.replace(/\/status$/, ""); return beSoftRequest(url, "GET");
        }));
        values.forEach(value => { if (value.status === "fulfilled") responses.push(value.value); });
      }
      await reconcile(batch.id, "system:besoft-reconciliation", responses);
    } catch { /* An unavailable status must never trigger another debit or release funds. */ }
  }
}
export default router;
