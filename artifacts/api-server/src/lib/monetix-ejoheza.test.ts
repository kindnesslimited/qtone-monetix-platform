import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import {
  db, monetixEjohezaLedgerTable as ledger, qtoneUtilityOrdersTable as orders,
  monetixEjohezaReportAccessTable as access,
} from "@workspace/db";
import { sealFinance, utilityPaymentCreditsFromSnapshot } from "./company-policy-service";
import {
  savingsHash, savingsPhone, recordSavingsElection, syncSavingsProof, ejohezaReport, ejohezaCustomerReport,
  verifySavingsReportCode, savingsReportPayer,
} from "./monetix-ejoheza";
import { cashbackCustomerLine, advanceMonetixUtilityConversation } from "./monetix-utility-channel-service";
import { encryptUtilityData } from "./qtone-utility-crypto";

test("savings snapshots send only the selected 2% to the frozen receiver, not the payer", () => {
  const credits = utilityPaymentCreditsFromSnapshot(sealFinance({
    market: "monetix", country: "RW", cashbackBps: 200, collection: "250780000002",
    rewardDestination: "ejoheza", rewardReceiver: "250790000003", savingsSettingsVersion: 17,
  }), 1000, "250780000001")!;
  assert.deepEqual(credits.map(c => [c.phone,c.amount,c.typeId]), [
    ["250790000003",20,1], ["250780000002",980,1],
  ]);
  const ordinary = utilityPaymentCreditsFromSnapshot(sealFinance({
    market: "monetix", country: "RW", cashbackBps: 200, collection: "250780000002",
  }), 1000, "250780000001")!;
  assert.equal(ordinary[0].phone, "250780000001");
  assert.equal(ordinary[0].typeId, 2);
  assert.equal(savingsPhone("+250 794 230 137"), "250794230137");
  assert.equal(savingsPhone("0794230137"), "250794230137");
  assert.equal(savingsPhone("255794230137"), null);
});

