import { eq } from "drizzle-orm";
import { db, besoftCollectionsTable as collections } from "@workspace/db";
import { mainCollectionNumber, openFinance, sealFinance } from "./company-policy-service";
import { getBeSoftConnection, resolveBeSoftEndpoints } from "./besoft";
import { beSoftRequest, findTransactionId } from "./paid-radio";
import { collectionEvidence, collectionRequest, type CollectionRoute } from "./besoft-collection-rules";
import { utilityCollectionStatus } from "./qtone-utility-rules";

function storedCreditReference(evidence: ReturnType<typeof collectionEvidence>) {
  return evidence.creditEvidence.length > 1
    ? JSON.stringify(evidence.creditEvidence)
    : evidence.creditReference;
}

export function beSoftRejectedBeforeCharge(error: unknown) {
  const code = error && typeof error === "object" && "statusCode" in error ? error.statusCode : null;
  return typeof code === "number" && [400, 401, 403, 404, 406, 422].includes(code);
}
export async function collectionDestination(country: "RW" | "TZ") {
  const phone = (country === "RW" ? await mainCollectionNumber()
    : process.env.BESOFT_TANZANIA_MONETIX_PAYOUT_MSISDN ?? "").replace(/[\s()+.-]/g, "");
  if (!(country === "RW" ? /^2507\d{8}$/ : /^255[67]\d{8}$/).test(phone)) {
    throw new Error("The business receiving account is not configured. No payment was started.");
  }
  return phone;
}
export async function beSoftCollectionAvailable(country: "RW" | "TZ", destination?: string) {
  try {
    if (destination) {
      if (!(country === "RW" ? /^2507\d{8}$/ : /^255[67]\d{8}$/).test(destination)) return false;
    } else await collectionDestination(country);
    const connection = await getBeSoftConnection();
    return connection.status === "connected" && ["debit", "credit"].every(direction =>
      connection.methods.some(method => method.country === country &&
        method.currency === (country === "RW" ? "RWF" : "TZS") && method.direction === direction &&
        method.code === (country === "RW"
          ? direction === "debit" ? "mtn_momo_collection" : "mtn_momo_disbursement"
          : direction === "debit" ? "azam_pay_collection" : "azam_pay_disbursement")));
  } catch { return false; }
}
export async function submitBeSoftCollection(input: {
  key: string; amount: number; country: "RW" | "TZ"; currency: "RWF" | "TZS"; payer: string;
  collectionPayee?: string;
  credits?: Array<{ beneficiary: string; payee: string; amount: number; description: string }>;
}) {
  const route: CollectionRoute = {
    ...input, payee: input.collectionPayee ?? await collectionDestination(input.country),
    method: input.country === "RW" ? "mtn_momo_collection" : "azam_pay_collection",
    creditMethod: input.country === "RW" ? "mtn_momo_disbursement" : "azam_pay_disbursement",
  };
  const request = collectionRequest(route);
  // Freeze the receiving number and commit before POST. A retry may only read
  // this record; it can never submit a second debit after an ambiguous response.
  const [created] = await db.insert(collections).values({
    requestKey: route.key, routingCipher: sealFinance(route),
  }).onConflictDoNothing().returning();
  if (!created) {
    const [existing] = await db.select().from(collections).where(eq(collections.requestKey, route.key));
    return { data: { debit: { id: existing?.debitReference, status: existing?.debitStatus } } };
  }
  try {
    const response = await beSoftRequest(resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL || "").debitCredit, "POST", request);
    const reference = findTransactionId(response);
    const evidence = reference ? collectionEvidence(response, route, reference) : null;
    await db.update(collections).set({
      debitReference: reference,
      ...(evidence ? {
        debitStatus: evidence.debitStatus,
        creditStatus: evidence.creditStatus,
        creditReference: storedCreditReference(evidence),
        checkedAt: new Date(),
      } : {}),
    })
      .where(eq(collections.requestKey, route.key));
    return response;
  } catch (error) {
    if (beSoftRejectedBeforeCharge(error)) {
      await db.update(collections).set({ debitStatus: "failed", checkedAt: new Date() })
        .where(eq(collections.requestKey, route.key));
    }
    throw error;
  }
}
export async function readBeSoftCollection(reference: string, amount: number, currency = "RWF") {
  const [row] = await db.select().from(collections).where(eq(collections.debitReference, reference));
  const endpoints = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL || "");
  const body = await beSoftRequest(row ? endpoints.transactionDetails(reference) : endpoints.transactionStatus(reference), "GET");
  if (!row) {
    const status = utilityCollectionStatus(body, reference, amount, currency);
    return { status, debitStatus: status, creditStatus: null };
  }
  const route = openFinance<CollectionRoute>(row.routingCipher);
  if (route.amount !== amount || route.currency !== currency) {
    return { status: null, debitStatus: null, creditStatus: null };
  }
  const aggregate = collectionEvidence(body, route, reference);
  const creditBodies = new Map<string, unknown>();
  await Promise.all(aggregate.creditEvidence.map(async credit => {
    if (!credit.reference) return;
    try {
      creditBodies.set(credit.reference,
        await beSoftRequest(endpoints.transactionDetails(credit.reference), "GET"));
    } catch {
      // Unknown is not paid. Preserve the original references for the next check.
    }
  }));
  const evidence = collectionEvidence(body, route, reference, creditBodies);
  await db.update(collections).set({
    debitStatus: evidence.debitStatus, creditStatus: evidence.creditStatus,
    creditReference: storedCreditReference(evidence),
    checkedAt: new Date(),
  }).where(eq(collections.requestKey, row.requestKey));
  return evidence;
}
