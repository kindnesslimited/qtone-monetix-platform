import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import {
  db, qtoneUtilityOrdersTable as orders, companySettlementsTable as settlements,
  companyUtilityLedgerTable as ledger,
  monetixCashbackEventsTable as events, monetixCashbackCreditsTable as cashbackCredits,
} from "@workspace/db";
import {
  recordCompanyUtilitySale, sealFinance, utilityPaymentCreditsFromSnapshot,
  type RraOrderSnapshot,
} from "./company-policy-service";
import { defaultRraPolicy, rraChargeQuote, rraSettlementIdempotencyKey } from "./rra-policy-model";
import { defaultCompanyPolicy } from "./company-policy-model";
import { encryptUtilityData } from "./qtone-utility-crypto";
import { tr } from "./monetix-utility-channel-i18n";
import { describeCashbackOrder } from "./monetix-cashback-audit";
import { reconcileOrder } from "../routes/qtone-utilities";

test("RRA settlement freezes each brand's allocation, reconciles partial/failed proof and cannot duplicate credits", async () => {
  const rollback = new Error("Rollback isolated synthetic RRA verification");
  await assert.rejects(db.transaction(async tx => {
    for (const market of ["qtone", "monetix"] as const) {
      const id = randomUUID(), reference = `synthetic-rra-${id}`;
      const config = defaultRraPolicy({ besoft: "250780000001", admin: "250780000002", main: "250780000003" });
      const amounts = rraChargeQuote(config, 1001)!;
      const snapshot: RraOrderSnapshot = {
        market, category: "rra", policyVersion: 0, config: defaultCompanyPolicy(),
        rra: { policy: config, amounts },
      };
      const [order] = await tx.insert(orders).values({
        id, market, receiptTokenHash: reference,
        verticalId: "tax", serviceName: "Synthetic RRA", providerName: "Synthetic supplier",
        productId: "synthetic", productName: "Synthetic RRA", deliveryMethodId: "print",
        pricingType: "flexible", minAmount: 1, maxAmount: 10000,
        serviceAccountCipher: encryptUtilityData("synthetic-rra-account"),
        maskedServiceAccount: "****0001", efasheTransactionId: reference,
        quoteExpiresAt: new Date(Date.now() + 60000),
        amount: 1001, customerChargeAmount: 1301, collectedAmount: 1301,
        payerPhoneCipher: encryptUtilityData("250780000004"), collectionProvider: "playpawa",
        paymentStatus: "succeeded", status: "delivery_failed", collectionConfirmed: true,
        providerPaymentTransactionId: reference, paymentStartedAt: new Date(), paymentConfirmedAt: new Date(),
        companyPolicyCipher: sealFinance(snapshot),
      }).returning();
      const credits = utilityPaymentCreditsFromSnapshot(order.companyPolicyCipher, 1001, "250780000004", id)!;
      assert.equal(credits.reduce((sum, c) => sum + c.amount, 0), 1301);
      if (market === "monetix") {
        const summary = describeCashbackOrder(order);
        assert.equal(summary.cashbackAmount, 75);
        assert.equal(summary.collectionAmount, 1226);
        assert.equal(summary.rateBps, 5000);
        assert.equal(summary.recipientPhone, "250780000004");
      }
      const proofs = credits.map(c => ({
        beneficiary: c.beneficiary, state: "succeeded", reference: `${reference}-${c.beneficiary}`,
        mobileMoneyTransactionId: `${reference}-network-${c.beneficiary}`, confirmedAt: new Date().toISOString(),
      }));
      // A missing leg, failed transfer or status without a network receipt must never be marked paid.
      await recordCompanyUtilitySale(tx, order, proofs.slice(0, 1));
      let [record] = await tx.select().from(settlements).where(eq(settlements.idempotencyKey, rraSettlementIdempotencyKey(market, id)));
      assert.equal(record.status, "processing");
      await recordCompanyUtilitySale(tx, order, proofs.map(p => ({ ...p, mobileMoneyTransactionId: null })));
      [record] = await tx.select().from(settlements).where(eq(settlements.idempotencyKey, rraSettlementIdempotencyKey(market, id)));
      assert.equal(record.status, "processing");
      await recordCompanyUtilitySale(tx, order, proofs.map(p => p.beneficiary === "admin" ? { ...p, state: "failed" } : p));
      [record] = await tx.select().from(settlements).where(eq(settlements.idempotencyKey, rraSettlementIdempotencyKey(market, id)));
      assert.equal(record.status, "review");
      await recordCompanyUtilitySale(tx, order, proofs);
      await recordCompanyUtilitySale(tx, order, proofs);
      const records = await tx.select().from(settlements).where(eq(settlements.idempotencyKey, rraSettlementIdempotencyKey(market, id)));
      assert.equal(records.length, 1);
      assert.equal(records[0].status, "paid");
      assert.deepEqual(records[0].amounts, { cashback: 75, besoft: 37, admin: 38, main: 1151 });
      assert.ok(records[0].evidence.admin.confirmedAt);
      // Stale polling cannot regress an already-proven payout.
      await recordCompanyUtilitySale(tx, order, []);
      [record] = await tx.select().from(settlements).where(eq(settlements.id, records[0].id));
      assert.equal(record.status, "paid");
      const ledgers = await tx.select().from(ledger).where(eq(ledger.orderId, id));
      assert.equal(ledgers.length, market === "qtone" ? 1 : 0);
      const mismatch = { ...order, id: randomUUID(), collectedAmount: 1300 };
      // A collection mismatch cannot become a balanced, paid settlement.
      await recordCompanyUtilitySale(tx, mismatch, proofs);
      const [bad] = await tx.select().from(settlements).where(eq(settlements.idempotencyKey, rraSettlementIdempotencyKey(market, mismatch.id)));
      assert.equal(bad.status, "review");
      await tx.delete(ledger).where(inArray(ledger.orderId, [id, mismatch.id]));
    }
    throw rollback;
  }), error => error === rollback);
});

