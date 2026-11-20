import { createHash, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db, fundExchangesTable as exchanges, fundExchangeProofsTable as proofs,
  companyFinanceAuditTable as audit, companySettlementsTable as settlements,
  qtoneEligibleSalesTable as sales, qtoneRewardRulesTable as rules } from "@workspace/db";
import { RequestMyFundExchangeBody, RequestPoolFundExchangeBody, ProposeFundExchangeApprovalBody,
  ConfirmFundExchangeApprovalBody, RequestFundExchangeProofUploadBody, GetMyFundExchangesResponse,
  GetAdminFundExchangesResponse } from "@workspace/api-zod";
import { getQtoneUserId, getQtoneCreatorForUser, getVerifiedQtoneEmail, isQtoneSameOriginRequest,
  requireQtoneAdmin, requireQtoneCreator, requireQtoneAuth, isQtoneAdmin } from "../lib/qtone-auth";
import { resolvePlatformMarket, isCountryInPlatformMarket } from "../lib/platform-market";
import { appendFinanceAudit, financeHash, sealFinance, openFinance, creatorFundingNumber, type FinanceTx } from "../lib/company-policy-service";
import { exchangeQuote, poolExchangeBalances, creatorExchangeBalances, publicExchange } from "../lib/fund-exchange";
import { canApproveExchange, canCompleteExchange, currencyDigits } from "../lib/fund-exchange-policy";
import { QtoneObjectStorage } from "../lib/qtone-object-storage";
import { sendQtoneAdminAnnouncement } from "../lib/email-notifications";

