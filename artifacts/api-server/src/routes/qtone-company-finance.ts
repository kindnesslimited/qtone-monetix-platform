import { randomInt, randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { Router, type ErrorRequestHandler } from "express";
import {
  ProposeQtoneCompanyPaymentPolicyBody, ConfirmQtoneCompanyPaymentPolicyBody,
  RecordQtoneCompanySupplierCostBody,
} from "@workspace/api-zod";
import {
  db, companyPaymentSettingsTable as settings, companyPaymentProposalsTable as proposals,
  companyFinanceOutboxTable as outbox, companyUtilityLedgerTable as ledger,
} from "@workspace/db";
import { getQtoneUserId, getVerifiedQtoneEmail, isQtoneSameOriginRequest, requireQtoneAdmin } from "../lib/qtone-auth";
import { sendQtoneAdminAnnouncement } from "../lib/email-notifications";
import { companyAmounts, defaultCompanyPolicy, validateCompanyPolicy, type CompanyPaymentPolicy } from "../lib/company-policy-model";
import { policyApprovalDecision } from "../lib/company-policy-security";
import {
  POLICY_SCOPE, appendFinanceAudit, companyFinanceReport, companyPolicyView, drainFinanceNotifications,
  financeHash, openFinance, sealFinance, FinanceAuditSetupError,
} from "../lib/company-policy-service";

const router = Router();
router.use(["/qtone/admin/payment-policy", "/qtone/admin/company-finance"], (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!["GET", "HEAD"].includes(req.method) && !isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open the administrator financial settings screen first." }); return;
  }
  next();
});
router.get("/qtone/admin/payment-policy", requireQtoneAdmin, async (_req, res) => {
  res.json(await companyPolicyView());
});
router.get("/qtone/admin/company-finance", requireQtoneAdmin, async (_req, res) => {
  res.json(await companyFinanceReport());
});
router.post("/qtone/admin/payment-policy/proposals", requireQtoneAdmin, async (req, res) => {
  const body = ProposeQtoneCompanyPaymentPolicyBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Check all payment-setting values." }); return; }
  try { validateCompanyPolicy(body.data); } catch (error) {
    res.status(400).json({ error: (error as Error).message }); return;
  }
  const actorId = (await getQtoneUserId(req))!, email = await getVerifiedQtoneEmail(actorId);
  if (!email) { res.status(403).json({ error: "A registered, verified administrator email is required." }); return; }
  const id = randomUUID(), code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const expiresAt = new Date(Date.now() + 10 * 60_000), ip = req.ip ?? "unknown";
  const result = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`company-otp:${actorId}`}))`);
    const recent = await tx.select().from(proposals).where(and(eq(proposals.actorId, actorId), gte(proposals.createdAt, new Date(Date.now() - 3_600_000)))).orderBy(desc(proposals.createdAt));
    if (recent.length >= 5 || (recent[0] && Date.now() - recent[0].createdAt.getTime() < 60_000)) return false;
    const [current] = await tx.select().from(settings).where(eq(settings.id, POLICY_SCOPE));
    const baseVersion = current?.version ?? 0;
    await tx.update(proposals).set({ status: "superseded" }).where(and(eq(proposals.actorId, actorId), inArray(proposals.status, ["pending", "sending"])));
    await tx.insert(proposals).values({
      id, scope: POLICY_SCOPE, actorId, emailHash: financeHash(email), baseVersion,
      configCipher: sealFinance(body.data), codeHash: financeHash(`${id}:${actorId}:${baseVersion}:${code}`),
      status: "sending", expiresAt, ip,
    });
    await appendFinanceAudit(tx, { actorId, action: "payment_settings_otp_requested", ip, details: { proposalId: id, baseVersion } });
    return true;
  });
  if (!result) { res.status(429).json({ error: "Wait one minute between codes. At most five requests are allowed per hour." }); return; }
  try {
    await sendQtoneAdminAnnouncement(email, "Approve payment-setting changes", [
      `Your one-time approval code is ${code}. It expires in 10 minutes.`,
      "This code approves only the settings you just submitted. It cannot approve different changes or initiate a payment.",
      `Proposal: ${id}. Do not share this code.`,
    ].join("\n"), "qtone");
    const [sent] = await db.update(proposals).set({ status: "pending" }).where(and(eq(proposals.id, id), eq(proposals.status, "sending"))).returning({ id: proposals.id });
    if (!sent) { res.status(409).json({ error: "A newer approval request superseded this code. Use only your latest request." }); return; }
    const [local, domain] = email.split("@");
    res.json({ proposalId: id, expiresAt: expiresAt.toISOString(), maskedEmail: `${local.slice(0, 2)}***@${domain}` });
  } catch {
    await db.update(proposals).set({ status: "email_failed" }).where(eq(proposals.id, id));
    res.status(503).json({ error: "The approval email could not be sent. No payment setting changed." });
  }
});
router.post("/qtone/admin/payment-policy/confirm", requireQtoneAdmin, async (req, res) => {
  const body = ConfirmQtoneCompanyPaymentPolicyBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Enter the six-digit approval code." }); return; }
  const actorId = (await getQtoneUserId(req))!, email = await getVerifiedQtoneEmail(actorId), ip = req.ip ?? "unknown";
  if (!email) { res.status(403).json({ error: "A verified administrator email is required." }); return; }
  const outcome = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${POLICY_SCOPE}))`);
    const [proposal] = await tx.select().from(proposals).where(and(eq(proposals.id, body.data.proposalId), eq(proposals.actorId, actorId))).for("update");
    if (!proposal) return { status: 400, error: "This code is unavailable or already used. Request a new code." };
    const [current] = await tx.select().from(settings).where(eq(settings.id, POLICY_SCOPE)).for("update");
    const decision = policyApprovalDecision({
      status: proposal.status, actorId: proposal.actorId, requestActorId: actorId,
      attempts: proposal.attempts, expiresAt: proposal.expiresAt, now: new Date(),
      emailHash: proposal.emailHash, registeredEmailHash: financeHash(email),
      expectedCodeHash: proposal.codeHash, suppliedCodeHash: financeHash(`${proposal.id}:${actorId}:${proposal.baseVersion}:${body.data.code}`),
      baseVersion: proposal.baseVersion, currentVersion: current?.version ?? 0,
    });
    if (decision === "unavailable") return { status: 400, error: "This code is unavailable or already used. Request a new code." };
    if (decision === "expired") {
      await tx.update(proposals).set({ status: "expired" }).where(eq(proposals.id, proposal.id));
      return { status: 400, error: "This approval has expired. Request a new code." };
    }
    if (decision === "wrong_code") {
      await tx.update(proposals).set({ attempts: proposal.attempts + 1, status: proposal.attempts >= 4 ? "locked" : "pending" }).where(eq(proposals.id, proposal.id));
      await appendFinanceAudit(tx, { actorId, ip, action: "payment_settings_otp_rejected", details: { proposalId: proposal.id, attempts: proposal.attempts + 1 } });
      return { status: 400, error: "Incorrect code. Five failed attempts lock this approval." };
    }
    if (decision === "stale") {
      await tx.update(proposals).set({ status: "stale" }).where(eq(proposals.id, proposal.id));
      return { status: 409, error: "Another administrator changed these settings. Review the latest values and request a fresh code." };
    }
    const before = current ? openFinance<CompanyPaymentPolicy>(current.configCipher) : defaultCompanyPolicy();
    const after = openFinance<CompanyPaymentPolicy>(proposal.configCipher);
    validateCompanyPolicy(after);
    const version = proposal.baseVersion + 1, approvedAt = new Date();
    await tx.insert(settings).values({
      id: POLICY_SCOPE, version, active: true, configCipher: proposal.configCipher, approvedBy: actorId, approvedAt,
    }).onConflictDoUpdate({ target: settings.id, set: { version, active: true, configCipher: proposal.configCipher, approvedBy: actorId, approvedAt } });
    await tx.update(proposals).set({ status: "approved", attempts: proposal.attempts + 1 }).where(eq(proposals.id, proposal.id));
    const changed = Object.keys(after).filter(key => JSON.stringify(before[key as keyof CompanyPaymentPolicy]) !== JSON.stringify(after[key as keyof CompanyPaymentPolicy]));
    await appendFinanceAudit(tx, { actorId, ip, action: "payment_settings_approved", details: {
      proposalId: proposal.id, version,
      before: { active: current?.active ?? false, version: current?.version ?? 0, config: before },
      after: { active: true, version, config: after }, changed,
    } });
    await tx.insert(outbox).values({ messageCipher: sealFinance({
      recipient: email, subject: `Payment settings updated — version ${version}`,
      body: `Your approved payment settings are active.\nChanged sections: ${changed.join(", ") || "Initial policy activation"}.\nVersion: ${version}\nTime: ${approvedAt.toISOString()}\nAdministrator: ${actorId}\nIP: ${ip}\nReview the immutable financial audit for previous and new values.`,
    }) });
    return { status: 200 };
  });
  if (outcome.status !== 200) { res.status(outcome.status).json({ error: outcome.error }); return; }
  // The durable outbox retains failed notifications for later delivery.
  await drainFinanceNotifications().catch(() => undefined);
  res.json(await companyPolicyView());
});
router.post("/qtone/admin/company-finance/supplier-cost", requireQtoneAdmin, async (req, res) => {
  const body = RecordQtoneCompanySupplierCostBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Enter an order, its actual supplier cost and a statement reference." }); return; }
  const actorId = (await getQtoneUserId(req))!, ip = req.ip ?? "unknown";
  const result = await db.transaction(async tx => {
    const [row] = await tx.select().from(ledger).where(eq(ledger.orderId, body.data.orderId)).for("update");
    if (!row || row.status !== "awaiting_supplier_cost" || row.category !== "other") return false;
    if (body.data.supplierCost > row.serviceAmount) return false;
    const snapshot = openFinance<{ config: CompanyPaymentPolicy }>(row.policyCipher);
    const amounts = companyAmounts(snapshot.config, "other", row.serviceAmount, body.data.supplierCost);
    await tx.update(ledger).set({ amounts: amounts!, status: "allocated", supplierCost: body.data.supplierCost, costReference: body.data.reference }).where(eq(ledger.orderId, row.orderId));
    await appendFinanceAudit(tx, { actorId, ip, action: "supplier_cost_confirmed", details: { orderId: row.orderId, before: null, after: { cost: body.data.supplierCost, reference: body.data.reference }, evidenceType: "administrator_statement_confirmation" } });
    return true;
  });
  if (!result) { res.status(409).json({ error: "This order is not awaiting supplier-cost confirmation." }); return; }
  res.json(await companyFinanceReport());
});
const financeErrorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (error instanceof FinanceAuditSetupError) {
    res.status(503).json({ error: error.message, code: "FINANCE_AUDIT_SETUP_REQUIRED" });
    return;
  }
  if (req.path.startsWith("/qtone/admin/payment-policy") || req.path.startsWith("/qtone/admin/company-finance")) {
    req.log.error({ err: error }, "Financial administration request failed");
    res.status(500).json({ error: "Financial settings could not be processed. No unverified change was activated. Refresh the page and try again." });
    return;
  }
  next(error);
};
router.use(financeErrorHandler);
export default router;
