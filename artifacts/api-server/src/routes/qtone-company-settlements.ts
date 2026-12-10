import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { Router } from "express";
import { StartQtoneCompanySettlementBody, RefreshQtoneCompanySettlementParams } from "@workspace/api-zod";
import { db, companySettlementsTable as batches, companyPaymentSettingsTable as settings } from "@workspace/db";
import { getQtoneUserId, isQtoneSameOriginRequest, requireQtoneAdmin } from "../lib/qtone-auth";
import { getBeSoftConnection, resolveBeSoftEndpoints } from "../lib/besoft";
import { beSoftRequest, findTransactionId } from "../lib/paid-radio";
import { batchEvidence, type BatchSnapshot } from "../lib/cashout-batch-evidence";
import { MONEY_SCALE, type CompanyPaymentPolicy } from "../lib/company-policy-model";
import {
  POLICY_SCOPE, COMPANY_BENEFICIARIES, appendFinanceAudit, companyBalances,
  openFinance, sealFinance, publicCompanySettlement, type FinanceTx,
} from "../lib/company-policy-service";
import { companyTransferBatchScope, isCompanyTransferBatch } from "../lib/company-settlement-scope";

const router = Router();
const path = "/qtone/admin/company-finance/settlements";
router.use(path, (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Use the administrator transfer review screen." }); return; }
  next();
});
async function readEvidence(row: typeof batches.$inferSelect) {
  if (!isCompanyTransferBatch(row) || !row.providerReference) return;
  const snapshot = openFinance<BatchSnapshot>(row.snapshotCipher);
  snapshot.debitReference = row.providerReference;
  for (const credit of snapshot.credits) credit.reference = row.evidence[credit.requestId]?.reference;
  const endpoints = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "");
  const referenceUrl = (reference: string) => {
    const url = endpoints.transactionStatus(reference); url.pathname = url.pathname.replace(/\/status$/, ""); return url;
  };
  const bodies = await Promise.all([beSoftRequest(endpoints.transactionStatus(row.providerReference), "GET"), beSoftRequest(referenceUrl(row.providerReference), "GET")]);
  const children = await Promise.allSettled(snapshot.credits.filter(credit => credit.reference && row.evidence[credit.requestId]?.state !== "paid")
    .map(credit => beSoftRequest(referenceUrl(credit.reference!), "GET")));
  children.forEach(result => { if (result.status === "fulfilled") bodies.push(result.value); });
  await reconcile(row.id, bodies);
}
async function reconcile(id: string, responses: unknown[]) {
  await db.transaction(async tx => {
    const [row] = await tx.select().from(batches).where(and(eq(batches.id, id), companyTransferBatchScope)).for("update");
    if (!row || ["paid", "failed"].includes(row.status)) return;
    const snapshot = openFinance<BatchSnapshot>(row.snapshotCipher);
    snapshot.debitReference = row.providerReference;
    for (const credit of snapshot.credits) credit.reference = row.evidence[credit.requestId]?.reference;
    const result = batchEvidence(snapshot, responses), evidence = { ...row.evidence };
    for (const credit of result.credits) {
      if (evidence[credit.requestId]?.state === "paid") continue;
      evidence[credit.requestId] = {
        state: !result.hasFee && result.debit.state === "paid" && credit.state === "paid" && credit.reference
          ? "paid" : credit.state === "failed" ? "review" : "pending",
        reference: credit.reference ?? evidence[credit.requestId]?.reference ?? null,
      };
    }
    const anyPaid = Object.values(evidence).some(credit => credit.state === "paid");
    const safeFailure = result.debit.state === "failed" && !anyPaid && !result.credits.some(credit => credit.state === "paid");
    const allPaid = snapshot.credits.length > 0 && snapshot.credits.every(credit => evidence[credit.requestId]?.state === "paid");
    const status = result.hasFee ? "review" : allPaid ? "paid" : safeFailure ? "failed"
      : result.debit.state === "paid" && !Object.values(evidence).some(credit => credit.state === "review") ? "processing"
      : result.debit.state === "pending" && !anyPaid ? "awaiting_debit" : "review";
    await tx.update(batches).set({
      status, evidence, failureCode: status === "review" ? "individual_credit_or_fee_review_required" : null, updatedAt: new Date(),
    }).where(eq(batches.id, id));
    if (status !== row.status || JSON.stringify(row.evidence) !== JSON.stringify(evidence)) {
      await appendFinanceAudit(tx, {
        actorId: "system:besoft-reconciliation", action: "company_transfer_evidence_updated", ip: "provider-status",
        details: { settlementId: id, before: { status: row.status, evidence: row.evidence }, after: { status, evidence } },
      });
    }
  });
}
router.post(path, requireQtoneAdmin, async (req, res) => {
  const parsed = StartQtoneCompanySettlementBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Review the amounts and funding number." }); return; }
  const body = parsed.data, actorId = (await getQtoneUserId(req))!;
  const [existing] = await db.select().from(batches).where(eq(batches.idempotencyKey, body.idempotencyKey));
  if (existing) {
    if (existing.approvedBy !== actorId || existing.payerLast4 !== body.confirmPayerLast4 ||
      COMPANY_BENEFICIARIES.some(name => existing.amounts[name] !== body.amounts[name])) {
      res.status(409).json({ error: "This approval key belongs to another reviewed transfer." }); return;
    }
    res.json(publicCompanySettlement(existing)); return;
  }
  const connection = await getBeSoftConnection();
  if (connection.status !== "connected" || !["mtn_momo_collection", "mtn_momo_disbursement"].every(code =>
    connection.methods.some(method => method.country === "RW" && method.currency === "RWF" && method.code === code))) {
    res.status(409).json({ error: "BeSoft must advertise the Rwanda debit and credit methods before a transfer can start." }); return;
  }
  const id = randomUUID(), ip = req.ip ?? "unknown";
  let row: typeof batches.$inferSelect;
  try {
    row = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('company-transfer-reservations'))`);
      const [saved] = await tx.select().from(settings).where(eq(settings.id, POLICY_SCOPE)).for("share");
      if (!saved?.active) throw new Error("Approve the payment policy by email code first.");
      const policy = openFinance<CompanyPaymentPolicy>(saved.configCipher);
      if (policy.companyFundingMethod !== "payer_funded") throw new Error("Merchant-balance withdrawals are not documented. Approve phone-funded routing before using this action.");
      const payer = policy.accounts.siga;
      if (payer.slice(-4) !== body.confirmPayerLast4) throw new Error("The funding number does not match your last-four confirmation.");
      const balances = await companyBalances(tx), total = COMPANY_BENEFICIARIES.reduce((sum, name) => sum + body.amounts[name], 0);
      if (!Number.isSafeInteger(total) || total < 1 || total > 2_000_000_000) throw new Error("Choose a total between 1 and 2,000,000,000 RWF.");
      const credits: BatchSnapshot["credits"] = [];
      for (const name of COMPANY_BENEFICIARIES) {
        const amount = body.amounts[name];
        if (BigInt(amount) * MONEY_SCALE > balances.available[name]) throw new Error(`The ${name} amount exceeds its unreserved entitlement.`);
        if (amount > 0) credits.push({ requestId: name, amountMinor: amount, payee: policy.accounts[name], key: `company-${id}-${name}` });
      }
      if (![payer, ...credits.map(credit => credit.payee)].every(phone => /^2507[89]\d{7}$/.test(phone))) {
        throw new Error("The advertised MTN Rwanda routes require supported MTN funding and receiving numbers.");
      }
      const snapshot: BatchSnapshot = { payer, debitKey: `company-${id}-debit`, total, credits };
      const [created] = await tx.insert(batches).values({
        id, idempotencyKey: body.idempotencyKey, policyVersion: saved.version, approvedBy: actorId,
        amount: total, amounts: body.amounts, payerLast4: payer.slice(-4), snapshotCipher: sealFinance(snapshot), status: "starting",
      }).returning();
      await appendFinanceAudit(tx, { actorId, ip, action: "company_transfer_approved", details: { id, total, amounts: body.amounts, payerLast4: payer.slice(-4), policyVersion: saved.version } });
      return created;
    });
  } catch (error) {
    // No provider submission has occurred. A concurrent idempotent claim may have won.
    const [saved] = await db.select().from(batches).where(eq(batches.idempotencyKey, body.idempotencyKey));
    if (saved && saved.approvedBy === actorId && saved.payerLast4 === body.confirmPayerLast4 &&
        COMPANY_BENEFICIARIES.every(name => saved.amounts[name] === body.amounts[name])) { res.json(publicCompanySettlement(saved)); return; }
    const message = error instanceof Error && !("code" in error) ? error.message : "This transfer could not be reserved. Refresh and review its status.";
    res.status(409).json({ error: message }); return;
  }
  const snapshot = openFinance<BatchSnapshot>(row.snapshotCipher);
  try {
    const response = await beSoftRequest(resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "").debitCredit, "POST", {
      idempotency_key: `company-${id}`,
      debit: { amount: snapshot.total, currency: "RWF", payment_method: "mtn_momo_collection", payer_identifier: snapshot.payer, description: `Approved company settlement ${id}`, idempotency_key: snapshot.debitKey },
      credits: snapshot.credits.map(credit => ({
        amount: credit.amountMinor, currency: "RWF", payment_method: "mtn_momo_disbursement", payee_identifier: credit.payee,
        description: `${credit.requestId} company entitlement ${id}`, idempotency_key: credit.key,
      })),
    });
    const data = response && typeof response === "object" && "data" in response ? response.data as { debit?: { id?: unknown } } | null : null;
    const reference = typeof data?.debit?.id === "string" ? data.debit.id : findTransactionId(response);
    await db.update(batches).set({
      providerReference: reference, status: reference ? "awaiting_debit" : "review",
      failureCode: reference ? null : "provider_reference_missing", updatedAt: new Date(),
    }).where(eq(batches.id, id));
    if (reference) await reconcile(id, [response]);
  } catch {
    await db.update(batches).set({ status: "review", failureCode: "provider_outcome_unknown", updatedAt: new Date() }).where(eq(batches.id, id));
  }
  const [saved] = await db.select().from(batches).where(eq(batches.id, id));
  res.json(publicCompanySettlement(saved));
});
router.post(`${path}/:settlementId/refresh`, requireQtoneAdmin, async (req, res) => {
  const params = RefreshQtoneCompanySettlementParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid transfer reference." }); return; }
  const row = await findCompanyTransfer(params.data.settlementId);
  if (!row) { res.status(404).json({ error: "Transfer not found." }); return; }
  if (!row.providerReference) { res.status(409).json({ error: "Provider reconciliation is required. Do not submit a replacement debit." }); return; }
  if (!["paid", "failed"].includes(row.status)) await readEvidence(row);
  const [saved] = await db.select().from(batches).where(eq(batches.id, row.id));
  res.json(publicCompanySettlement(saved));
});
export async function findCompanyTransfer(id: string, reader: typeof db | FinanceTx = db) {
  const [row] = await reader.select().from(batches).where(and(eq(batches.id, id), companyTransferBatchScope));
  return row;
}
export async function pendingCompanyTransfers(reader: typeof db | FinanceTx = db) {
  return reader.select().from(batches).where(and(
    companyTransferBatchScope,
    inArray(batches.status, ["starting", "awaiting_debit", "processing", "review"]), isNotNull(batches.providerReference),
  )).orderBy(asc(batches.updatedAt)).limit(5);
}
export async function reconcileCompanyTransfers() {
  const rows = await pendingCompanyTransfers();
  for (const row of rows) await readEvidence(row).catch(() => undefined);
}
export default router;
