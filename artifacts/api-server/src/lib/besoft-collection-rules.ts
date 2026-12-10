import { utilityCollectionStatus } from "./qtone-utility-rules";

export type CollectionRoute = {
  key: string; amount: number; country: "RW" | "TZ"; currency: "RWF" | "TZS";
  payer: string; payee: string; method: string; creditMethod: string;
  credits?: Array<{ beneficiary: string; payee: string; amount: number; description: string }>;
};
type State = "succeeded" | "failed" | "pending";
const object = (x: unknown): Record<string, unknown> | null =>
  x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : null;
export function collectionRequest(route: CollectionRoute) {
  if (!Number.isSafeInteger(route.amount) || route.amount <= 0 ||
      (route.country === "RW" ? route.currency !== "RWF" : route.currency !== "TZS") ||
      ![route.payer, route.payee].every(phone =>
        (route.country === "RW" ? /^2507\d{8}$/ : /^255[67]\d{8}$/).test(phone)) ||
      route.method !== (route.country === "RW" ? "mtn_momo_collection" : "azam_pay_collection") ||
      route.creditMethod !== (route.country === "RW" ? "mtn_momo_disbursement" : "azam_pay_disbursement")) {
    throw new Error("The debit and credit routing is not configured for this market.");
  }
  const credits = route.credits?.length ? route.credits : [{
    beneficiary: "main", payee: route.payee, amount: route.amount, description: "Business collection",
  }];
  const creditKey = (beneficiary: string) => route.credits?.length
    ? `${route.key}-credit-${beneficiary}` : `${route.key}-credit`;
  if (credits.length > 20 || credits.some((credit, index) =>
      !credit.beneficiary || !Number.isSafeInteger(credit.amount) || credit.amount < 1 ||
      !(route.country === "RW" ? /^2507\d{8}$/ : /^255[67]\d{8}$/).test(credit.payee) ||
      !credit.description || credit.description.length > 120 ||
      credits.findIndex(item => item.beneficiary === credit.beneficiary) !== index) ||
      credits.reduce((sum, credit) => sum + credit.amount, 0) !== route.amount) {
    throw new Error("The debit and all credit allocations must match the collection exactly.");
  }
  return {
    idempotency_key: route.key,
    debit: {
      amount: route.amount, currency: route.currency, country: route.country,
      payer_identifier: route.payer, payment_method: route.method,
      idempotency_key: `${route.key}-debit`, description: "Content payment",
    },
    // Do not invent a merchant fee or silently reduce the receiving amount.
    // BeSoft must reject this before charging if its merchant fee is not zero.
    credits: credits.map(credit => ({
      amount: credit.amount, currency: route.currency, country: route.country,
      payee_identifier: credit.payee, payment_method: route.creditMethod,
      idempotency_key: creditKey(credit.beneficiary),
      description: credit.description,
    })),
  };
}
export function collectionEvidence(body: unknown, route: CollectionRoute, reference: string,
  creditBodies?: ReadonlyMap<string, unknown>) {
  const data = object(object(body)?.data);
  const debit = object(data?.debit) ?? object(data?.transaction) ?? data;
  let debitStatus: State = utilityCollectionStatus(body, reference, route.amount, route.currency) ?? "pending";
  if (debit?.payer_identifier !== undefined && debit.payer_identifier !== route.payer) debitStatus = "pending";
  const metadata = object(debit?.metadata);
  let creditStatus: State = "pending", creditReference: string | null = null;
  const credits = Array.isArray(metadata?.credits) ? metadata.credits : [];
  const expectedCredits = route.credits?.length ? route.credits : [{
    beneficiary: "main", payee: route.payee, amount: route.amount, description: "Business collection",
  }];
  const creditKey = (beneficiary: string) => route.credits?.length
    ? `${route.key}-credit-${beneficiary}` : `${route.key}-credit`;
  const creditEvidence: Array<{ beneficiary: string; reference: string | null; status: State }> = [];
  // A debit success or aggregate settlement flag never proves the credit.
  const fee = metadata?.fee_amount;
  const zeroFee = (typeof fee === "number" || (typeof fee === "string" && fee.trim() !== "")) && Number(fee) === 0;
  if (credits.length === expectedCredits.length && zeroFee) {
    for (const expected of expectedCredits) {
      const credit = credits.map(object).find(item =>
        item?.idempotency_key === creditKey(expected.beneficiary));
      const exactMatch = credit && Number(credit.amount) === expected.amount &&
        credit.currency === route.currency && credit.country === route.country &&
        credit.payee_identifier === expected.payee && credit.payment_method === route.creditMethod &&
        typeof credit.transaction_id === "string" && credit.transaction_id.length > 0;
      let status = exactMatch && typeof credit.status === "string" ? credit.status.toLowerCase() : "";
      if (creditBodies) {
        const separateBody = object(creditBodies.get(String(credit?.transaction_id ?? "")));
        const separateData = object(separateBody?.data);
        const separate = object(separateData?.transaction) ?? separateData;
        const separateMatches = exactMatch && separate && separate.id === credit.transaction_id &&
          separate.transaction_type === "credit" &&
          Number(separate.amount) === expected.amount && separate.currency === route.currency &&
          separate.payee_identifier === expected.payee && separate.payment_method === route.creditMethod &&
          (separate.country === undefined || separate.country === route.country);
        // An aggregate credit status cannot overrule a missing, mismatched,
        // failed or reversed individual credit. GETs never submit another payout.
        const separateStatus = separateMatches && typeof separate.status === "string"
          ? separate.status.toLowerCase() : "";
        status = ["failed", "rejected", "cancelled", "canceled", "reversed", "expired"].includes(status)
          ? status : separateStatus;
      }
      const state: State = ["success", "succeeded", "completed"].includes(status) ? "succeeded"
        : ["failed", "rejected", "cancelled", "canceled", "reversed", "expired"].includes(status) ? "failed" : "pending";
      const ref = exactMatch && typeof credit.transaction_id === "string" ? credit.transaction_id : null;
      creditEvidence.push({ beneficiary: expected.beneficiary, reference: ref, status: exactMatch ? state : "pending" });
    }
    creditReference = creditEvidence.find(item => item.reference)?.reference ?? null;
    creditStatus = creditEvidence.some(item => item.status === "failed") ? "failed"
      : creditEvidence.length === expectedCredits.length && creditEvidence.every(item => item.status === "succeeded") ? "succeeded"
        : "pending";
  }
  // A successful credit alongside a failed debit is contradictory evidence.
  const status: State = debitStatus === "failed" && creditStatus !== "succeeded" ? "failed"
    : debitStatus === "succeeded" && creditStatus === "succeeded" ? "succeeded" : "pending";
  return { status, debitStatus, creditStatus, creditReference, creditEvidence };
}