test("customer messages never reveal the configured savings receiver in any supported language", () => {
  for (const locale of ["rw", "en", "sw", "fr"] as const) {
    for (const key of ["rewardChoice", "savingsChosen"] as const) {
      const message = tr(locale, key, { receiver: "250794230137", amount: "75", percent: 2 });
      assert.ok(!message.includes("250794230137"));
      assert.match(message, /Ejo/i);
    }
  }
});

test("confirmed RRA and non-RRA collections vend once in both markets; terminal reconciliation never vends", async () => {
  const originalFetch = globalThis.fetch;
  const ids: string[] = [], keys: string[] = [];
  const executions = new Map<string, number>();
  const collections = new Map<string, number>();
  const supplierAmounts = new Map<string, number>();
  const requests: Array<{ path: string; method: string }> = [];
  try {
    // Every external request is intercepted. Unexpected provider calls fail closed.
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input)), method = init?.method ?? "GET", path = url.pathname;
      requests.push({ path, method });
      let body: unknown;
      const collectionId = path.match(/\/collections\/(\d+)$/)?.[1];
      if (method === "GET" && collectionId && collections.has(collectionId)) {
        body = { id: Number(collectionId), transactionId: `synthetic-collection-${collectionId}`,
          amount: collections.get(collectionId), status: { name: "SUCCESSFUL" } };
      } else if (method === "POST" && path === "/rw/v2/auth") {
        body = { data: { accessToken: "synthetic-test-token", accessTokenExpiresAt: "2099-01-01T00:00:00Z" } };
      } else if (method === "POST" && path === "/rw/v2/vend/execute") {
        const payload = JSON.parse(String(init?.body)) as { trxId: string; amount: number };
        assert.equal(payload.amount, supplierAmounts.get(payload.trxId));
        executions.set(payload.trxId, (executions.get(payload.trxId) ?? 0) + 1);
        body = { data: { pollEndpoint: `/rw/v2/vend/${payload.trxId}/status`, retryAfterSecs: 10 } };
      } else if (method === "GET" && /^\/rw\/v2\/vend\/[a-z0-9-]+\/status$/i.test(path)) {
        const trxId = path.split("/").at(-2)!;
        assert.ok(supplierAmounts.has(trxId));
        body = { data: { trxId, trxStatusId: "pending", amount: supplierAmounts.get(trxId),
          currency: "RWF", customerAccountName: "Synthetic supplier account", spVendInfo: {} } };
      } else {
        throw new Error(`Unexpected external request blocked: ${method} ${path}`);
      }
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    for (const market of ["qtone", "monetix"] as const) {
      for (const rra of [true, false]) {
        const id = randomUUID(), trxId = `synthetic-vend-${id}`;
        ids.push(id);
        const config = defaultRraPolicy({ besoft: "250780000001", admin: "250780000002", main: "250780000003" });
        const amounts = rraChargeQuote(config, 1001)!;
        const snapshot: RraOrderSnapshot = { market, category: "rra", policyVersion: 0,
          config: defaultCompanyPolicy(), rra: { policy: config, amounts } };
        const total = rra ? 1301 : 1001, reference = String(7_100_000 + ids.length);
        collections.set(reference, total); supplierAmounts.set(trxId, 1001);
        keys.push(rraSettlementIdempotencyKey(market, id));
        const [order] = await db.insert(orders).values({
          id, market, receiptTokenHash: `synthetic-vend:${id}`, verticalId: rra ? "tax" : "electricity",
          serviceName: rra ? "Synthetic RRA" : "Synthetic electricity", providerName: "Synthetic supplier",
          productId: "synthetic", productName: rra ? "Synthetic RRA" : "Synthetic electricity",
          deliveryMethodId: "print", pricingType: "flexible", minAmount: 1, maxAmount: 10000,
          serviceAccountCipher: encryptUtilityData("synthetic-only"), maskedServiceAccount: "****0001",
          efasheTransactionId: trxId, quoteExpiresAt: new Date(Date.now() + 60000),
          amount: 1001, customerChargeAmount: total, payerPhoneCipher: encryptUtilityData("250780000004"),
          collectionProvider: "playpawa", providerPaymentTransactionId: reference,
          status: "payment_pending", paymentStatus: "pending", collectionConfirmed: false,
          paymentStartedAt: new Date(), cashbackNextCheckAt: new Date(Date.now() + 3600000),
          companyPolicyCipher: rra ? sealFinance(snapshot) : null,
        }).returning();
        const started = await reconcileOrder(order, { sendMonetixWhatsAppReceipt: false });
        assert.equal(started.paymentStatus, "succeeded");
        assert.equal(started.collectionConfirmed, true);
        assert.ok(started.efasheExecutionStartedAt, `${market} ${rra ? "RRA" : "non-RRA"} must claim a supplier vend`);
        assert.equal(executions.get(trxId), 1);
        // A stale concurrent worker must lose the database claim.
        await reconcileOrder({ ...started, efasheExecutionStartedAt: null }, { sendMonetixWhatsAppReceipt: false });
        assert.equal(executions.get(trxId), 1);
        for (const terminal of ["delivered", "delivery_failed"] as const) {
          const [finished] = await db.update(orders).set({ status: terminal }).where(eq(orders.id, id)).returning();
          await reconcileOrder(finished, { sendMonetixWhatsAppReceipt: false });
          assert.equal(executions.get(trxId), 1, "Terminal reconciliation must only recheck existing money references");
        }
      }
    }
    assert.equal(requests.filter(request => request.method === "POST" && request.path.endsWith("/vend/execute")).length, 4);
    assert.equal(requests.filter(request => request.method === "POST" &&
      !["/rw/v2/auth", "/rw/v2/vend/execute"].includes(request.path)).length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (ids.length) {
      await db.delete(events).where(inArray(events.orderId, ids));
      await db.delete(cashbackCredits).where(inArray(cashbackCredits.orderId, ids));
      await db.delete(ledger).where(inArray(ledger.orderId, ids));
      await db.delete(settlements).where(inArray(settlements.idempotencyKey, keys));
      await db.delete(orders).where(inArray(orders.id, ids));
    }
  }
});
