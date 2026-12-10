import assert from "node:assert/strict";
import test from "node:test";
// Node's native TypeScript runner needs the extension; TypeScript compiles this test without TS-extension imports.
// @ts-expect-error Native Node test import includes the .ts extension intentionally.
import { classifyPlayPawaStatus, playPawaCollectionReference, playPawaCombinedRequest, playPawaTransferEvidence, classifyPlayPawaTransfer, playPawaRejectedBeforeCollection, PlayPawaRequestError, PLAYPAWA_COLLECTION_TRANSFER_URL, getPlayPawaAccountBasicInfo, normalizePlayPawaMtnPhone, parsePlayPawaAccountBasicInfo, requiresMtnAirtimeAccountVerification, PlayPawaAccountInfoError } from "./qtone-playpawa.ts";

const transactionId = "MC1791657824964965933";

test("combined requests use collectionTransfers, not the collection-only endpoint", () => {
  assert.equal(PLAYPAWA_COLLECTION_TRANSFER_URL,
    "https://payments.playpawa.com/api/v1.1/payments/collectionTransfers");
});

test("Mobile Money payee permission failures remain ambiguous, never safe to recharge", () => {
  const error = new PlayPawaRequestError(406, {
    responseText: "java.lang.Exception: One of the payees numbers is not allowed to receive Partner Revenue Share transfer",
  });
  assert.equal(error.payeeAuthorizationBlocked, true);
  assert.equal(playPawaRejectedBeforeCollection(error), false);
  assert.equal(new PlayPawaRequestError(406, { message: "Unknown error" }).payeeAuthorizationBlocked, false);
});

test("Rwanda MTN owner verification covers airtime and voice/data bundles, not other networks", () => {
  assert.equal(normalizePlayPawaMtnPhone("0788 312 608"), "250788312608");
  assert.equal(normalizePlayPawaMtnPhone("+250 788 312 608"), "250788312608");
  assert.equal(normalizePlayPawaMtnPhone("0728 312 608"), null);
  assert.equal(requiresMtnAirtimeAccountVerification({
    verticalId: "airtime", serviceName: "Airtime", recipientPhone: "0788 312 608",
  }), true);
  assert.equal(requiresMtnAirtimeAccountVerification({
    verticalId: "airtime", serviceName: "MTN Airtime", recipientPhone: "0728 312 608",
  }), true);
  assert.equal(requiresMtnAirtimeAccountVerification({
    verticalId: "airtime", serviceName: "Airtel Airtime", recipientPhone: "0788 312 608",
  }), false);
  assert.equal(requiresMtnAirtimeAccountVerification({
    verticalId: "ers", serviceName: "Voice and data bundles", recipientPhone: "0788 312 608",
  }), true);
  assert.equal(requiresMtnAirtimeAccountVerification({
    verticalId: "data_bundle", serviceName: "MTN 1GB data", recipientPhone: "250788312608",
  }), true);
  assert.equal(requiresMtnAirtimeAccountVerification({
    verticalId: "voice_bundle", serviceName: "Airtel voice bundle", recipientPhone: "0788 312 608",
  }), false);
});

test("PlayPawa account details must match the requested phone and include a registered name", () => {
  const result = parsePlayPawaAccountBasicInfo({
    subscriberId: "private-provider-id",
    phoneNumber: "250788312608",
    givenName: "Gilles Richard",
    familyName: "MULIHANO",
  }, "0788 312 608");
  assert.deepEqual(result, {
    phoneNumber: "250788312608",
    givenName: "Gilles Richard",
    familyName: "MULIHANO",
    registeredName: "Gilles Richard MULIHANO",
  });
  assert.throws(() => parsePlayPawaAccountBasicInfo({
    phoneNumber: "250788312609", givenName: "Different", familyName: "Owner",
  }, "250788312608"), PlayPawaAccountInfoError);
  assert.throws(() => parsePlayPawaAccountBasicInfo({
    phoneNumber: "250788312608", givenName: "", familyName: "",
  }, "250788312608"), PlayPawaAccountInfoError);
});

