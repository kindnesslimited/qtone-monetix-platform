import type { MobileMoneyMethod } from "@workspace/api-zod";
import type { MonetixAdminGiftRoute } from "@workspace/api-zod";
import {
  classifyPlayPawaStatus,
  classifyPlayPawaTransfer,
  playPawaCollectionPayer,
} from "./qtone-playpawa";

type JsonRecord = Record<string, unknown>;
const object = (value: unknown): JsonRecord | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null;
const string = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null;
const amount = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

export function advertisedGiftRoutes(methods: MobileMoneyMethod[]): MonetixAdminGiftRoute[] {
  const markets = new Map<string, MobileMoneyMethod[]>();
  for (const method of methods) {
    if (!/^[A-Z]{2}$/.test(method.country) || !/^[A-Z]{3}$/.test(method.currency)) continue;
    const key = `${method.provider}\u0000${method.country}\u0000${method.currency}`;
    markets.set(key, [...(markets.get(key) ?? []), method]);
  }
  const routes: MonetixAdminGiftRoute[] = [];
  for (const group of markets.values()) {
    const debit = group.filter(method => method.direction === "debit");
    const credit = group.filter(method => method.direction === "credit");
    for (const from of debit) for (const to of credit) {
      routes.push({
        provider: from.provider,
        countryCode: from.country,
        currencyCode: from.currency,
        debitMethod: from.code,
        debitName: from.name,
        creditMethod: to.code,
        creditName: to.name,
      });
    }
  }
  return routes.sort((a, b) =>
    `${a.countryCode}:${a.currencyCode}:${a.provider}:${a.debitMethod}:${a.creditMethod}`.localeCompare(
      `${b.countryCode}:${b.currencyCode}:${b.provider}:${b.debitMethod}:${b.creditMethod}`,
    ));
}

const GIFT_COUNTRY_ROUTES = {
  RW: { currencyCode: "RWF", debitMethod: "mtn_momo_collection", creditMethod: "mtn_momo_disbursement" },
  TZ: { currencyCode: "TZS", debitMethod: "azam_pay_collection", creditMethod: "azam_pay_disbursement" },
} as const;

export type GiftCountry = keyof typeof GIFT_COUNTRY_ROUTES;
export const PLAYPAWA_GIFT_PROVIDER = "PlayPawa (MoPay)";
export const PLAYPAWA_GIFT_TYPE_ID = 1 as const;

const PLAYPAWA_RW_GIFT_ROUTE: MonetixAdminGiftRoute = {
  provider: PLAYPAWA_GIFT_PROVIDER,
  countryCode: "RW",
  currencyCode: "RWF",
  debitMethod: "mopay_collection",
  debitName: "Mobile Money collection",
  creditMethod: "revenue_share_type_1",
  creditName: "Revenue Share transfer",
};

export function isGiftCountry(value: string): value is GiftCountry {
  return value === "RW" || value === "TZ";
}

export function supportedGiftRoutes(methods: MobileMoneyMethod[]): MonetixAdminGiftRoute[] {
  const advertised = advertisedGiftRoutes(methods);
  return (Object.keys(GIFT_COUNTRY_ROUTES) as GiftCountry[]).flatMap(country => {
    const expected = GIFT_COUNTRY_ROUTES[country];
    const route = advertised.find(candidate =>
      candidate.countryCode === country &&
      candidate.currencyCode === expected.currencyCode &&
      candidate.debitMethod === expected.debitMethod &&
      candidate.creditMethod === expected.creditMethod);
    return route ? [route] : [];
  });
}

export function playPawaGiftRoutes(configured: boolean): MonetixAdminGiftRoute[] {
  return configured ? [{ ...PLAYPAWA_RW_GIFT_ROUTE }] : [];
}

export function isGiftRouteAdvertised(
  routes: MonetixAdminGiftRoute[],
  route: Pick<MonetixAdminGiftRoute, "provider" | "countryCode" | "currencyCode" | "debitMethod" | "creditMethod">,
): boolean {
  return routes.some(candidate => candidate.provider === route.provider &&
    candidate.countryCode === route.countryCode && candidate.currencyCode === route.currencyCode &&
    candidate.debitMethod === route.debitMethod && candidate.creditMethod === route.creditMethod);
}

