import assert from "node:assert/strict";
import test from "node:test";
import type { MobileMoneyMethod } from "@workspace/api-zod";
import {
  classifyGiftEvidence,
  classifyPlayPawaGiftEvidence,
  isGiftRouteAdvertised,
  maskGiftPhone,
  normalizeGiftPhone,
  normalizePlayPawaGiftPayer,
  playPawaGiftRoutes,
  supportedGiftRoutes,
  type GiftExpectedEvidence,
} from "./qtone-admin-gifts";

const methods: MobileMoneyMethod[] = [
  { provider: "BeSoft", code: "mtn_momo_collection", name: "MTN Mobile Money", country: "RW", currency: "RWF", direction: "debit" },
  { provider: "BeSoft", code: "mtn_momo_disbursement", name: "MTN Mobile Money", country: "RW", currency: "RWF", direction: "credit" },
  { provider: "BeSoft", code: "azam_pay_collection", name: "Azam Pesa", country: "TZ", currency: "TZS", direction: "debit" },
  { provider: "BeSoft", code: "azam_pay_disbursement", name: "Azam Pesa", country: "TZ", currency: "TZS", direction: "credit" },
  { provider: "BeSoft", code: "other_payout", name: "Unpaired payout", country: "KE", currency: "KES", direction: "credit" },
];
const expected: GiftExpectedEvidence = {
  amount: 30,
  countryCode: "RW",
  currencyCode: "RWF",
  payer: "250794230137",
  debitMethod: "mtn_momo_collection",
  creditMethod: "mtn_momo_disbursement",
  recipients: [
    { phone: "250780000001", amount: 10, idempotencyKey: "gift-credit-1" },
    { phone: "250790000002", amount: 20, idempotencyKey: "gift-credit-2" },
  ],
};

function credit(
  recipient: GiftExpectedEvidence["recipients"][number],
  reference: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    amount: recipient.amount,
    currency: expected.currencyCode,
    country: expected.countryCode,
    payee_identifier: recipient.phone,
    payment_method: expected.creditMethod,
    status: "succeeded",
    transaction_id: reference,
    idempotency_key: recipient.idempotencyKey,
    ...overrides,
  };
}

function proof(options: {
  debitStatus?: string;
  fee?: number | string;
  credits?: unknown[];
  debitAmount?: number;
  payer?: string;
} = {}) {
  return {
    data: {
      id: "DEBIT-123",
      amount: options.debitAmount ?? expected.amount,
      currency: expected.currencyCode,
      country: expected.countryCode,
      payer_identifier: options.payer ?? expected.payer,
      payment_method: expected.debitMethod,
      status: options.debitStatus ?? "succeeded",
      metadata: {
        fee_amount: options.fee ?? 0,
        credits: options.credits ?? [
          credit(expected.recipients[0]!, "CREDIT-1"),
          credit(expected.recipients[1]!, "CREDIT-2"),
        ],
      },
    },
  };
}

test("gift routes offer only paired Rwanda and Tanzania methods", () => {
  const routes = supportedGiftRoutes(methods);
  assert.deepEqual(routes.map(route => route.countryCode), ["RW", "TZ"]);
  assert.equal(routes[0]?.currencyCode, "RWF");
  assert.equal(routes[0]?.debitMethod, "mtn_momo_collection");
  assert.equal(routes[0]?.creditMethod, "mtn_momo_disbursement");
  assert.equal(routes[1]?.currencyCode, "TZS");
  assert.equal(routes[1]?.debitMethod, "azam_pay_collection");
  assert.equal(routes[1]?.creditMethod, "azam_pay_disbursement");
  assert.ok(isGiftRouteAdvertised(routes, routes[0]!));
  assert.equal(routes.some(route => route.countryCode === "KE"), false);
});