test("MTN account lookup uses the authenticated PlayPawa accounts endpoint without exposing provider IDs", async () => {
  const previousUser = process.env.QTONE_PLAYPAWA_API_USER;
  const previousSecret = process.env.QTONE_PLAYPAWA_API_SECRET;
  const originalFetch = globalThis.fetch;
  process.env.QTONE_PLAYPAWA_API_USER = "test-account-user";
  process.env.QTONE_PLAYPAWA_API_SECRET = "test-account-secret";
  let requestedUrl = "";
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    requestedUrl = String(input);
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-API-User"), "test-account-user");
    assert.equal(headers.get("X-API-Secret"), "test-account-secret");
    return new Response(JSON.stringify({
      subscriberId: "must-not-be-returned",
      phoneNumber: "250788312608",
      givenName: "Gilles Richard",
      familyName: "MULIHANO",
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const info = await getPlayPawaAccountBasicInfo("0788 312 608");
    assert.equal(requestedUrl, "https://payments.playpawa.com/api/v1.1/payments/accounts/250788312608");
    assert.deepEqual(info, {
      phoneNumber: "250788312608",
      givenName: "Gilles Richard",
      familyName: "MULIHANO",
      registeredName: "Gilles Richard MULIHANO",
    });
    assert.equal("subscriberId" in info, false);
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: "account not found" }), { status: 404 })) as typeof fetch;
    await assert.rejects(getPlayPawaAccountBasicInfo("250788312608"), PlayPawaAccountInfoError);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousUser === undefined) delete process.env.QTONE_PLAYPAWA_API_USER;
    else process.env.QTONE_PLAYPAWA_API_USER = previousUser;
    if (previousSecret === undefined) delete process.env.QTONE_PLAYPAWA_API_SECRET;
    else process.env.QTONE_PLAYPAWA_API_SECRET = previousSecret;
  }
});

test("PlayPawa preserves numeric collection IDs instead of polling MC references", () => {
  assert.equal(playPawaCollectionReference({ id: 8, transactionId }, null), "8");
  assert.equal(playPawaCollectionReference({ data: { id: 9, transactionId } }, null), "9");
  assert.equal(playPawaCollectionReference(10, null), "10");
  assert.equal(playPawaCollectionReference("11", null), "11");
  assert.equal(playPawaCollectionReference({}, "/api/v1.1/payments/collections/12"), "12");
  assert.equal(playPawaCollectionReference({}, "https://untrusted.example/collections/12"), null);
  assert.equal(playPawaCollectionReference({}, "/api/v1.1/payments/collections"), null);
  assert.equal(playPawaCollectionReference({ id: -1 }, null), null);
  assert.equal(playPawaCollectionReference({ id: 1.2 }, null), null);
});

test("PlayPawa status checks match the numeric record ID and retain the MC reference", () => {
  const body = { id: 8, transactionId, amount: 1000, status: { name: "SUCCESS" } };
  const result = classifyPlayPawaStatus(body, "8");
  assert.equal(result.state, "succeeded");
  assert.equal(result.transactionId, transactionId);
  assert.equal(classifyPlayPawaStatus(body, "9").state, "review");
});

test("PlayPawa never confirms an anonymous successful response", () => {
  assert.equal(classifyPlayPawaStatus({
    amount: 1000, status: { name: "SUCCESS" },
  }, "8").state, "review");
});

test("PlayPawa recognizes a pending collection and keeps the reported amount", () => {
  const result = classifyPlayPawaStatus({
    transactionId,
    amount: 106,
    status: { name: "PENDING" },
  }, transactionId);
  assert.deepEqual(result, {
    state: "pending",
    transactionId,
    providerStatus: "PENDING",
    collectedAmount: 106,
  });
});

test("PlayPawa confirms only known successful provider states", () => {
  const result = classifyPlayPawaStatus({
    transactionId,
    amount: 107,
    status: { name: "SUCCESS" },
  }, transactionId);
  assert.equal(result.state, "succeeded");
  assert.equal(result.collectedAmount, 107);
});

test("PlayPawa keeps a successful but mismatched transaction available for review", () => {
  const result = classifyPlayPawaStatus({
    transactionId,
    amount: 106,
    status: { name: "SUCCESS" },
  }, transactionId);
  assert.equal(result.state, "succeeded");
  assert.notEqual(result.collectedAmount, 107);
});

test("PlayPawa rejects transaction-id mismatches and unknown status names", () => {
  assert.equal(classifyPlayPawaStatus({
    transactionId: "OTHER-TRANSACTION",
    amount: 107,
    status: { name: "SUCCESS" },
  }, transactionId).state, "review");
  assert.equal(classifyPlayPawaStatus({
    transactionId,
    amount: 107,
    status: { name: "WAITING_FOR_OPERATOR" },
  }, transactionId).state, "review");
});

test("PlayPawa classifies rejected collections as failed", () => {
  assert.equal(classifyPlayPawaStatus({
    transactionId,
    amount: 107,
    status: { name: "DECLINED" },
  }, transactionId).state, "failed");
});

