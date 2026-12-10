import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, companySettlementsTable as settlements, companyUtilityLedgerTable as ledger,
  qtoneUtilityOrdersTable as orders } from "@workspace/db";
import { GetQtoneCompanyFinanceReportResponse } from "@workspace/api-zod";
import { companyBalances, companyFinanceReport, recordRraUtilitySettlement, sealFinance,
  type FinanceTx, type RraOrderSnapshot } from "./company-policy-service";
import { defaultCompanyPolicy, MONEY_SCALE } from "./company-policy-model";
import { defaultRraPolicy, rraChargeQuote, rraSettlementIdempotencyKey } from "./rra-policy-model";
import { encryptUtilityData } from "./qtone-utility-crypto";
import { findCompanyTransfer, pendingCompanyTransfers } from "../routes/qtone-company-settlements";

async function rraOrder(tx: FinanceTx, market: "qtone" | "monetix") {
  const id = randomUUID();
  const policy = defaultRraPolicy({ main: "250780000001", besoft: "250780000002", admin: "250780000003" });
  const amounts = rraChargeQuote(policy, 1001)!;
  const snapshot: RraOrderSnapshot = { market, category: "rra", config: defaultCompanyPolicy(),
    policyVersion: 0, rra: { policy, amounts } };
  const [row] = await tx.insert(orders).values({
    id, market, verticalId: "tax", receiptTokenHash: `synthetic-isolation:${id}`,
    serviceName: "Synthetic RRA", providerName: "Synthetic", productId: "synthetic", productName: "Synthetic RRA",
    deliveryMethodId: "print", pricingType: "flexible", minAmount: 1, maxAmount: 100000,
    serviceAccountCipher: encryptUtilityData("synthetic-only"), maskedServiceAccount: "****0001",
    efasheTransactionId: `synthetic-${id}`, quoteExpiresAt: new Date(Date.now() + 60000),
    amount: 1001, customerChargeAmount: 1301, collectedAmount: 1301,
    collectionProvider: "playpawa", providerPaymentTransactionId: `synthetic-${id}`,
    status: "delivered", paymentStatus: "succeeded", collectionConfirmed: true,
    paymentStartedAt: new Date(), paymentConfirmedAt: new Date(), companyPolicyCipher: sealFinance(snapshot),
  }).returning();
  return row;
}
const provenCredits = () => ["cashback", "besoft", "admin", "main"].map(beneficiary => ({
  beneficiary, state: "succeeded", reference: `synthetic-${beneficiary}`,
  mobileMoneyTransactionId: `synthetic-network-${beneficiary}`, confirmedAt: "2026-11-27T10:00:00.000Z",
}));

test("RRA records cannot reserve QTONE company funds, break report contracts or fill the company polling batch", async () => {
  const rollback = new Error("rollback synthetic finance isolation");
  await assert.rejects(db.transaction(async tx => {
    const before = await companyBalances(tx);
    const ordinaryId = randomUUID(), orderId = randomUUID(), amount = { siga: 100, besoft: 100, main: 100, creator: 100 };
    const ordinaryCipher = sealFinance({ payer: "250780000001", total: 400, debitKey: `synthetic-${ordinaryId}`,
      credits: Object.keys(amount).map(requestId => ({
        requestId, amountMinor: 100, payee: "250780000002", key: `synthetic-${ordinaryId}-${requestId}`,
      })) });
    await tx.insert(ledger).values({
      orderId, policyVersion: 0, category: "electricity", serviceAmount: 4000, collectedAmount: 4000,
      amounts: Object.fromEntries(Object.keys(amount).map(key => [key, (1000n * MONEY_SCALE).toString()])),
      status: "allocated", collectionReference: `synthetic-${ordinaryId}`, deliveryReference: `synthetic-${ordinaryId}`,
      policyCipher: sealFinance({ config: defaultCompanyPolicy(), category: "electricity", policyVersion: 0 }),
    });
    await tx.insert(settlements).values({
      id: ordinaryId,
      // The caller's key must not be able to disguise a real company reservation.
      idempotencyKey: `monetix-rra-synthetic-${ordinaryId}`, approvedBy: "synthetic-authorised-admin",
      amount: 400, amounts: amount, payerLast4: "0001", policyVersion: 0, snapshotCipher: ordinaryCipher,
      providerReference: `synthetic-${ordinaryId}`, status: "processing", updatedAt: new Date("1901-01-01Z"),
    });
    const baseline = await companyFinanceReport(tx);
    const expected = await companyBalances(tx);
    for (const name of Object.keys(amount)) assert.equal(expected.available[name], before.available[name] + 900n * MONEY_SCALE);
    const rraIds: string[] = [];
    // More than five older RRA rows must not starve the ordinary five-row batch.
    for (const market of ["monetix", "qtone"] as const) {
      for (let index = 0; index < 3; index++) {
        const order = await rraOrder(tx, market);
        await recordRraUtilitySettlement(tx, order, index === 0 ? provenCredits() : []);
        const key = rraSettlementIdempotencyKey(market, order.id);
        const [settlement] = await tx.update(settlements).set({ updatedAt: new Date("1900-01-01Z") })
          .where(eq(settlements.idempotencyKey, key)).returning();
        rraIds.push(settlement.id);
        assert.equal(await findCompanyTransfer(settlement.id, tx), undefined, "Manual company refresh must not accept an RRA record");
      }
    }
    assert.deepEqual(await companyBalances(tx), expected);
    const report = await companyFinanceReport(tx);
    assert.deepEqual(report.availableRwf, baseline.availableRwf);
    assert.deepEqual(report.totalsRwf, baseline.totalsRwf);
    assert.equal(report.policyCoveredCollectionsRwf, baseline.policyCoveredCollectionsRwf);
    assert.equal(report.totalCollectionsRwf, baseline.totalCollectionsRwf);
    assert.ok(report.settlements.every(row => !rraIds.includes(row.id)));
    GetQtoneCompanyFinanceReportResponse.parse(report);
    assert.ok(await findCompanyTransfer(ordinaryId, tx));
    const candidates = await pendingCompanyTransfers(tx);
    assert.ok(candidates.some(row => row.id === ordinaryId));
    assert.ok(candidates.every(row => !rraIds.includes(row.id)), "Filter automatic settlements before applying the five-row polling limit");
    throw rollback;
  }), error => error === rollback);
});