const router = Router(), storage = new QtoneObjectStorage();
class ExchangeError extends Error { constructor(message: string, public status = 400) { super(message); } }
const lock = async (tx: FinanceTx) => {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-fund-cashouts'))`);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qtone-creator-fund-rewards'))`);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('fund-exchanges'))`);
};
const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
router.use(["/qtone/me/exchanges", "/qtone/admin/exchanges", "/qtone/exchanges"], (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET" && !isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open currency exchange inside your account." }); return;
  }
  next();
});
async function report(req: Request, admin: boolean) {
  const actor = (await getQtoneUserId(req))!, market = resolvePlatformMarket(req);
  const creator = admin ? null : await getQtoneCreatorForUser(actor);
  if (!admin && (!creator || !isCountryInPlatformMarket(market, creator.countryCode))) throw new ExchangeError("No creator profile in this market.", 403);
  const rows = await db.select().from(exchanges).where(and(eq(exchanges.market, market),
    admin ? undefined : eq(exchanges.creatorId, creator!.id))).orderBy(desc(exchanges.createdAt)).limit(500);
  return { exchanges: await Promise.all(rows.map(publicExchange)),
    balances: await (admin ? poolExchangeBalances(db, market) : creatorExchangeBalances(db, creator!.id, creator!.countryCode)),
    companyCurrency: market === "monetix" ? "EUR" : "RWF",
    rateNotice: "ExchangeRate-API indicative online rates. A request reserves funds but sends no money. An administrator must approve and document the manual transfer. Company shares are not converted." };
}
router.get("/qtone/me/exchanges", requireQtoneCreator, async (req, res) => {
  res.json(GetMyFundExchangesResponse.parse(await report(req, false)));
});
router.get("/qtone/admin/exchanges", requireQtoneAdmin, async (req, res) => {
  res.json(GetAdminFundExchangesResponse.parse(await report(req, true)));
});
async function requestExchange(req: Request, admin: boolean) {
  const parsed = (admin ? RequestPoolFundExchangeBody : RequestMyFundExchangeBody).safeParse(req.body);
  if (!parsed.success) throw new ExchangeError("Check the currency, amount and receiving account.");
  const body = parsed.data, actor = (await getQtoneUserId(req))!, market = resolvePlatformMarket(req);
  if (market === "monetix") throw new ExchangeError("Monetix funds now require the monthly statement and 30-day hold. Review and settle them in Monthly Revenue; historical exchanges remain available for reconciliation.", 409);
  const creator = admin ? null : await getQtoneCreatorForUser(actor);
  if (!isCountryInPlatformMarket(market, body.countryCode) || !admin && (!creator || creator.countryCode !== body.countryCode))
    throw new ExchangeError("The country does not belong to this account's market.", 403);
  if (!admin && body.feeMinor !== 0) throw new ExchangeError("Creators cannot introduce an exchange fee.");
  const key = `${actor}:${body.idempotencyKey}`;
  const [existing] = await db.select().from(exchanges).where(eq(exchanges.idempotencyKey, key));
  const checkIntent = (existing: typeof exchanges.$inferSelect) => {
    if (existing.sourceMinor !== body.sourceMinor || existing.feeMinor !== body.feeMinor ||
      existing.sourceCurrency !== body.sourceCurrency || existing.targetCurrency !== body.targetCurrency ||
      existing.market !== market || existing.countryCode !== body.countryCode || existing.kind !== (admin ? "pool" : "creator") ||
      openFinance<string>(existing.recipientCipher) !== body.recipient) throw new ExchangeError("Use a new request for changed exchange details.", 409);
    return existing;
  };
  if (existing) return checkIntent(existing);
  if (admin && !["USD", "EUR"].includes(body.sourceCurrency)) throw new ExchangeError("Country pools exchange recorded USD or EUR creator contributions only.");
  if (admin && body.countryCode === "RW" && body.targetCurrency !== "RWF")
    throw new ExchangeError("The Rwanda Creator Fund must be funded in RWF.");
  if (admin && body.countryCode === "RW" && body.recipient.replace(/\D/g, "") !== (await creatorFundingNumber()).replace(/\D/g, ""))
    throw new ExchangeError("Use the Creator Fund receiving number approved in payment settings.");
  const balancesBefore = admin ? await poolExchangeBalances(db, market) : await creatorExchangeBalances(db, creator!.id, creator!.countryCode);
  const sourceBalance = balancesBefore.find(b => b.countryCode === body.countryCode && b.currencyCode === body.sourceCurrency);
  if (!sourceBalance || sourceBalance.availableMinor < body.sourceMinor) throw new ExchangeError("Insufficient released source funds.", 409);
  if (balancesBefore.filter(b => b.currencyCode === body.sourceCurrency && b.countryCode === body.countryCode).length !== 1)
    throw new ExchangeError("This currency has inconsistent ledger units. Administrator reconciliation is required.", 409);
  const targetRules = await db.select({ exponent: rules.currencyExponent }).from(rules).where(and(
    eq(rules.countryCode, body.countryCode), eq(rules.currencyCode, body.targetCurrency)));
  const exponents = [...new Set(targetRules.map(r => r.exponent))];
  if (exponents.length > 1) throw new ExchangeError("Target-currency ledger units need reconciliation.", 409);
  const sourceExponent = sourceBalance.currencyExponent, targetExponent = exponents[0] ?? currencyDigits(body.targetCurrency);
  const quote = await exchangeQuote(body.sourceCurrency, body.targetCurrency, body.sourceMinor, body.feeMinor, sourceExponent, targetExponent);
  return db.transaction(async tx => {
    await lock(tx);
    const [retry] = await tx.select().from(exchanges).where(eq(exchanges.idempotencyKey, key));
    if (retry) return checkIntent(retry);
    const balances = admin ? await poolExchangeBalances(tx, market) : await creatorExchangeBalances(tx, creator!.id, creator!.countryCode);
    const balance = balances.find(b => b.countryCode === body.countryCode && b.currencyCode === body.sourceCurrency);
    if (!balance || balance.availableMinor < body.sourceMinor) throw new ExchangeError("Insufficient unreserved Creator Fund or released earnings.", 409);
    if (!admin && body.sourceCurrency === "RWF" && market === "qtone") {
      const { creatorFundCashoutAvailableRwf } = await import("../lib/qtone-creator-fund");
      if (body.sourceMinor > await creatorFundCashoutAvailableRwf(tx)) throw new ExchangeError("The confirmed local Creator Fund does not cover this request.", 409);
    }
    const [row] = await tx.insert(exchanges).values({ ...quote, market, kind: admin ? "pool" : "creator",
      countryCode: body.countryCode, creatorId: creator?.id ?? null, requestedBy: actor, idempotencyKey: key,
      sourceCurrency: body.sourceCurrency, targetCurrency: body.targetCurrency, sourceExponent, targetExponent, sourceMinor: body.sourceMinor,
      feeMinor: body.feeMinor, recipientCipher: sealFinance(body.recipient), status: "requested" }).returning();
    await appendFinanceAudit(tx, { actorId: actor, ip: req.ip ?? "unknown", action: "fund_exchange_requested",
      details: { exchangeId: row.id, market, kind: row.kind, ...body, recipient: undefined, idempotencyKey: undefined, ...quote } });
    return row;
  });
}
router.post("/qtone/me/exchanges", requireQtoneCreator, async (req, res) => res.json(await publicExchange(await requestExchange(req, false))));
router.post("/qtone/admin/exchanges", requireQtoneAdmin, async (req, res) => res.json(await publicExchange(await requestExchange(req, true))));