test("PlayPawa recognizes spaced PAYMENT FAILED status and preserves provider wording", () => {
  const result = classifyPlayPawaStatus({
    id: 8,
    transactionId,
    amount: 107,
    status: { name: "PAYMENT FAILED" },
  }, "8");
  assert.equal(result.state, "failed");
  assert.equal(result.providerStatus, "PAYMENT FAILED");
  assert.equal(result.collectedAmount, 107);
});

test("combined response retains collection lookup and MC reference separately", () => {
  const body = { collection: { id: 42, transactionId, amount: 2000, status: { name: "SUCCESS" } } };
  assert.equal(playPawaCollectionReference(body, null), "42");
  assert.deepEqual(classifyPlayPawaStatus(body, "42"), {
    state: "succeeded", transactionId, collectedAmount: 2000, providerStatus: "SUCCESS",
  });
});

test("combined request preserves the legacy single collection transfer", () => {
  const payload = playPawaCombinedRequest({ phoneNumber: "250788000001", payee: "250788000002", amount: 2000, message: "QTONE order" });
  assert.deepEqual(payload, {
    collection: { phoneNumber: "250788000001", amount: 2000, message: "QTONE order" },
    transfers: [{ phoneNumber: "250788000002", typeId: 1, amount: 2000, message: "QTONE order" }],
  });
  assert.throws(() => playPawaCombinedRequest({ phoneNumber: "invalid", payee: "250788000002", amount: 2000, message: "order" }));
  assert.throws(() => playPawaCombinedRequest({ phoneNumber: "250788000001", payee: "250788000002", amount: 1.5, message: "order" }));
});
test("combined request supports realtime cashback and separate revenue-share transfers", () => {
  const payload = playPawaCombinedRequest({
    phoneNumber: "250788000001", amount: 1000, message: "QTONE airtime",
    transfers: [
      { phoneNumber: "250788000001", typeId: 2, amount: 10, message: "QTONE cashback" },
      { phoneNumber: "250788000002", typeId: 1, amount: 10, message: "QTONE SIGA" },
      { phoneNumber: "250788000003", typeId: 1, amount: 10, message: "QTONE BESOFT" },
      { phoneNumber: "250788000004", typeId: 1, amount: 970, message: "QTONE collection" },
    ],
  });
  assert.equal(payload.transfers.reduce((sum, row) => sum + row.amount, 0), 1000);
  assert.equal(payload.transfers[0].typeId, 2);
  assert.throws(() => playPawaCombinedRequest({
    phoneNumber: "250788000001", amount: 1000, message: "QTONE airtime",
    transfers: [{ phoneNumber: "250788000002", typeId: 1, amount: 999, message: "collection" }],
  }));
});

test("live test payload debits 100 and returns 98 collection plus 2 cashback to the same number", () => {
  const phone = "250794230137";
  const payload = playPawaCombinedRequest({
    phoneNumber: phone,
    amount: 100,
    message: "MONETIX test",
    transfers: [
      { phoneNumber: phone, typeId: 1, amount: 98, message: "MONETIX test collection" },
      { phoneNumber: phone, typeId: 2, amount: 2, message: "MONETIX utility cashback" },
    ],
  });
  assert.deepEqual(payload, {
    collection: { phoneNumber: phone, amount: 100, message: "MONETIX test" },
    transfers: [
      { phoneNumber: phone, typeId: 1, amount: 98, message: "MONETIX test collection" },
      { phoneNumber: phone, typeId: 2, amount: 2, message: "MONETIX utility cashback" },
    ],
  });
});

test("transfer acceptance never means settled and invalid numeric IDs stay unconfirmed", () => {
  const evidence = playPawaTransferEvidence({ transfers: [
    { id: 31, transactionId: "MT31", status: { id: 0, name: null } },
    { id: -1, status: { name: "SUCCESS" } },
  ] });
  assert.equal(evidence[0].id, "31");
  assert.equal(evidence[0].state, "pending");
  assert.equal(evidence[1].id, null);
  assert.equal(evidence[1].state, "pending");
});

