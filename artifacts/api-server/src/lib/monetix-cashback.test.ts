import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  db, qtoneUtilityOrdersTable as orders, monetixCashbackCreditsTable as credits,
  monetixCashbackEventsTable as events, monetixCashbackPoliciesTable as policies,
  monetixCashbackApprovalsTable as approvals,
} from "@workspace/db";
import { monetixUtilityCredits } from "./monetix-utility-policy";
import { financeHash, sealFinance, utilityPaymentCreditsFromSnapshot } from "./company-policy-service";
import {
  cashbackCheckDelay, cashbackCsvCell, cashbackDetail, cashbackReport, describeCashbackOrder,
  observeCashbackOrder, registerCashbackCredit,
} from "./monetix-cashback-audit";
import {
  CASHBACK_UTILITIES, cashbackRate, confirmCashbackRates, currentCashbackPolicy, validateCashbackRates,
} from "./monetix-cashback-settings";
import { classifyPlayPawaTransfer, requestPlayPawaCollectionTransfer } from "./qtone-playpawa";
import { reconcileMonetixCashbackOnly } from "../routes/qtone-utilities";

const collection = "250790000002";
function encrypt(value: string) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm",
    createHash("sha256").update(`qtone-utility:${process.env.SESSION_SECRET}`).digest(), iv);
  const bytes = Buffer.concat([cipher.update(value), cipher.final()]);
  return [iv, cipher.getAuthTag(), bytes].map(v => v.toString("base64url")).join(".");
}
function fixture(id: string, payer: string) {
  return {
    id, market: "monetix" as const, receiptTokenHash: `synthetic-cashback:${id}`,
    verticalId: "ers", serviceName: "Synthetic voice/data", providerName: "Synthetic supplier",
    productId: "synthetic", productName: "Synthetic utility", deliveryMethodId: "print",
    pricingType: "flexible" as const, minAmount: 50, maxAmount: 10000,
    serviceAccountCipher: encrypt("synthetic"), maskedServiceAccount: "****0001",
    efasheTransactionId: `synthetic-cashback:${id}`, quoteExpiresAt: new Date(Date.now() + 60000),
    amount: 1000, customerChargeAmount: 1000, payerPhoneCipher: encrypt(payer),
    paymentStartedAt: new Date(), collectionProvider: "playpawa" as const,
    companyPolicyCipher: sealFinance({ market: "monetix", country: "RW", cashbackBps: 200, collection }),
    cashbackEvidence: { amount: 20, collectionAmount: 980, state: "pending" as const, reference: null },
  };
}
async function clean(ids: string[]) {
  await db.delete(events).where(inArray(events.orderId, ids));
  await db.delete(credits).where(inArray(credits.orderId, ids));
  await db.delete(orders).where(inArray(orders.id, ids));
}

test("all configurable percentages preserve exact debit = reward + business, including zero and 100%", () => {
  for (const amount of [50, 99, 1001, 999999, 2000000000]) {
    for (const bps of [0, 1, 150, 200, 375, 9999, 10000]) {
      const legs = monetixUtilityCredits(amount, "250780000001", collection, bps);
      assert.equal(legs[0].amount, Number(BigInt(amount) * BigInt(bps) / 10000n));
      assert.equal(legs.reduce((sum, leg) => sum + leg.amount, 0), amount);
      assert.ok(legs.every(leg => leg.amount >= 0 && Number.isSafeInteger(leg.amount)));
    }
  }
  assert.throws(() => monetixUtilityCredits(1000, "250780000001", collection, -1));
  assert.throws(() => monetixUtilityCredits(1000, "250780000001", collection, 10001));
  assert.throws(() => monetixUtilityCredits(1000, "250780000001", collection, 2.5));
});
test("rate validation covers all six utilities, basis points, bounded retry and CSV formula protection", () => {
  const rates = Object.fromEntries(CASHBACK_UTILITIES.map(key => [key, 200]));
  validateCashbackRates(rates);
  assert.throws(() => validateCashbackRates({ airtime: 200 }));
  assert.throws(() => validateCashbackRates({ ...rates, airtime: 10001 }));
  assert.equal(cashbackCheckDelay(1), 30000);
  assert.equal(cashbackCheckDelay(1000), 900000);
  assert.equal(cashbackCsvCell('=SUM(A1:A2)'), "\"'=SUM(A1:A2)\"");
});
test("provider proof rejects the wrong parent collection, amount, recipient and type", () => {
  const body = { id: 2002, transactionId: "MT-test", amount: 20, transferAccountId: 1, payee: { payeeNumber: "250780000001" },
    type: { id: 2 }, status: { name: "SUCCESSFUL" }, financialReferenceId: "synthetic-network", collectionId: 2001 };
  const expected = { id: "2002", transactionId: "MT-test", amount: 20, phone: "250780000001", typeId: 2 as const, collectionId: "2001" };
  assert.equal(classifyPlayPawaTransfer(body, expected).state, "succeeded");
  for (const changed of [
    { ...expected, collectionId: "999" }, { ...expected, amount: 21 },
    { ...expected, phone: collection }, { ...expected, typeId: 1 as const },
  ]) {
    const result = classifyPlayPawaTransfer(body, changed);
    assert.equal(result.state, "review");
    assert.equal(result.mobileMoneyTransactionId, null);
  }
  assert.equal(classifyPlayPawaTransfer({ ...body, status: { name: "FAILED" } }, expected).mobileMoneyTransactionId, null);
});