test("savings ledger counts confirmed collections once and isolates each payer's report", async () => {
  const ids = [randomUUID(),randomUUID()];
  const payer = `25078${String(Date.now()).slice(-7)}`;
  try {
    await db.insert(orders).values(ids.map(id => ({
      id, market: "monetix" as const, receiptTokenHash: `synthetic:${id}`,
      verticalId: "electricity", serviceName: "Electricity", providerName: "Synthetic supplier",
      productId: "synthetic", productName: "Synthetic electricity", deliveryMethodId: "print",
      pricingType: "flexible" as const, minAmount: 50, maxAmount: 10000,
      serviceAccountCipher: sealFinance("synthetic meter"), maskedServiceAccount: "****0001",
      efasheTransactionId: `synthetic:${id}`,
      quoteExpiresAt: new Date(Date.now() + 60000),
    })));
    for (const orderId of ids) await recordSavingsElection({
      orderId, payer, customerName: "Synthetic service account", receiver: "250790000003", settingsVersion: 17, amount: 20,
    });
    await recordSavingsElection({
      orderId: ids[0], payer, customerName: "Cannot replace original", receiver: "250780000009", settingsVersion: 18, amount: 99,
    });
    await syncSavingsProof({ id: ids[0], paymentStatus: "succeeded", cashbackEvidence: {
      amount: 20, collectionAmount: 980, state: "paid", reference: "provider-only",
      rewardDestination: "ejoheza",
    } });
    assert.equal((await ejohezaReport(savingsHash(payer))).collectedAmount, 0);
    const proof = {
      amount: 20, collectionAmount: 980, state: "paid" as const, reference: "synthetic-financial-reference",
      mobileMoneyTransactionId: "synthetic-financial-reference", rewardDestination: "ejoheza" as const,
      confirmedAt: new Date().toISOString(),
    };
    await syncSavingsProof({ id: ids[0], paymentStatus: "succeeded", cashbackEvidence: proof });
    await syncSavingsProof({ id: ids[0], paymentStatus: "succeeded", cashbackEvidence: proof });
    await db.update(orders).set({
      providerPaymentTransactionId: "SYNTHETIC-DEBIT-ID",
      collectionConfirmed: true,
      paymentStatus: "succeeded",
      playpawaEvidenceCipher: encryptUtilityData(JSON.stringify({
        collectionReference: "SYNTHETIC-DEBIT-REF",
        expectedTransfers: [
          { beneficiary: "ejoheza", phone: "250790000003", amount: 20, typeId: 1 },
          { beneficiary: "main", phone: "250780000002", amount: 980, typeId: 1 },
        ],
        transfers: [
          { id: "SYNTHETIC-EJOHEZA-TRANSFER-ID", transactionId: "SYNTHETIC-EJOHEZA-PROVIDER-REF",
            mobileMoneyTransactionId: "SYNTHETIC-EJOHEZA-MOMO-ID", state: "succeeded",
            expectedBeneficiary: "ejoheza", expectedPhone: "250790000003", expectedAmount: 20 },
          { id: "SYNTHETIC-MAIN-TRANSFER-ID", transactionId: "SYNTHETIC-MAIN-PROVIDER-REF",
            mobileMoneyTransactionId: "SYNTHETIC-MAIN-MOMO-ID", state: "succeeded",
            expectedBeneficiary: "main", expectedPhone: "250780000002", expectedAmount: 980 },
        ],
      })),
    }).where(eq(orders.id, ids[0]));
    const report = await ejohezaReport(savingsHash(payer));
    assert.equal(report.collectedAmount, 20);
    assert.equal(report.pendingAmount, 20);
    assert.equal(report.transactionCount, 2);
    assert.equal(report.officialEjohezaCreditConfirmed, false);
    assert.equal(report.customers[0].collectedAmount, 20);
    assert.equal(report.items.find(item => item.orderId === ids[0])?.receiverPhone, "250790000003");
    assert.ok(report.items.every(item => item.createdAt && item.payerPhone === payer));
    assert.equal(report.items.find(item=>item.orderId === ids[0])?.confirmedAt, proof.confirmedAt);
    const referenced = report.items.find(item => item.orderId === ids[0])!;
    assert.equal(referenced.collectionId, "SYNTHETIC-DEBIT-ID");
    assert.equal(referenced.collectionReference, "SYNTHETIC-DEBIT-REF");
    assert.deepEqual(referenced.transfers.map(item => [item.transferId, item.reference, item.networkReference]), [
      ["SYNTHETIC-EJOHEZA-TRANSFER-ID", "SYNTHETIC-EJOHEZA-PROVIDER-REF", "SYNTHETIC-EJOHEZA-MOMO-ID"],
      ["SYNTHETIC-MAIN-TRANSFER-ID", "SYNTHETIC-MAIN-PROVIDER-REF", "SYNTHETIC-MAIN-MOMO-ID"],
    ]);
    const customerView = ejohezaCustomerReport(report).items.find(item => item.orderId === ids[0])!;
    assert.equal(customerView.receiverPhone, "");
    assert.ok(customerView.transfers.every(item => item.recipient === ""));
    assert.equal((await ejohezaReport(savingsHash(`different-${payer}`))).transactionCount, 0);
    const wa = await advanceMonetixUtilityConversation({
      channel:"whatsapp", phone:payer, state:{step:"menu",locale:"en"},text:"EJOHEZA",
    });
    assert.match(wa.text, /Collected: 20 RWF/);
    assert.match(wa.text, /Savings in Ejoheza/i);
    assert.match(cashbackCustomerLine({ amount:20,state:"paid",reference:"synthetic-proof",rewardDestination:"ejoheza" },"en"), /Savings in Ejoheza/);
    assert.doesNotMatch(cashbackCustomerLine({ amount:20,state:"paid",reference:"synthetic-proof",rewardDestination:"ejoheza" },"en"), /your Mobile Money/);
  } finally {
    await db.delete(ledger).where(inArray(ledger.orderId, ids));
    await db.delete(orders).where(inArray(orders.id, ids));
  }
});

test("report codes are one-use, expire, limit guesses and bind reports to the verified paying phone", async () => {
  const ids = [randomUUID(),randomUUID(),randomUUID()];
  const payerHash = savingsHash(`synthetic-payer:${randomUUID()}`);
  try {
    await db.insert(access).values(ids.map((id,index) => ({
      id,payerHash,ipHash:savingsHash("synthetic-ip"),codeHash:savingsHash(`${id}:123456`),
      expiresAt:new Date(Date.now() + (index===2 ? -1000 : 60000)),
    })));
    for(let i=0;i<5;i++) await assert.rejects(verifySavingsReportCode(ids[0],"000000"));
    await assert.rejects(verifySavingsReportCode(ids[0],"123456"));
    await assert.rejects(verifySavingsReportCode(ids[2],"123456"));
    const verified = await verifySavingsReportCode(ids[1],"123456");
    assert.equal(verified.payerHash,payerHash);
    assert.equal(await savingsReportPayer(verified.token),payerHash);
    assert.equal(await savingsReportPayer("x".repeat(43)),null);
    await assert.rejects(verifySavingsReportCode(ids[1],"123456"));
    await db.update(access).set({expiresAt:new Date(Date.now()-1000)}).where(eq(access.id,ids[1]));
    assert.equal(await savingsReportPayer(verified.token),null);
  } finally { await db.delete(access).where(inArray(access.id,ids)); }
});
