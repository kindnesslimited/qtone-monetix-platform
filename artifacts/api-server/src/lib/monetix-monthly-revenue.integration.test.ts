import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, pool, monetixCardPassesTable, monetixMonthlyStatementsTable, monetixMonthlyPaymentsTable,
  monetixOtherIncomeTable, qtoneCreatorsTable, qtoneUsersTable, qtoneViewEventsTable } from "@workspace/db";
import { monthlyRevenueReport } from "./monetix-monthly-revenue";

test("monthly ledger conserves shares, holds, freezes, records partial payments and detects changed receipts", async () => {
  const rollback = new Error("test rollback — no records persist");
  let checked = false;
  try {
    await db.transaction(async tx => {
      const uid = `monthly-test-${randomUUID()}`;
      const month = "2001-01";
      const at = new Date("2001-01-20T12:00:00Z");
      await tx.insert(qtoneUsersTable).values({ clerkUserId: uid, countryCode: "KE" });
      const [creator] = await tx.insert(qtoneCreatorsTable).values({ userId: `${uid}-creator`,
        handle: uid, displayName: "Monthly test creator", countryCode: "TZ", primaryCategory: "music", status: "active" }).returning();
      await tx.insert(qtoneViewEventsTable).values({ viewId: randomUUID(), targetType: "creator",
        targetId: creator.id, creatorId: creator.id, viewerUserId: uid, rewardQualified: true, createdAt: at });
      const [pass] = await tx.insert(monetixCardPassesTable).values({ userId: uid, countryCode: "KE",
        currency: "eur", amountMinor: 20000, status: "paid", paidAt: at, checkoutSessionId: `test-${randomUUID()}` }).returning();
      await tx.insert(monetixCardPassesTable).values({ userId: uid, countryCode: "RW",
        currency: "eur", amountMinor: 10000, status: "pending", createdAt: at });
      await tx.insert(monetixOtherIncomeTable).values({ countryCode: "KE", currency: "EUR", category: "video",
        paymentMethod: "bank", amountMinor: 4000, reference: randomUUID(), evidenceNote: "Rollback-only unit test evidence",
        receivedAt: at, recordedBy: uid });
      const report = await monthlyRevenueReport(month,tx);
      const group = report.groups.find(g => g.countryCode === "KE" && g.currency === "EUR")!;
      assert.ok(group);
      assert.equal(group.totalMinor,24000);
      assert.equal(group.creatorFundMinor,12000);
      assert.equal(group.besoftMinor,6000);
      assert.equal(group.dmMinor,6000);
      assert.equal(group.videoMinor,4000);
      const recipient = group.recipients.find(r => r.key.endsWith(creator.id))!;
      assert.equal(recipient.amountMinor,12000,"cross-country paid visits count across Monetix");
      assert.ok(report.transactions.some(r=>r.status==="pending"));
      assert.ok(!report.groups.some(g=>g.countryCode==="RW"),"pending receipt cannot fund shares");
      assert.ok(report.canApprove);
      await tx.insert(monetixMonthlyStatementsTable).values({ month, statementHash: report.statementHash,
        snapshot: { groups: report.groups, transactions: report.transactions }, approvedBy: uid });
      await tx.insert(monetixMonthlyPaymentsTable).values({ month, recipientKey: recipient.key,
        amountMinor: 1000, reference: randomUUID(), evidenceNote: "Rollback-only transfer record", recordedBy: uid });
      const frozen = await monthlyRevenueReport(month,tx);
      assert.equal(frozen.status,"approved");
      assert.equal(frozen.reconciliationRequired,false);
      const saved = frozen.groups.flatMap(g=>g.recipients).find(r=>r.key===recipient.key)!;
      assert.equal(saved.paidMinor,1000);
      assert.equal(saved.outstandingMinor,11000);
      const { eq } = await import("drizzle-orm");
      await tx.update(monetixCardPassesTable).set({ status:"refunded" }).where(eq(monetixCardPassesTable.id,pass.id));
      const refunded = await monthlyRevenueReport(month,tx);
      assert.equal(refunded.reconciliationRequired,true,"refund after approval blocks additional settlement");
      assert.equal(refunded.groups.find(g=>g.countryCode==="KE")!.totalMinor,24000,"approved snapshot is not rewritten");
      checked = true;
      throw rollback;
    });
  } catch (error) { if (error !== rollback) throw error; }
  assert.ok(checked);
});
test.after(async () => { await pool.end(); });