test("Rwanda and Tanzania phone formats normalize to provider digits", () => {
  assert.equal(normalizeGiftPhone("+250794230137", "RW"), "250794230137");
  assert.equal(normalizeGiftPhone("07 94 230 137", "RW"), "250794230137");
  assert.equal(normalizeGiftPhone("+255 754 000 001", "TZ"), "255754000001");
  assert.equal(normalizeGiftPhone("0654000001", "TZ"), "255654000001");
  assert.equal(normalizeGiftPhone("+255754000001", "RW"), null);
  assert.equal(normalizeGiftPhone("+250794230137", "TZ"), null);
  assert.equal(normalizeGiftPhone("abc250794230137", "RW"), null);
  assert.equal(maskGiftPhone("250794230137"), "••••0137");
  assert.equal(normalizePlayPawaGiftPayer("+250794230137", "RW"), "250794230137");
  assert.equal(normalizePlayPawaGiftPayer("+250724230137", "RW"), null);
  assert.equal(normalizePlayPawaGiftPayer("+255754000001", "TZ"), null);
});

test("MoPay gift routing is Rwanda-only and requires configured credentials", () => {
  assert.deepEqual(playPawaGiftRoutes(false), []);
  const [route] = playPawaGiftRoutes(true);
  assert.equal(route?.provider, "PlayPawa (MoPay)");
  assert.equal(route?.countryCode, "RW");
  assert.equal(route?.currencyCode, "RWF");
  assert.equal(route?.creditMethod, "revenue_share_type_1");
});

test("one debit is paid only when every exact recipient credit and zero fee are proved", () => {
  const result = classifyGiftEvidence([proof()], expected);
  assert.equal(result.status, "paid");
  assert.equal(result.debitReference, "DEBIT-123");
  assert.deepEqual(result.recipientCredits, [
    { status: "succeeded", reference: "CREDIT-1" },
    { status: "succeeded", reference: "CREDIT-2" },
  ]);
});

test("missing, mismatched, or fee-charged recipient evidence never marks the gift paid", () => {
  const partial = classifyGiftEvidence([proof({ credits: [credit(expected.recipients[0]!, "CREDIT-1")] })], expected);
  assert.equal(partial.status, "processing");
  assert.deepEqual(partial.recipientCredits.map(item => item.status), ["succeeded", "pending"]);

  const wrongRecipient = classifyGiftEvidence([proof({
    credits: [
      credit(expected.recipients[0]!, "CREDIT-1"),
      credit(expected.recipients[1]!, "CREDIT-2", { payee_identifier: "250790000099" }),
    ],
  })], expected);
  assert.equal(wrongRecipient.status, "review");

  assert.equal(classifyGiftEvidence([proof({ fee: 1 })], expected).status, "review");
  const missingFee = proof();
  delete (missingFee.data.metadata as { fee_amount?: number }).fee_amount;
  assert.equal(classifyGiftEvidence([missingFee], expected).status, "processing");
});

test("unexpected duplicate credits and contradictory debit evidence require review", () => {
  const duplicate = credit(expected.recipients[0]!, "CREDIT-DUPLICATE");
  const extraCredit = classifyGiftEvidence([proof({
    credits: [
      credit(expected.recipients[0]!, "CREDIT-1"),
      credit(expected.recipients[1]!, "CREDIT-2"),
      duplicate,
    ],
  })], expected);
  assert.equal(extraCredit.status, "review");

  const conflicting = classifyGiftEvidence([
    proof(),
    proof({ debitStatus: "pending" }),
  ], expected);
  assert.equal(conflicting.status, "review");
});

test("a failed debit with unresolved credits stays in review", () => {
  assert.equal(classifyGiftEvidence([proof({ debitStatus: "failed", credits: [] })], expected).status, "review");

  const allFailed = classifyGiftEvidence([proof({
    debitStatus: "failed",
    credits: [
      credit(expected.recipients[0]!, "CREDIT-1", { status: "failed" }),
      credit(expected.recipients[1]!, "CREDIT-2", { status: "failed" }),
    ],
  })], expected);
  assert.equal(allFailed.status, "failed");
});

