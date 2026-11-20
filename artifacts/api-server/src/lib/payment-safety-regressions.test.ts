import test from "node:test";
import assert from "node:assert/strict";
import { utilityCancellationAllowed } from "./utility-cancellation";
import { PlayPawaRequestError, parsePlayPawaResponseBody } from "./qtone-playpawa";
import { StartQtoneCashoutBatchBody } from "@workspace/api-zod";

const quote = { status: "quoted", paymentStatus: "pending", collectionConfirmed: false,
  providerPaymentTransactionId: null, efasheExecutionStartedAt: null };
test("only an untouched quote can be cancelled", () => {
  assert.equal(utilityCancellationAllowed(quote), true);
  for (const status of ["payment_pending", "fulfilling", "delivered", "payment_failed", "delivery_failed", "cancelled"])
    assert.equal(utilityCancellationAllowed({ ...quote, status }), false);
});
test("provider reference, confirmed debit, execution or uncertain payment blocks local cancellation", () => {
  assert.equal(utilityCancellationAllowed({ ...quote, providerPaymentTransactionId: "42" }), false);
  assert.equal(utilityCancellationAllowed({ ...quote, collectionConfirmed: true }), false);
  assert.equal(utilityCancellationAllowed({ ...quote, efasheExecutionStartedAt: new Date() }), false);
  for (const paymentStatus of ["succeeded", "failed", "review"])
    assert.equal(utilityCancellationAllowed({ ...quote, paymentStatus }), false);
});
test("HTTP rejection retains original collection and credit references without logging private response data", () => {
  const error = new PlayPawaRequestError(406, {
    collection: { id: 42, transactionId: "MC-test" },
    transfers: [{ id: 51, transactionId: "MT-test", privateDiagnostic: "do-not-log-this" }],
  });
  assert.equal(error.statusCode, 406);
  assert.equal(error.collectionId, "42");
  assert.equal(error.collectionReference, "MC-test");
  assert.equal(error.transfers[0].id, "51");
  assert.equal(error.transfers[0].state, "pending");
  assert.equal(JSON.stringify(error).includes("do-not-log-this"), false);
});
test("administrator can explicitly choose either provider; omitted provider uses BeSoft", () => {
  const body = { requestIds: ["10000000-0000-4000-8000-000000000001"], idempotencyKey: "one-approval-only",
    confirmPayerLast4: "0001" };
  assert.equal(StartQtoneCashoutBatchBody.parse(body).provider, "besoft");
  for (const provider of ["besoft", "playpawa"])
    assert.equal(StartQtoneCashoutBatchBody.parse({ ...body, provider }).provider, provider);
  assert.equal(StartQtoneCashoutBatchBody.safeParse({ ...body, provider: "unknown" }).success, false);
});
test("plain-text and HTML provider errors are preserved but never treated as settlement", () => {
  assert.deepEqual(parsePlayPawaResponseBody("Transfer account unavailable"), {
    responseText: "Transfer account unavailable", truncated: false,
  });
  assert.deepEqual(parsePlayPawaResponseBody("<html>Error</html>"), {
    responseText: "<html>Error</html>", truncated: false,
  });
  assert.equal(new PlayPawaRequestError(406, parsePlayPawaResponseBody("Transfer account unavailable")).collectionId, null);
  assert.equal(parsePlayPawaResponseBody("42"), 42);
  assert.deepEqual(parsePlayPawaResponseBody(""), {});
});