async function getExchange(req: Request, tx: Pick<FinanceTx, "select"> = db) {
  if (!uuid(req.params.exchangeId)) throw new ExchangeError("Exchange not found.", 404);
  const [row] = await tx.select().from(exchanges).where(and(eq(exchanges.id, String(req.params.exchangeId)),
    eq(exchanges.market, resolvePlatformMarket(req))));
  if (!row) throw new ExchangeError("Exchange not found.", 404);
  return row;
}
async function sealProof(exchangeId: string, proofId: string) {
  const [proof] = await db.select().from(proofs).where(and(eq(proofs.id, proofId), eq(proofs.exchangeId, exchangeId)));
  if (!proof) throw new ExchangeError("Choose a supporting document uploaded for this exchange.");
  if (proof.verifiedAt && proof.sha256 && proof.generation) return proof;
  const file = await storage.getFile(proof.objectPath), [metadata] = await file.getMetadata();
  if (Number(metadata.size) !== proof.fileSize || Number(metadata.size) > 10_485_760) throw new ExchangeError("The uploaded document size does not match.");
  const pinned = file.bucket.file(file.name, { generation: metadata.generation });
  const [bytes] = await pinned.download();
  const valid = proof.contentType === "application/pdf" ? bytes.subarray(0, 5).toString() === "%PDF-" :
    proof.contentType === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) :
      bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!valid) throw new ExchangeError("Choose a genuine PDF, JPG or PNG document.");
  // Seal a copy at a backend-only object name. The upload URL can never overwrite it.
  const id = randomUUID(), objectPath = `/objects/qtone/${id}`;
  const destination = file.bucket.file(`${file.name.slice(0, file.name.lastIndexOf("/") + 1)}${id}`);
  await pinned.copy(destination, { preconditionOpts: { ifGenerationMatch: 0 } });
  const [sealedMetadata] = await destination.getMetadata();
  const [saved] = await db.update(proofs).set({ objectPath, generation: String(sealedMetadata.generation),
    sha256: createHash("sha256").update(bytes).digest("hex"), verifiedAt: new Date() })
    .where(and(eq(proofs.id, proof.id), sql`${proofs.verifiedAt} is null`)).returning();
  return saved ?? (await db.select().from(proofs).where(eq(proofs.id, proof.id)))[0];
}
router.post("/qtone/admin/exchanges/:exchangeId/proofs", requireQtoneAdmin, async (req, res) => {
  const parsed = RequestFundExchangeProofUploadBody.safeParse(req.body);
  if (!parsed.success) throw new ExchangeError("Choose a PDF, JPG or PNG no larger than 10 MiB.");
  const row = await getExchange(req);
  if (row.status !== "approved") throw new ExchangeError("Approve the conversion before attaching transfer evidence.");
  const attached = await db.select({ id: proofs.id }).from(proofs).where(eq(proofs.exchangeId, row.id));
  if (attached.length >= 5) throw new ExchangeError("At most five supporting documents can be attached.");
  const upload = await storage.createUpload(), actor = (await getQtoneUserId(req))!;
  const [proof] = await db.insert(proofs).values({ exchangeId: row.id, objectPath: upload.objectPath, uploadedBy: actor,
    fileName: parsed.data.fileName.replace(/[^\p{L}\p{N} ._-]/gu, "_"), fileSize: parsed.data.fileSize,
    contentType: parsed.data.contentType }).returning();
  res.json({ proofId: proof.id, uploadUrl: upload.uploadUrl });
});
router.post("/qtone/admin/exchanges/:exchangeId/approval", requireQtoneAdmin, async (req, res) => {
  const parsed = ProposeFundExchangeApprovalBody.safeParse(req.body);
  if (!parsed.success) throw new ExchangeError("Check the approval details and note.");
  const body = parsed.data, row = await getExchange(req);
  if (body.action === "approve" && !canApproveExchange(row.status, row.expiresAt, new Date()))
    throw new ExchangeError("This quote expired or was already reviewed. Create a fresh request.", 409);
  if (body.action === "reject" && !["requested", "approved"].includes(row.status))
    throw new ExchangeError("This exchange cannot be rejected.", 409);
  if (body.action === "complete") {
    if (row.status !== "approved") throw new ExchangeError("Approve the exchange before recording its manual transfer.");
    if (!body.proofId || !body.transferReference || !body.actualTargetMinor) throw new ExchangeError("Actual amount, reference and proof are required.");
    const proof = await sealProof(row.id, body.proofId);
    if (!canCompleteExchange(row.kind, row.status, row.targetMinor, body.actualTargetMinor, !!proof.verifiedAt))
      throw new ExchangeError("Approve first. Creator payouts must cover at least the approved local amount.");
  }
  const actor = (await getQtoneUserId(req))!, email = await getVerifiedQtoneEmail(actor);
  if (!email) throw new ExchangeError("A verified administrator email is required.", 403);
  const code = randomInt(0, 1_000_000).toString().padStart(6, "0"), expiresAt = new Date(Date.now() + 600_000);
  await db.transaction(async tx => {
    await lock(tx);
    const current = await getExchange(req, tx);
    const [recent] = await tx.select({ count: sql<number>`count(*)` }).from(audit).where(and(
      eq(audit.actorId, actor), eq(audit.action, "fund_exchange_otp_requested"),
      gte(audit.createdAt, new Date(Date.now() - 3_600_000))));
    if (current.approvalRequestedAt && Date.now() - current.approvalRequestedAt.getTime() < 60_000 ||
      Number(recent.count) >= 20) throw new ExchangeError("Wait before requesting another approval code.", 429);
    if (current.status !== row.status) throw new ExchangeError("This exchange changed. Refresh it.", 409);
    await tx.update(exchanges).set({ approvalCipher: sealFinance(body), approvalActor: actor,
      approvalEmailHash: financeHash(email), approvalHash: financeHash(`${row.id}:${actor}:${code}`),
      approvalExpiresAt: expiresAt, approvalAttempts: 0, approvalRequestedAt: new Date() }).where(eq(exchanges.id, row.id));
    await appendFinanceAudit(tx, { actorId: actor, action: "fund_exchange_otp_requested", ip: req.ip ?? "unknown",
      details: { exchangeId: row.id, market: row.market, approval: body } });
  });
  try {
    await sendQtoneAdminAnnouncement(email, "Approve creator currency exchange",
      `Code: ${code}\nAction: ${body.action}\nExchange: ${row.id}\n${row.sourceMinor} ${row.sourceCurrency} minor units → ${row.targetMinor} ${row.targetCurrency} minor units.\nSource fee: ${row.feeMinor} minor units.\nRecipient: ${openFinance<string>(row.recipientCipher)}\n${body.actualTargetMinor ? `Actual transfer: ${body.actualTargetMinor} ${row.targetCurrency} minor units\n` : ""}${body.transferReference ? `Transfer: ${body.transferReference}\n` : ""}Expires in 10 minutes. This does not send a bank or Mobile Money payment.`, row.market as "qtone" | "monetix");
  } catch {
    await db.update(exchanges).set({ approvalHash: null }).where(and(eq(exchanges.id, row.id), eq(exchanges.approvalHash, financeHash(`${row.id}:${actor}:${code}`))));
    throw new ExchangeError("The approval email could not be sent. No conversion was approved.", 503);
  }
  res.json({ expiresAt: expiresAt.toISOString() });
});
router.post("/qtone/admin/exchanges/:exchangeId/confirm", requireQtoneAdmin, async (req, res) => {
  const parsed = ConfirmFundExchangeApprovalBody.safeParse(req.body);
  if (!parsed.success) throw new ExchangeError("Enter the six-digit email code.");
  const actor = (await getQtoneUserId(req))!, email = await getVerifiedQtoneEmail(actor);
  if (!email) throw new ExchangeError("A verified administrator email is required.", 403);
  const outcome = await db.transaction(async tx => {
    await lock(tx);
    const row = await getExchange(req, tx);
    if (!row.approvalHash || !row.approvalCipher || row.approvalActor !== actor || row.approvalEmailHash !== financeHash(email) ||
      !row.approvalExpiresAt || row.approvalExpiresAt < new Date() || row.approvalAttempts >= 5)
      return { error: "Approval expired, locked or already used." };
    const expected = Buffer.from(row.approvalHash), supplied = Buffer.from(financeHash(`${row.id}:${actor}:${parsed.data.code}`));
    if (!timingSafeEqual(expected, supplied)) {
      await tx.update(exchanges).set({ approvalAttempts: row.approvalAttempts + 1 }).where(eq(exchanges.id, row.id));
      await appendFinanceAudit(tx, { actorId: actor, action: "fund_exchange_otp_rejected", ip: req.ip ?? "unknown", details: { exchangeId: row.id } });
      return { error: "Incorrect code. Five failed attempts lock this approval." };
    }
    const action = openFinance<{ action: string; note: string; actualTargetMinor?: number; transferReference?: string; proofId?: string }>(row.approvalCipher);
    const changed: Partial<typeof exchanges.$inferInsert> = { approvalHash: null, approvalCipher: null, note: action.note };
    if (action.action === "approve") {
      if (!canApproveExchange(row.status, row.expiresAt, new Date())) return { error: "The quote expired or was already reviewed." };
      Object.assign(changed, { status: "approved", approvedBy: actor, approvedAt: new Date() });
    } else if (action.action === "reject") {
      if (!["requested", "approved"].includes(row.status)) return { error: "A completed exchange cannot be rejected." };
      Object.assign(changed, { status: "rejected" });
    } else {
      const balances = row.kind === "pool" ? await poolExchangeBalances(tx, row.market) :
        await creatorExchangeBalances(tx, row.creatorId!, row.countryCode);
      const balance = balances.find(b => b.countryCode === row.countryCode && b.currencyCode === row.sourceCurrency);
      if (!balance || balance.availableMinor < 0) return { error: "The source funds changed or were refunded. Reconcile them before confirming this transfer." };
      const [proof] = await tx.select().from(proofs).where(and(eq(proofs.id, action.proofId!), eq(proofs.exchangeId, row.id)));
      if (!canCompleteExchange(row.kind, row.status, row.targetMinor, action.actualTargetMinor!, !!proof?.verifiedAt))
        return { error: "Approve and attach verified transfer evidence first." };
      if (row.kind === "pool" && action.actualTargetMinor !== row.targetMinor && action.note.trim().length < 10)
        return { error: "Explain the difference between the reference quote and actual funding." };
      const duplicate = await tx.select({ id: exchanges.id }).from(exchanges).where(and(eq(exchanges.transferReference, action.transferReference!),
        eq(exchanges.status, "completed")));
      if (duplicate.length) return { error: "This transfer reference is already recorded." };
      const alreadyFunded = await tx.select({ id: settlements.id }).from(settlements)
        .where(sql`${settlements.evidence}->'creator'->>'reference'=${action.transferReference}
          and ${settlements.evidence}->'creator'->>'state'='paid'`).limit(1);
      if (alreadyFunded.length) return { error: "This Creator Fund receipt is already counted in company settlements." };
      Object.assign(changed, { status: "completed", actualTargetMinor: action.actualTargetMinor, transferReference: action.transferReference,
        completedBy: actor, completedAt: new Date(), settlementSnapshot: { method: "administrator_attested_manual_transfer",
          proofId: proof.id, proofSha256: proof.sha256, differenceMinor: action.actualTargetMinor! - row.targetMinor } });
      if (row.kind === "pool") {
        const product = `fund_exchange_${row.targetCurrency.toLowerCase()}`;
        await tx.insert(rules).values({ countryCode: row.countryCode, currencyCode: row.targetCurrency,
          supplierCode: "fund_exchange", productCode: product, allocationBasis: "confirmed_commission", creatorPoolBps: 10000,
          productLabel: "Manually funded Creator Fund exchange", currencyExponent: row.targetExponent,
          customerCashbackBps: 0, qtoneRevenueBps: 0, enabled: true, createdBy: actor, updatedBy: actor }).onConflictDoNothing();
        await tx.insert(sales).values({ countryCode: row.countryCode, currencyCode: row.targetCurrency, supplierCode: "fund_exchange",
          productCode: product, providerTransactionId: row.id, saleAmountMinor: action.actualTargetMinor!,
          commissionAmountMinor: action.actualTargetMinor!, creatorAllocationBps: 10000,
          saleStatus: "eligible", commissionStatus: "confirmed", occurredAt: new Date(), commissionConfirmedAt: new Date(),
          adminNote: `Manually funded conversion ${row.id}; ${action.transferReference}; proof SHA256 ${proof.sha256}. Not a customer sale.`,
          createdBy: actor, updatedBy: actor });
      }
    }
    const [updated] = await tx.update(exchanges).set(changed).where(eq(exchanges.id, row.id)).returning();
    await appendFinanceAudit(tx, { actorId: actor, action: `fund_exchange_${action.action}`, ip: req.ip ?? "unknown",
      details: { exchangeId: row.id, market: row.market, previousStatus: row.status, newStatus: updated.status,
        approval: action, rate: row.rate, rateDate: row.rateDate, sourceMinor: row.sourceMinor,
        targetMinor: row.targetMinor, settlement: updated.settlementSnapshot } });
    return { row: updated };
  });
  if (!outcome.row) throw new ExchangeError(outcome.error!, 409);
  // Notification failure cannot undo an already documented financial action.
  try {
    await sendQtoneAdminAnnouncement(email, "Creator exchange update",
      `Exchange ${outcome.row.id}\nStatus: ${outcome.row.status}\nReference: ${outcome.row.transferReference ?? "No transfer recorded"}\nView the exchange report for original amount, rate, actual amount and evidence.`, outcome.row.market as "qtone" | "monetix");
  } catch { req.log.warn("Exchange notification unavailable; financial approval remains recorded."); }
  res.json(await publicExchange(outcome.row));
});
router.get("/qtone/exchanges/:exchangeId/proofs/:proofId", requireQtoneAuth, async (req, res) => {
  const row = await getExchange(req), actor = (await getQtoneUserId(req))!;
  if (!await isQtoneAdmin(req) && (row.kind !== "creator" || row.requestedBy !== actor)) throw new ExchangeError("Document not found.", 404);
  if (!uuid(req.params.proofId)) throw new ExchangeError("Document not found.", 404);
  const [proof] = await db.select().from(proofs).where(and(eq(proofs.id, String(req.params.proofId)), eq(proofs.exchangeId, row.id)));
  if (!proof?.verifiedAt || !proof.generation) throw new ExchangeError("The transfer document is not yet sealed.", 404);
  const file = await storage.getFile(proof.objectPath);
  res.setHeader("Content-Type", proof.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="transfer-${row.id}.${proof.contentType === "application/pdf" ? "pdf" : proof.contentType === "image/png" ? "png" : "jpg"}"`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  file.bucket.file(file.name, { generation: proof.generation }).createReadStream().on("error", () => res.destroy()).pipe(res);
});
router.use(((error: unknown, req: Request, res: import("express").Response, _next: import("express").NextFunction) => {
  if (res.headersSent) { res.destroy(); return; }
  if (error instanceof ExchangeError) { res.status(error.status).json({ error: error.message }); return; }
  req.log.error({ err: error }, "Creator exchange operation failed");
  res.status(503).json({ error: "Exchange could not be confirmed. Refresh the report before retrying. No automatic transfer was sent." });
}) as import("express").ErrorRequestHandler);
export default router;