test("legacy single-recipient gift records can still reconcile", () => {
  const legacyExpected: GiftExpectedEvidence = {
    ...expected,
    amount: 12,
    recipients: [{
      phone: "250780000003",
      amount: 12,
      idempotencyKey: "old-gift-credit",
    }],
  };
  const legacyProof = {
    data: {
      id: "OLD-DEBIT",
      amount: 12,
      currency: "RWF",
      country: "RW",
      payer_identifier: legacyExpected.payer,
      payment_method: "mtn_momo_collection",
      status: "succeeded",
      metadata: {
        fee_amount: 0,
        credits: [{
          ...credit(legacyExpected.recipients[0]!, "OLD-CREDIT"),
          amount: 12,
          payee_identifier: "250780000003",
          idempotency_key: "old-gift-credit",
        }],
      },
    },
  };
  assert.equal(classifyGiftEvidence([legacyProof], legacyExpected).status, "paid");
});

test("MoPay gift requires collection GET and every exact type-1 transfer GET", () => {
  const expected = {
    collectionId: "42",
    amount: 30,
    payer: "250794230137",
    recipients: [
      { transferId: "31", transactionId: "TR31", phone: "250780000001", amount: 10 },
      { transferId: "32", transactionId: "TR32", phone: "250790000002", amount: 20 },
    ],
  };
  const collection = {
    id: 42, transactionId: "COLL42", amount: 30,
    payer: { paymentNumber: "250794230137" }, status: { name: "SUCCESSFUL" }, feeAmount: 0,
  };
  const transfers = [
    { transferId: "31", transactionId: "TR31", body: {
      id: 31, transactionId: "TR31", financialReferenceId: "FIN31", transferAccountId: 1, amount: 10,
      payee: { payeeNumber: "250780000001" }, type: { id: 1 },
      collection: { id: 42 }, status: { name: "SUCCESSFUL" },
    } },
    { transferId: "32", transactionId: "TR32", body: {
      id: 32, transactionId: "TR32", financialReferenceId: "FIN32", transferAccountId: 1, amount: 20,
      payee: { payeeNumber: "250790000002" }, type: { id: 1 },
      collection: { id: 42 }, status: { name: "SUCCESSFUL" },
    } },
  ];
  const confirmed = classifyPlayPawaGiftEvidence(collection, transfers, expected);
  assert.equal(confirmed.status, "paid");
  assert.equal(confirmed.debitReference, "COLL42");
  assert.deepEqual(confirmed.recipientCredits, [
    { status: "succeeded", reference: "FIN31" },
    { status: "succeeded", reference: "FIN32" },
  ]);

  const missingTransfer = classifyPlayPawaGiftEvidence(collection, [
    transfers[0]!, { transferId: "32", transactionId: "TR32", body: null },
  ], expected);
  assert.equal(missingTransfer.status, "processing");

  const wrongType = classifyPlayPawaGiftEvidence(collection, [
    transfers[0]!, { ...transfers[1]!, body: { ...transfers[1]!.body, type: { id: 2 } } },
  ], expected);
  assert.equal(wrongType.status, "review");

  const incompleteTransferEvidence = classifyPlayPawaGiftEvidence(collection, transfers, {
    ...expected,
    transferEvidenceComplete: false,
  });
  assert.equal(incompleteTransferEvidence.status, "review");
});

test("MoPay gift cannot be paid for a mismatched debit, payer, or fee", () => {
  const expected = {
    collectionId: "42", amount: 30, payer: "250794230137",
    recipients: [{ transferId: "31", transactionId: "TR31", phone: "250780000001", amount: 30 }],
  };
  const transfer = {
    transferId: "31", transactionId: "TR31",
    body: { id: 31, transactionId: "TR31", financialReferenceId: "FIN31", transferAccountId: 1, amount: 30,
      payee: { payeeNumber: "250780000001" }, type: { id: 1 },
      collection: { id: 42 }, status: { name: "SUCCESSFUL" } },
  };
  const collection = { id: 42, transactionId: "COLL42", amount: 30,
    payer: { paymentNumber: expected.payer }, status: { name: "SUCCESSFUL" }, feeAmount: 0 };
  assert.equal(classifyPlayPawaGiftEvidence({ ...collection, amount: 31 }, [transfer], expected).status, "review");
  assert.equal(classifyPlayPawaGiftEvidence({ ...collection, payer: { paymentNumber: "250780000000" } }, [transfer], expected).status, "review");
  assert.equal(classifyPlayPawaGiftEvidence({ ...collection, feeAmount: 1 }, [transfer], expected).status, "review");
});