export function normalizeGiftPhone(value: string, country: GiftCountry): string | null {
  if (!/^\+?[\d\s().-]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, "");
  if (country === "RW") {
    if (/^2507\d{8}$/.test(digits)) return digits;
    if (/^07\d{8}$/.test(digits)) return `250${digits.slice(1)}`;
    return null;
  }
  if (/^255[67]\d{8}$/.test(digits)) return digits;
  if (/^0[67]\d{8}$/.test(digits)) return `255${digits.slice(1)}`;
  return null;
}

export function normalizePlayPawaGiftPayer(value: string, country: GiftCountry): string | null {
  const normalized = country === "RW" ? normalizeGiftPhone(value, "RW") : null;
  return normalized && /^2507[89]\d{7}$/.test(normalized) ? normalized : null;
}

export function maskGiftPhone(phone: string): string {
  return `••••${phone.slice(-4)}`;
}

export type GiftEvidenceState = "awaiting_payer" | "processing" | "paid" | "failed" | "review";
export type GiftExpectedEvidence = {
  amount: number;
  countryCode: string;
  currencyCode: string;
  payer: string;
  recipients: Array<{ phone: string; amount: number; idempotencyKey: string }>;
  debitMethod: string;
  creditMethod: string;
};
export type GiftCreditEvidence = {
  status: "pending" | "succeeded" | "failed" | "review";
  reference: string | null;
};

export type PlayPawaGiftExpectedEvidence = {
  collectionId: string;
  amount: number;
  payer: string;
  transferEvidenceComplete?: boolean;
  recipients: Array<{
    transferId: string | null;
    transactionId: string | null;
    phone: string;
    amount: number;
  }>;
};

export type PlayPawaGiftTransferLookup = {
  transferId: string | null;
  transactionId: string | null;
  body: unknown | null;
};

function playPawaReportedFee(body: unknown): number | null | "invalid" {
  const root = object(body);
  const data = object(root?.data);
  const collection = object(data?.collection) ?? object(root?.collection) ?? data;
  const candidates = [
    collection?.feeAmount, collection?.fee_amount, collection?.fee,
    data?.feeAmount, data?.fee_amount, data?.fee,
    root?.feeAmount, root?.fee_amount, root?.fee,
  ];
  const value = candidates.find(candidate => candidate !== undefined && candidate !== null);
  if (value === undefined) return null;
  const parsed = amount(value);
  return parsed === null || parsed < 0 ? "invalid" : parsed;
}