test("transfer confirmation requires matching ID, reference, recipient, amount and revenue type", () => {
  const body = { id: 31, transactionId: "MT31", financialReferenceId: "NET31", transferAccountId: 1, amount: 2000,
    payee: { payeeNumber: "250788000002" }, type: { id: 1 }, status: { name: "SUCCESS" } };
  const expected = { id: "31", transactionId: "MT31", phone: "250788000002", amount: 2000 };
  assert.equal(classifyPlayPawaTransfer(body, expected).state, "succeeded");
  assert.equal(classifyPlayPawaTransfer(body, expected).providerDisbursementConfirmed, true);
  assert.equal(classifyPlayPawaTransfer(body, expected).providerTransferReference, "NET31");
  for (const mismatch of [
    { ...body, id: 32 }, { ...body, transactionId: "MTOTHER" }, { ...body, amount: 1960 },
    { ...body, payee: { payeeNumber: "250788000003" } }, { ...body, type: { id: 2 } },
  ]) assert.equal(classifyPlayPawaTransfer(mismatch, expected).state, "review");
  assert.equal(classifyPlayPawaTransfer({ ...body, collection: { id: 9 } }, { ...expected, collectionId: "42" }).state, "review");
  assert.equal(classifyPlayPawaTransfer(body, { ...expected, collectionId: "42" }).state, "succeeded");
  assert.equal(classifyPlayPawaTransfer({ ...body, status: { id: 0, name: null } }, expected).state, "review");
});
test("cashback confirmation requires a matching cashback type, and only explicit rejections permit fallback", () => {
  const body = { id: 32, transactionId: "MT32", financialReferenceId: "NET32", transferAccountId: 1, amount: 10,
    payee: { payeeNumber: "250788000001" }, type: { id: 2 }, status: { name: "SUCCESS" } };
  const expected = { id: "32", transactionId: "MT32", phone: "250788000001", amount: 10, typeId: 2 as const };
  assert.equal(classifyPlayPawaTransfer(body, expected).state, "succeeded");
  assert.equal(classifyPlayPawaTransfer({ ...body, type: { id: 1 } }, expected).state, "review");
  assert.equal(playPawaRejectedBeforeCollection(new PlayPawaRequestError(400)), true);
  assert.equal(playPawaRejectedBeforeCollection(new PlayPawaRequestError(503)), false);
  assert.equal(playPawaRejectedBeforeCollection(new PlayPawaRequestError(406)), false);
  assert.equal(playPawaRejectedBeforeCollection(new PlayPawaRequestError(400, { collection: { id: 42 } })), false);
});

test("MoPay verifies separate transfers without treating its account field as wallet proof", () => {
  const body = (status: string) => ({
    id: 720, transactionId: "MT1795757014212212932",
    processingReferenceId: "84682432-d659-448b-a561-859d25cafe98",
    financialReferenceId: "b2616005-2087-4289-b2ab-721c48c44b7a",
    transferAccountId: 1,
    payee: { payeeNumber: "250788000137" }, amount: 20, type: { id: 2 }, status: { name: status },
  });
  const expected = { id: "720", transactionId: "MT1795757014212212932", phone: "250788000137", amount: 20, typeId: 2 as const };
  const credited = classifyPlayPawaTransfer(body("SUCCESSFUL"), expected);
  assert.equal(credited.state, "succeeded");
  assert.equal(credited.providerDisbursementConfirmed, true);
  assert.equal(credited.mobileMoneyTransactionId, null);
  assert.equal(classifyPlayPawaTransfer({ ...body("SUCCESSFUL"), transferAccountId: 0 }, expected).state, "succeeded");
  assert.equal(classifyPlayPawaTransfer({ ...body("SUCCESSFUL"), transferAccountId: null }, expected).providerDisbursementConfirmed, true);
  assert.equal(classifyPlayPawaTransfer(body("SUCCESSFUL"), { ...expected, collectionId: "123" }).providerDisbursementConfirmed, true);
  assert.equal(classifyPlayPawaTransfer({ ...body("SUCCESSFUL"), collectionId: "999" }, { ...expected, collectionId: "123" }).state, "review");
  assert.equal(classifyPlayPawaTransfer(body("SUCCESSFUL"), { ...expected, transactionId: null, collectionId: "123" }).state, "review");
  assert.equal(classifyPlayPawaTransfer(body("PENDING"), expected).mobileMoneyTransactionId, null);
  assert.equal(classifyPlayPawaTransfer(body("PENDING"), expected).providerDisbursementConfirmed, false);
  const mismatch = classifyPlayPawaTransfer(body("SUCCESSFUL"), { ...expected, phone: "250788999999" });
  assert.equal(mismatch.mobileMoneyTransactionId, null);
  assert.equal(mismatch.providerDisbursementConfirmed, false);
  const missingFinancialReference = classifyPlayPawaTransfer({
    ...body("SUCCESSFUL"), financialReferenceId: null,
  }, expected);
  assert.equal(missingFinancialReference.providerDisbursementConfirmed, false);
});
