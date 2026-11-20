import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, monetixMonthlyStatementsTable, monetixMonthlyPaymentsTable, monetixOtherIncomeTable,
  monetixCardPassesTable, monetixMobilePassesTable, qtoneAdminAuditTable } from "@workspace/db";
import { ApproveMonetixMonthlyRevenueBody, RecordMonetixMonthlyPaymentBody, RecordMonetixOtherIncomeBody,
  GetMonetixMonthlyRevenueQueryParams, GetMonetixMonthlyRevenueResponse } from "@workspace/api-zod";
import { requireAdmin } from "../middlewares/requireAdmin";
import { getQtoneCreatorForUser, getQtoneUserId, isQtoneSameOriginRequest, requireQtoneAuth } from "../lib/qtone-auth";
import { monthlyRevenueReport } from "../lib/monetix-monthly-revenue";
import { monthlyWindow } from "../lib/monetix-monthly-policy";
import { monetixCreatorReport } from "../lib/monetix-creator-report";

const router: IRouter = Router();
router.use("/monetix/admin/monthly-revenue", requireAdmin);
router.use("/monetix/admin/monthly-revenue", (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET" && !isQtoneSameOriginRequest(req)) { res.status(403).json({ error: "Open this action from Monetix Admin." }); return; }
  next();
});
const failure = (error: unknown) => error instanceof Error && error.message.startsWith("Review:")
  ? error.message.slice(7).trim() : "The statement could not be updated. Reload it before trying again.";