test("controlled payment flow records provider status without claiming recipient receipt or retrying", async () => {
  const ids = [randomUUID(), randomUUID()];
  const payer = `25078${String(Date.now()).slice(-7)}`;
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  let credited = false;
  const networkReference = `synthetic-${randomUUID()}`;
  try {
    globalThis.fetch = async (input, init) => {
      const url = String(input), method = init?.method ?? "GET";
      requests.push(`${method} ${url}`);
      let value: unknown;
      if (method === "POST" && url.endsWith("/collectionTransfers")) {
        const payload = JSON.parse(String(init?.body));
        assert.equal(payload.collection.amount, 1000);
        assert.equal(payload.transfers.reduce((sum: number, leg: { amount: number }) => sum + leg.amount, 0), 1000);
        value = { collection: { id: 2001, transactionId: "MC-synthetic", status: { name: "PENDING" } },
          transfers: [{ id: 2002, transactionId: "MT-reward" }, { id: 2003, transactionId: "MT-business" }] };
      } else if (method === "GET" && url.endsWith("/collections/2001")) {
        value = { id: 2001, transactionId: "MC-synthetic", amount: 1000, payer: { paymentNumber: payer }, status: { name: "SUCCESSFUL" } };
      } else if (method === "GET" && url.endsWith("/transfers/2002")) {
        value = { id: 2002, transactionId: "MT-reward", amount: 20, payee: { payeeNumber: payer }, type: { id: 2 },
          status: { name: credited ? "SUCCESSFUL" : "PENDING" }, financialReferenceId: credited ? networkReference : null, collectionId: 2001 };
      } else if (method === "GET" && url.endsWith("/transfers/2003")) {
        value = { id: 2003, transactionId: "MT-business", amount: 980, payee: { payeeNumber: collection },
          type: { id: 1 }, status: { name: "SUCCESSFUL" }, collectionId: 2001,
          financialReferenceId: `${networkReference}-business` };
      } else throw new Error(`Blocked unexpected external request: ${method} ${new URL(url).pathname}`);
      return new Response(JSON.stringify(value), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const submitted = await requestPlayPawaCollectionTransfer({
      phoneNumber: payer, amount: 1000, message: `synthetic:${ids[0]}`,
      transfers: monetixUtilityCredits(1000, payer, collection).map(leg => ({
        phoneNumber: leg.phone, amount: leg.amount, typeId: leg.typeId, message: leg.message,
      })),
    });
    await db.insert(orders).values({
      ...fixture(ids[0], payer), status: "payment_pending", providerPaymentTransactionId: submitted.transactionId,
      playpawaEvidenceCipher: encrypt(JSON.stringify({ collectionReference: "MC-synthetic",
        expectedTransfers: [{ phone: payer, amount: 20, typeId: 2, beneficiary: "cashback" },
          { phone: collection, amount: 980, typeId: 1, beneficiary: "main" }],
        transfers: submitted.transfers })),
    });
    const first = await reconcileMonetixCashbackOnly(ids[0]);
    assert.equal(first.paymentStatus, "succeeded");
    assert.notEqual(first.cashbackEvidence?.state, "paid");
    await db.update(orders).set({ status: "delivery_failed", cashbackNextCheckAt: new Date(0) }).where(eq(orders.id, ids[0]));
    credited = true;
    await Promise.all([reconcileMonetixCashbackOnly(ids[0]), reconcileMonetixCashbackOnly(ids[0])]);
    const [paid] = await db.select().from(orders).where(eq(orders.id, ids[0]));
    assert.equal(paid.status, "delivery_failed");
    assert.equal(paid.cashbackEvidence?.mobileMoneyTransactionId, null);
    assert.equal(paid.cashbackEvidence?.providerTransferReference, networkReference);
    assert.equal(paid.cashbackEvidence?.providerDisbursementConfirmed, true);
    assert.equal(paid.cashbackEvidence?.state, "review");
    assert.equal(paid.collectionProviderStatus, "SUCCESSFUL");
    const creditRows = await db.select().from(credits).where(eq(credits.orderId, ids[0]));
    assert.equal(creditRows.length, 0, "provider success alone is not stored as recipient-confirmed cashback");
    const providerConfirmed = (await cashbackDetail(ids[0]))!.transaction;
    assert.equal(providerConfirmed.providerDisbursementConfirmed, true);
    assert.equal(providerConfirmed.disbursementStatus, "review");
    assert.match(providerConfirmed.alert!, /wallet receipt is not independently confirmed/);
    const countBefore = (await cashbackDetail(ids[0]))!.events.length;
    await observeCashbackOrder(paid);
    await observeCashbackOrder(paid);
    assert.equal((await cashbackDetail(ids[0]))!.events.length, countBefore);
    credited = false;
    await db.update(orders).set({ cashbackNextCheckAt: new Date(0) }).where(eq(orders.id, ids[0]));
    const stale = await reconcileMonetixCashbackOnly(ids[0]);
    assert.equal(stale.cashbackEvidence?.state, "pending");
    assert.equal(stale.cashbackEvidence?.mobileMoneyTransactionId, null);
    assert.equal(stale.cashbackEvidence?.providerTransferReference, networkReference);
    assert.equal(stale.cashbackEvidence?.providerDisbursementConfirmed, false);
    credited = true;
    await db.insert(orders).values({ ...fixture(ids[1], payer), status: "delivery_failed", paymentStatus: "succeeded", collectionConfirmed: true });
    await registerCashbackCredit({ orderId: ids[0], transferId: "2001",
      networkReference, amount: 20, recipient: payer });
    await assert.rejects(registerCashbackCredit({ orderId: ids[1], transferId: "2002",
      networkReference, amount: 20, recipient: payer }), /conflicts/);
    const report = await cashbackReport({ payerPhone: payer, utility: "ers" });
    assert.equal(report.totalCount, 2);
    assert.equal(report.cashbackDue, 40);
    assert.equal(report.cashbackPaid, 0);
    assert.equal(report.cashbackOutstanding, 40);
    assert.equal(requests.filter(request => request.startsWith("POST ")).length, 1);
    const failedLegs = { expectedTransfers: [
      { phone: payer, amount: 20, typeId: 2, beneficiary: "cashback" },
      { phone: collection, amount: 980, typeId: 1, beneficiary: "main" },
    ], transfers: [{ id: "2004", transactionId: "MT-failed", state: "pending" },
      { id: "2005", transactionId: "MT-business-other", state: "pending" }] };
    await db.update(orders).set({ providerPaymentTransactionId: "2006",
      playpawaEvidenceCipher: encrypt(JSON.stringify(failedLegs)), cashbackNextCheckAt: new Date(0),
    }).where(eq(orders.id, ids[1]));
    globalThis.fetch = async (_input, init) => {
      assert.equal(init?.method ?? "GET", "GET");
      throw new Error("synthetic timeout");
    };
    await reconcileMonetixCashbackOnly(ids[1]);
    assert.equal((await cashbackDetail(ids[1]))!.transaction.disbursementStatus, "review");
    assert.equal((await db.select().from(credits).where(eq(credits.orderId, ids[1]))).length, 0);
    globalThis.fetch = async (input, init) => {
      assert.equal(init?.method ?? "GET", "GET");
      const reward = String(input).endsWith("/2004");
      return new Response(JSON.stringify({ id: reward ? 2004 : 2005,
        transactionId: reward ? "MT-failed" : "MT-business-other", amount: reward ? 20 : 980,
        payee: { payeeNumber: reward ? payer : collection }, type: { id: reward ? 2 : 1 },
        status: { name: reward ? "FAILED" : "SUCCESSFUL" }, collectionId: 2006,
        financialReferenceId: reward ? null : `${networkReference}-other-business`,
      }), { status: 200 });
    };
    await db.update(orders).set({ cashbackNextCheckAt: new Date(0) }).where(eq(orders.id, ids[1]));
    await reconcileMonetixCashbackOnly(ids[1]);
    const failed = (await cashbackDetail(ids[1]))!.transaction;
    assert.equal(failed.paymentStatus, "succeeded");
    assert.equal(failed.disbursementStatus, "failed");
    assert.match(failed.alert!, /do not recharge/);
  } finally {
    globalThis.fetch = originalFetch;
    await clean(ids);
  }
});

test("legacy partial provider evidence is reconciled without claiming receipt or paying again", async () => {
  const id = randomUUID(), payer = "250780000001", originalFetch = globalThis.fetch;
  const calls: string[] = [], networkReference = `synthetic-recovered-${id}`;
  try {
    globalThis.fetch = async (input, init) => {
      const url = String(input), method = init?.method ?? "GET";
      calls.push(`${method} ${url}`);
      assert.equal(method, "GET", "Recovery must never submit another debit or credit");
      let body: unknown;
      if (url.endsWith("/collections/6101")) {
        body = { id: 6101, transactionId: "MC-legacy", amount: 1000,
          payer: { paymentNumber: payer }, status: { name: "SUCCESSFUL" },
          transfers: [{ id: 6102, transactionId: "MT-legacy-cashback" }, { id: 6103, transactionId: "MT-legacy-main" }] };
      } else if (url.endsWith("/transfers/6102") || url.endsWith("/transfers/6103")) {
        const reward = url.endsWith("/6102");
        body = { id: reward ? 6102 : 6103, transactionId: reward ? "MT-legacy-cashback" : "MT-legacy-main",
          amount: reward ? 20 : 980, payee: { payeeNumber: reward ? payer : collection },
          type: { id: reward ? 2 : 1 }, status: { name: "SUCCESSFUL" }, collectionId: 6101,
          financialReferenceId: reward ? networkReference : `${networkReference}-main` };
      } else throw new Error("Unexpected external lookup blocked");
      return new Response(JSON.stringify(body), { status: 200 });
    };
    await db.insert(orders).values({
      ...fixture(id, payer), paymentStatus: "succeeded", status: "delivery_failed", collectionConfirmed: true,
      collectedAmount: 1000, providerPaymentTransactionId: "6101",
      // Older partial-submission error handlers lost expectedTransfers and saved only one ID.
      playpawaEvidenceCipher: encrypt(JSON.stringify({
        collectionReference: "MC-legacy", expectedPhone: collection, expectedAmount: 1000,
        transfers: [{ id: "6102", transactionId: "MT-legacy-cashback", state: "pending" }],
      })),
    });
    const recovered = await reconcileMonetixCashbackOnly(id);
    assert.equal(recovered.cashbackEvidence?.state, "review");
    assert.equal(recovered.cashbackEvidence?.mobileMoneyTransactionId, null);
    assert.equal(recovered.cashbackEvidence?.providerTransferReference, networkReference);
    assert.equal(recovered.status, "delivery_failed");
    assert.ok(calls.some(call => call.endsWith("/collections/6101")), "Frozen two-leg policy must trigger missing-ID discovery");
    assert.equal((await db.select().from(credits).where(eq(credits.orderId, id))).length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    await clean([id]);
  }
});

test("100% cashback provider evidence stays under review without a repeated debit", async () => {
  const id = randomUUID(), payer = "250780000001", originalFetch = globalThis.fetch;
  const reference = `synthetic-full-cashback-${id}`;
  try {
    globalThis.fetch = async (input, init) => {
      assert.equal(init?.method ?? "GET", "GET");
      assert.ok(String(input).endsWith("/transfers/6112"));
      return new Response(JSON.stringify({ id: 6112, transactionId: "MT-full-cashback",
        amount: 1000, payee: { payeeNumber: payer }, type: { id: 2 }, collectionId: 6111,
        status: { name: "SUCCESSFUL" }, financialReferenceId: reference }), { status: 200 });
    };
    await db.insert(orders).values({
      ...fixture(id, payer), status: "delivered", paymentStatus: "succeeded", collectionConfirmed: true,
      collectedAmount: 1000, providerPaymentTransactionId: "6111",
      companyPolicyCipher: sealFinance({ market: "monetix", country: "RW", cashbackBps: 10000, collection }),
      cashbackEvidence: { amount: 1000, collectionAmount: 0, state: "pending", reference: null },
      playpawaEvidenceCipher: encrypt(JSON.stringify({
        collectionReference: "MC-full",
        expectedTransfers: [{ phone: payer, amount: 1000, typeId: 2, beneficiary: "cashback" }],
        transfers: [{ id: "6112", transactionId: "MT-full-cashback", state: "pending" }],
      })),
    });
    const reconciled = await reconcileMonetixCashbackOnly(id);
    assert.equal(reconciled.cashbackEvidence?.state, "review");
    assert.equal(reconciled.cashbackEvidence?.collectionAmount, 0);
    assert.equal(reconciled.cashbackEvidence?.mobileMoneyTransactionId, null);
    assert.equal(reconciled.cashbackEvidence?.providerTransferReference, reference);
    const registered = await db.select().from(credits).where(eq(credits.orderId, id));
    assert.equal(registered.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    await clean([id]);
  }
});

test("approval is actor-bound, expiring, single use; only new snapshots use a new rate", async () => {
  const actor = `synthetic-cashback-${randomUUID()}`, email = `${actor}@example.com`;
  const before = await currentCashbackPolicy();
  const rates = { ...before.rates, airtime: 375 };
  const frozen = sealFinance({ market: "monetix", country: "RW", cashbackBps: 200, collection });
  const id = randomUUID(), code = "482619";
  let savedVersion: number | undefined;
  try {
    await db.insert(approvals).values({ id, actorId: actor, emailHash: financeHash(email), baseVersion: before.version,
      rates, codeHash: financeHash(`cashback:${id}:${actor}:${code}`), status: "pending", expiresAt: new Date(Date.now() + 60000) });
    const noEmail = async () => {};
    await assert.rejects(confirmCashbackRates(id, code, "another-actor", email, noEmail), /invalid/);
    await assert.rejects(confirmCashbackRates(id, "000000", actor, email, noEmail), /Incorrect/);
    const approved = await confirmCashbackRates(id, code, actor, email, noEmail);
    savedVersion = approved.version;
    assert.equal((await cashbackRate("airtime")).bps, 375);
    assert.equal((await cashbackRate("electricity")).bps, before.rates.electricity);
    assert.equal(utilityPaymentCreditsFromSnapshot(frozen, 1000, "250780000001")![0].amount, 20);
    await assert.rejects(confirmCashbackRates(id, code, actor, email, noEmail), /already used/);
    const expired = randomUUID();
    await db.insert(approvals).values({ id: expired, actorId: actor, emailHash: financeHash(email), baseVersion: approved.version,
      rates, codeHash: financeHash("unused"), status: "pending", expiresAt: new Date(0) });
    await assert.rejects(confirmCashbackRates(expired, code, actor, email, noEmail), /expired/);
    for (const mode of ["stale", "locked"] as const) {
      const challenge = randomUUID();
      await db.insert(approvals).values({ id: challenge, actorId: actor, emailHash: financeHash(email),
        baseVersion: mode === "stale" ? before.version : approved.version, rates,
        codeHash: financeHash(`cashback:${challenge}:${actor}:${code}`), status: "pending",
        expiresAt: new Date(Date.now() + 60000) });
      if (mode === "stale") {
        await assert.rejects(confirmCashbackRates(challenge, code, actor, email, noEmail), /Another administrator/);
      } else {
        for (let attempt = 0; attempt < 5; attempt++) {
          await assert.rejects(confirmCashbackRates(challenge, "000000", actor, email, noEmail), /Incorrect/);
        }
        await assert.rejects(confirmCashbackRates(challenge, code, actor, email, noEmail), /invalid/);
      }
    }
    assert.equal((await currentCashbackPolicy()).version, approved.version);
  } finally {
    await db.delete(approvals).where(eq(approvals.actorId, actor));
    if (savedVersion) await db.delete(policies).where(and(eq(policies.version, savedVersion), eq(policies.actorId, actor)));
  }
});