test("confirmed individual RRA credits survive later incomplete provider evidence", async () => {
  const rollback = new Error("rollback synthetic partial credit");
  await assert.rejects(db.transaction(async tx => {
    const order = await rraOrder(tx, "qtone"), proofs = provenCredits();
    await recordRraUtilitySettlement(tx, order, proofs.slice(0, 1));
    await recordRraUtilitySettlement(tx, order, proofs.slice(1, 3));
    let [row] = await tx.select().from(settlements).where(eq(settlements.idempotencyKey, rraSettlementIdempotencyKey("qtone", order.id)));
    assert.equal(row.status, "processing");
    assert.equal(row.evidence.cashback.state, "paid");
    assert.equal(row.evidence.cashback.reference, "synthetic-cashback");
    assert.equal(row.evidence.cashback.confirmedAt, "2026-11-27T10:00:00.000Z");
    await recordRraUtilitySettlement(tx, order, proofs.slice(3));
    [row] = await tx.select().from(settlements).where(eq(settlements.id, row.id));
    assert.equal(row.status, "paid");
    const [entry] = await tx.select().from(ledger).where(eq(ledger.orderId, order.id));
    assert.equal(entry.status, "paid");
    throw rollback;
  }), error => error === rollback);
});

test("concurrent stale RRA reconciliation cannot overwrite committed paid settlement or ledger evidence", async () => {
  const ids: string[] = [];
  let releasePaid!: () => void, signalLocked!: () => void, signalStale!: () => void;
  const paidRelease = new Promise<void>(resolve => { releasePaid = resolve; });
  const paidLocked = new Promise<void>(resolve => { signalLocked = resolve; });
  const staleEntered = new Promise<void>(resolve => { signalStale = resolve; });
  let paidWorker: Promise<unknown> | undefined, staleWorker: Promise<unknown> | undefined;
  try {
    const order = await db.transaction(async tx => {
      const order = await rraOrder(tx, "qtone"); ids.push(order.id);
      await recordRraUtilitySettlement(tx, order, []);
      return order;
    });
    paidWorker = db.transaction(async tx => {
      await recordRraUtilitySettlement(tx, order, provenCredits());
      signalLocked();
      await paidRelease;
    });
    await paidLocked;
    let stalePid = 0;
    staleWorker = db.transaction(async tx => {
      const result = await tx.execute(sql`select pg_backend_pid() as pid`);
      stalePid = Number(result.rows[0].pid);
      signalStale();
      await recordRraUtilitySettlement(tx, order, []);
    });
    await staleEntered;
    // Observe actual lock contention, rather than relying on scheduler timing.
    let contended = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const state = await db.execute(sql`select wait_event_type from pg_stat_activity where pid = ${stalePid}`);
      if (state.rows[0]?.wait_event_type === "Lock") { contended = true; break; }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(contended, "Stale reconciliation must wait while the paid update holds the row");
    releasePaid();
    await Promise.all([paidWorker, staleWorker]);
    const [saved] = await db.select().from(settlements)
      .where(eq(settlements.idempotencyKey, rraSettlementIdempotencyKey("qtone", order.id)));
    assert.equal(saved.status, "paid");
    assert.ok(Object.values(saved.evidence).every(entry => entry.state === "paid"));
    const [entry] = await db.select().from(ledger).where(eq(ledger.orderId, order.id));
    assert.equal(entry.status, "paid");
  } finally {
    releasePaid();
    await Promise.allSettled([paidWorker, staleWorker].filter(Boolean));
    if (ids.length) {
      await db.delete(ledger).where(inArray(ledger.orderId, ids));
      await db.delete(settlements).where(inArray(settlements.idempotencyKey, ids.map(id => rraSettlementIdempotencyKey("qtone", id))));
      await db.delete(orders).where(inArray(orders.id, ids));
    }
  }
});