router.get("/monetix/admin/monthly-revenue", async (req, res): Promise<void> => {
  const input = GetMonetixMonthlyRevenueQueryParams.safeParse(req.query);
  if (!input.success) { res.status(400).json({ error: "Choose a valid month." }); return; }
  res.json(GetMonetixMonthlyRevenueResponse.parse(await monthlyRevenueReport(input.data.month)));
});
router.post("/monetix/admin/monthly-revenue/approve", async (req, res): Promise<void> => {
  const input = ApproveMonetixMonthlyRevenueBody.safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: "Reload the monthly statement." }); return; }
  const actor = (await getQtoneUserId(req))!;
  try {
    await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('monetix-monthly-revenue'))`);
      const report = await monthlyRevenueReport(input.data.month, tx);
      if (!report.canApprove || report.statementHash !== input.data.statementHash)
        throw new Error("Review: This statement changed, is still within its 30-day hold, or needs reconciliation.");
      await tx.insert(monetixMonthlyStatementsTable).values({
        month: report.month, statementHash: report.statementHash, snapshot: { groups: report.groups, transactions: report.transactions },
        approvedBy: actor,
      });
      await tx.insert(qtoneAdminAuditTable).values({ actorId: actor, action: "monetix_month_approved", entityType: "monthly_statement",
        entityId: report.month, beforeState: null, afterState: { hash: report.statementHash, ip: req.ip },
        note: "50% Creator Fund / 25% BESOFT / 25% DM. Manual distribution only; no funds transferred by approval." });
    });
    res.json(GetMonetixMonthlyRevenueResponse.parse(await monthlyRevenueReport(input.data.month)));
  } catch (error) { req.log.warn({ err: error }, "Monetix monthly approval rejected"); res.status(409).json({ error: failure(error) }); }
});
router.post("/monetix/admin/monthly-revenue/payments", async (req, res): Promise<void> => {
  const input = RecordMonetixMonthlyPaymentBody.safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: "Enter the recipient, exact paid amount, transaction reference and transfer evidence." }); return; }
  const data = input.data, actor = (await getQtoneUserId(req))!;
  if (!data.reference.trim() || data.evidenceNote.trim().length < 10 || !Number.isSafeInteger(data.amountMinor)) {
    res.status(400).json({ error: "A valid paid amount and transfer evidence are required." }); return;
  }
  try {
    await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('monetix-monthly-revenue'))`);
      const report = await monthlyRevenueReport(data.month, tx);
      if (report.status !== "approved" || report.reconciliationRequired || new Date() < new Date(report.eligibleAt))
        throw new Error("Review: Approve a mature, reconciled statement first.");
      const recipient = report.groups.flatMap(g => g.recipients).find(r => r.key === data.recipientKey);
      if (!recipient || recipient.role === "unallocated" || data.amountMinor > recipient.outstandingMinor)
        throw new Error("Review: The paid amount exceeds this recipient's outstanding balance.");
      const [payment] = await tx.insert(monetixMonthlyPaymentsTable).values({ ...data,
        reference: data.reference.trim(), evidenceNote: data.evidenceNote.trim(), recordedBy: actor }).returning();
      await tx.insert(qtoneAdminAuditTable).values({ actorId: actor, action: "monetix_manual_transfer_recorded",
        entityType: "monthly_payment", entityId: payment.id, beforeState: null, afterState: { ...payment, ip: req.ip },
        note: "Administrator attests an actual completed external transfer. Not an API-generated transfer." });
    });
    res.json(GetMonetixMonthlyRevenueResponse.parse(await monthlyRevenueReport(data.month)));
  } catch (error) { req.log.warn({ err: error }, "Monetix manual transfer rejected"); res.status(409).json({ error: failure(error) }); }
});
router.post("/monetix/admin/monthly-revenue/income", async (req, res): Promise<void> => {
  const input = RecordMonetixOtherIncomeBody.safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: "Enter the actual received income and its statement evidence." }); return; }
  const data = input.data, actor = (await getQtoneUserId(req))!, at = new Date(data.receivedAt);
  const month = at.toISOString().slice(0,7);
  if (at > new Date() || !Number.isSafeInteger(data.amountMinor) || data.evidenceNote.trim().length < 10) {
    res.status(400).json({ error: "Income must already be received, with a safe amount and evidence." }); return;
  }
  try {
    monthlyWindow(month);
    await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('monetix-monthly-revenue'))`);
      const [approved] = await tx.select().from(monetixMonthlyStatementsTable).where(eq(monetixMonthlyStatementsTable.month, month));
      if (approved) throw new Error("Review: This month is already approved; corrections require reconciliation, not a second allocation.");
      const [card] = await tx.select({ id: monetixCardPassesTable.id }).from(monetixCardPassesTable)
        .where(sql`${monetixCardPassesTable.checkoutSessionId} = ${data.reference} OR ${monetixCardPassesTable.paymentIntentId} = ${data.reference}`).limit(1);
      const [mobile] = await tx.select({ id: monetixMobilePassesTable.id }).from(monetixMobilePassesTable)
        .where(eq(monetixMobilePassesTable.providerTransactionId, data.reference)).limit(1);
      if (card || mobile) throw new Error("Review: This collection is already included automatically.");
      const [income] = await tx.insert(monetixOtherIncomeTable).values({ ...data, receivedAt: at,
        reference: data.reference.trim(), evidenceNote: data.evidenceNote.trim(), recordedBy: actor }).returning();
      await tx.insert(qtoneAdminAuditTable).values({ actorId: actor, action: "monetix_other_income_recorded",
        entityType: "monthly_income", entityId: income.id, beforeState: null, afterState: { ...income, ip: req.ip },
        note: "Statement-backed received income. Not simulated views or a newly initiated collection." });
    });
    res.json(GetMonetixMonthlyRevenueResponse.parse(await monthlyRevenueReport(month)));
  } catch (error) { res.status(409).json({ error: failure(error) }); }
});
router.get("/monetix/creator/monthly-revenue", requireQtoneAuth, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const input = GetMonetixMonthlyRevenueQueryParams.safeParse(req.query);
  if (!input.success) { res.status(400).json({ error: "Choose a valid month." }); return; }
  const creator = await getQtoneCreatorForUser((await getQtoneUserId(req))!);
  if (!creator || creator.countryCode === "RW") { res.status(403).json({ error: "Open your Monetix creator account." }); return; }
  const report = await monthlyRevenueReport(input.data.month);
  res.json(GetMonetixMonthlyRevenueResponse.parse(monetixCreatorReport(report, creator.id)));
});
export default router;
