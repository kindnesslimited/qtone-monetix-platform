import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, pool, qtoneMembershipOrdersTable, monetixCardPassesTable, monetixMobilePassesTable } from "@workspace/db";
import { memberTransactionPage, makeMemberPaymentReceipt, isConfirmedMemberPayment } from "./member-dashboard";
import { initMonetixMobilePasses } from "./monetix-mobile-passes";
import { formatMonetixReceiptNumber } from "./monetix-receipt-numbers";

test("only verified success statuses can produce a confirmed receipt", () => {
  for (const status of ["paid", "succeeded", "completed"]) assert.equal(isConfirmedMemberPayment(status), true);
  for (const status of ["pending", "failed", "payment_failed", "refunded", "paid_pending"]) {
    assert.equal(isConfirmedMemberPayment(status), false);
  }
});
test("generated receipts are real PDFs with escaped references and no invoice claim", () => {
  const pdf = makeMemberPaymentReceipt("QTONE", { id: randomUUID(), kind: "membership", label: "30-day membership",
    amount: 1500, currency: "RWF", method: "besoft", status: "paid", reference: "test (a) \\ reference",
    createdAt: new Date(), expiresAt: null });
  assert.equal(pdf.subarray(0, 8).toString(), "%PDF-1.4");
  assert.match(pdf.toString(), /1500 RWF/);
  assert.match(pdf.toString(), /not a fiscal tax invoice/);
  assert.match(pdf.toString(), /test \\\(a\\\)/);
  const xref = Number(pdf.toString().match(/startxref\n(\d+)/)?.[1]);
  assert.equal(pdf.subarray(xref, xref + 4).toString(), "xref");
});
test("Monetix Rwanda membership receipts use the requested BEPAY POCHI partnership and five-digit number", () => {
  const pdf = makeMemberPaymentReceipt("BEPAY POCHI APP", {
    id: randomUUID(), kind: "mobile", label: "30-day membership", amount: 1500, currency: "RWF",
    method: "Mobile Money", status: "paid", reference: "provider-ref",
    createdAt: "2026-11-26T09:10:00.000Z", expiresAt: null,
  }, formatMonetixReceiptNumber(7)).toString();
  assert.match(pdf, /BEPAY POCHI APP/);
  assert.match(pdf, /Partnership with EJOHEZA/);
  assert.match(pdf, /Receipt number: 00007/);
  assert.match(pdf, /Mobile Money/);
  assert.match(pdf, /26 Nov 2026 11:10/);
  assert.match(pdf, /inyemezabuguzi y'umusoro ya EBM/);
});
test("activity preserves ownership, separate markets/currencies, pagination and old receipts", async () => {
  await initMonetixMobilePasses();
  const rollback = new Error("intentional-fixture-rollback");
  try {
    await db.transaction(async tx => {
      const userId = `test:dashboard:${randomUUID()}`;
      await tx.insert(qtoneMembershipOrdersTable).values({
        userId, idempotencyKey: randomUUID(), method: "besoft", status: "paid",
        localAmountRwf: 1500, amountMinor: 1500, currency: "RWF",
      });
      await tx.insert(monetixCardPassesTable).values({
        userId, countryCode: "TZ", amountMinor: 50, currency: "eur", status: "expired",
        checkoutSessionId: `paypal:test-${randomUUID()}`, paidAt: new Date(),
      });
      await tx.insert(monetixMobilePassesTable).values({
        userId, countryCode: "TZ", amount: 500, currency: "TZS", status: "pending", phoneCipher: "test-fixture-not-a-phone",
      });
      const qtone = await memberTransactionPage(userId, "qtone", 0, 25, tx);
      assert.equal(qtone.total, 1);
      assert.equal(qtone.rows[0].amount, 1500);
      const monetix = await memberTransactionPage(userId, "monetix", 0, 1, tx);
      assert.equal(monetix.total, 2);
      assert.equal(monetix.rows.length, 1);
      const next = await memberTransactionPage(userId, "monetix", 1, 1, tx);
      assert.notEqual(monetix.rows[0].id, next.rows[0].id);
      const card = [...monetix.rows, ...next.rows].find(row => row.kind === "card")!;
      assert.equal(card.amount, 0.5);
      assert.equal(card.currency, "EUR");
      assert.equal(card.method, "paypal");
      assert.equal(card.status, "paid", "expired access must not erase the original confirmed payment receipt");
      assert.equal((await memberTransactionPage(`other:${randomUUID()}`, "qtone", 0, 25, tx)).total, 0);
      throw rollback;
    });
  } catch (error) { if (error !== rollback) throw error; }
});
test.after(async () => { await pool.end(); });