export function classifyPlayPawaGiftEvidence(
  collectionBody: unknown,
  transferLookups: PlayPawaGiftTransferLookup[],
  expected: PlayPawaGiftExpectedEvidence,
): {
  status: GiftEvidenceState;
  providerStatus: string | null;
  debitReference: string | null;
  recipientCredits: GiftCreditEvidence[];
} {
  const collection = classifyPlayPawaStatus(collectionBody, expected.collectionId);
  const collectionPayer = playPawaCollectionPayer(collectionBody)?.replace(/^\+/, "") ?? null;
  const fee = playPawaReportedFee(collectionBody);
  const collectionExact = collection.state === "succeeded" &&
    collection.collectedAmount === expected.amount &&
    collectionPayer === expected.payer &&
    fee !== "invalid" && (fee === null || fee === 0);
  const recipientCredits = expected.recipients.map((recipient, index): GiftCreditEvidence => {
    const lookup = transferLookups[index];
    if (!lookup?.transferId || !lookup.body) return { status: "pending", reference: null };
    const result = classifyPlayPawaTransfer(lookup.body, {
      id: lookup.transferId,
      transactionId: recipient.transactionId,
      phone: recipient.phone,
      amount: recipient.amount,
      typeId: PLAYPAWA_GIFT_TYPE_ID,
      collectionId: expected.collectionId,
    });
    if (result.state !== "succeeded" || !result.providerDisbursementConfirmed) {
      return {
        status: result.state === "failed" ? "failed" : result.state === "review" ? "review" : "pending",
        reference: null,
      };
    }
    return { status: "succeeded", reference: result.providerTransferReference ?? null };
  });
  const transferEvidenceIncomplete = transferLookups.length !== expected.recipients.length ||
    expected.transferEvidenceComplete === false;
  const allCreditsSucceeded = recipientCredits.length > 0 &&
    recipientCredits.every(credit => credit.status === "succeeded" && credit.reference);
  const allCreditsFailed = recipientCredits.length > 0 &&
    recipientCredits.every(credit => credit.status === "failed");
  const anyCreditFailed = recipientCredits.some(credit => credit.status === "failed");
  const anyCreditSucceeded = recipientCredits.some(credit => credit.status === "succeeded");
  const anyCreditNeedsReview = recipientCredits.some(credit => credit.status === "review");

  let status: GiftEvidenceState;
  if (transferEvidenceIncomplete || fee === "invalid" || (typeof fee === "number" && fee > 0)) {
    status = "review";
  } else if (collection.state === "failed") {
    status = allCreditsFailed ? "failed" : "review";
  } else if (collection.state === "pending" && !anyCreditFailed && !anyCreditSucceeded) {
    status = "awaiting_payer";
  } else if (!collectionExact) {
    status = "review";
  } else if (allCreditsSucceeded) {
    status = "paid";
  } else if (anyCreditFailed || anyCreditNeedsReview) {
    status = "review";
  } else {
    status = "processing";
  }

  return {
    status,
    providerStatus: collection.providerStatus,
    debitReference: collection.transactionId,
    recipientCredits,
  };
}

function statusOf(value: unknown): "succeeded" | "failed" | "pending" | null {
  if (typeof value !== "string") return null;
  const status = value.toLowerCase();
  if (["success", "succeeded", "successful", "completed", "settled", "paid"].includes(status)) return "succeeded";
  if (["failed", "rejected", "cancelled", "canceled"].includes(status)) return "failed";
  if (["pending", "initiated", "processing", "queued"].includes(status)) return "pending";
  return null;
}

export function classifyGiftEvidence(
  bodies: unknown[],
  expected: GiftExpectedEvidence,
): {
  status: GiftEvidenceState;
  providerStatus: string | null;
  debitReference: string | null;
  recipientCredits: GiftCreditEvidence[];
} {
  let debitState: "succeeded" | "failed" | "pending" | null = null;
  let debitReference: string | null = null;
  let feeVerified = false;
  let feeCharged = false;
  let providerStatus: string | null = null;
  let debitEvidenceInvalid = false;
  const creditRecords = new Map<string, JsonRecord>();

  for (const body of bodies) {
    const root = object(body);
    const data = object(root?.data);
    const debit = object(data?.debit) ?? object(data?.transaction) ?? data;
    const meta = object(debit?.metadata) ?? object(data?.metadata);
    if (meta && (typeof meta.fee_amount === "number" || typeof meta.fee_amount === "string")) {
      feeVerified ||= Number(meta.fee_amount) === 0;
      feeCharged ||= Number(meta.fee_amount) > 0;
    }
    const debitMatches = debit &&
      amount(debit.amount) === expected.amount &&
      debit.currency === expected.currencyCode &&
      debit.country === expected.countryCode &&
      debit.payer_identifier === expected.payer &&
      debit.payment_method === expected.debitMethod;
    const observedDebitStatus = statusOf(debit?.status) ?? statusOf(data?.status) ?? statusOf(root?.status);
    if (debitMatches && observedDebitStatus) {
      if (debitState && debitState !== observedDebitStatus) debitEvidenceInvalid = true;
      debitState = observedDebitStatus;
      debitReference = string(debit?.transaction_id) ?? string(debit?.id) ??
        string(data?.transaction_id) ?? debitReference;
    }
    providerStatus = string(data?.settlement_status) ?? string(root?.settlement_status) ??
      string(debit?.status) ?? providerStatus;

    const possibleCredits = Array.isArray(meta?.credits) ? meta.credits
      : Array.isArray(data?.credits) ? data.credits : [];
    for (const rawCredit of possibleCredits) {
      const credit = object(rawCredit);
      if (!credit) {
        debitEvidenceInvalid = true;
        continue;
      }
      const reference = string(credit.transaction_id) ?? string(credit.id);
      const key = string(credit.idempotency_key) ?? reference ??
        `${credit.payee_identifier}:${credit.amount}:${credit.payment_method}:${credit.status}`;
      const previous = creditRecords.get(key);
      if (!previous || (statusOf(credit.status) && !statusOf(previous.status))) creditRecords.set(key, credit);
      else if (previous && statusOf(credit.status) && statusOf(previous.status) &&
          statusOf(credit.status) !== statusOf(previous.status)) debitEvidenceInvalid = true;
      if (previous) {
        const previousReference = string(previous.transaction_id) ?? string(previous.id);
        if (reference && previousReference && reference !== previousReference) debitEvidenceInvalid = true;
      }
    }
  }

  const matchedCreditIndexes = new Set<number>();
  const recipientCredits = expected.recipients.map((recipient): GiftCreditEvidence => {
    const records = [...creditRecords.values()];
    const keyMatches = records.map((credit, index) => ({ credit, index }))
      .filter(({ credit }) => credit.idempotency_key === recipient.idempotencyKey);
    const candidates = keyMatches.length ? keyMatches
      : records.map((credit, index) => ({ credit, index })).filter(({ credit }) =>
          credit.idempotency_key == null &&
          credit.amount !== undefined &&
          amount(credit.amount) === recipient.amount &&
          credit.currency === expected.currencyCode &&
          credit.country === expected.countryCode &&
          credit.payee_identifier === recipient.phone &&
          credit.payment_method === expected.creditMethod);
    if (candidates.length !== 1) {
      if (candidates.length > 1 || keyMatches.length > 0) debitEvidenceInvalid = true;
      return { status: "pending", reference: null };
    }
    const candidate = candidates[0]!;
    if (matchedCreditIndexes.has(candidate.index)) {
      debitEvidenceInvalid = true;
      return { status: "review", reference: null };
    }
    matchedCreditIndexes.add(candidate.index);
    const credit = candidate.credit;
    const exact = amount(credit.amount) === recipient.amount &&
      credit.currency === expected.currencyCode &&
      credit.country === expected.countryCode &&
      credit.payee_identifier === recipient.phone &&
      credit.payment_method === expected.creditMethod;
    const state = statusOf(credit.status);
    const reference = string(credit.transaction_id) ?? string(credit.id);
    if (!exact || (credit.idempotency_key != null && credit.idempotency_key !== recipient.idempotencyKey)) {
      debitEvidenceInvalid = true;
      return { status: "review", reference: null };
    }
    if (state === "failed") return { status: "failed", reference };
    if (state === "succeeded" && reference) return { status: "succeeded", reference };
    if (state === "succeeded") {
      debitEvidenceInvalid = true;
      return { status: "review", reference: null };
    }
    return { status: "pending", reference };
  });
  if (matchedCreditIndexes.size !== creditRecords.size) debitEvidenceInvalid = true;

  const creditsSucceeded = recipientCredits.length > 0 &&
    recipientCredits.every(credit => credit.status === "succeeded" && credit.reference);
  const anyCreditsFailed = recipientCredits.some(credit => credit.status === "failed");
  let status: GiftEvidenceState;
  if (feeCharged || debitEvidenceInvalid || recipientCredits.some(credit => credit.status === "review")) status = "review";
  else if (debitState === "failed" && recipientCredits.every(credit => credit.status === "failed")) status = "failed";
  else if (debitState === "failed") status = "review";
  else if (debitState !== "succeeded" && recipientCredits.some(credit => credit.status === "succeeded" || credit.status === "failed")) status = "review";
  else if (debitState === "succeeded" && creditsSucceeded && feeVerified && debitReference) {
    status = "paid";
  } else if (debitState === "succeeded" && anyCreditsFailed) status = "review";
  else if (debitState === "succeeded") status = "processing";
  else if (debitState === "pending" || !debitState) status = "awaiting_payer";
  else status = "review";

  return { status, providerStatus, debitReference, recipientCredits };
}
