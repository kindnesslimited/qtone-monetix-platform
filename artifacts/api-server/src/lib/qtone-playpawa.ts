import { logger } from "./logger";

const API_BASE = "https://payments.playpawa.com/api/v1.1/payments/collections";
export const PLAYPAWA_COLLECTION_TRANSFER_URL = "https://payments.playpawa.com/api/v1.1/payments/collectionTransfers";
const PLAYPAWA_ACCOUNT_INFO_URL = "https://payments.playpawa.com/api/v1.1/payments/accounts";

type JsonRecord = Record<string, unknown>;
export type PlayPawaPaymentState = "pending" | "succeeded" | "failed" | "review";

export class PlayPawaRequestError extends Error {
  readonly statusCode: number | null;
  readonly providerBody: unknown;
  readonly collectionId: string | null;
  readonly collectionReference: string | null;
  readonly transfers: PlayPawaTransferEvidence[];
  readonly payeeAuthorizationBlocked: boolean;
  constructor(statusCode: number | null, providerBody: unknown = null, location: string | null = null) {
    super("PlayPawa collection could not be confirmed.");
    this.name = "PlayPawaRequestError";
    this.statusCode = statusCode;
    this.providerBody = providerBody;
    Object.defineProperty(this, "providerBody", { enumerable: false });
    this.collectionId = playPawaCollectionReference(providerBody, location);
    this.collectionReference = safeString(getPath(providerBody, ["collection", "transactionId"]) ??
      getPath(providerBody, ["data", "collection", "transactionId"]), 120);
    this.transfers = playPawaTransferEvidence(providerBody);
    this.payeeAuthorizationBlocked = playPawaPayeeAuthorizationBlocked(providerBody);
  }
}

export function playPawaPayeeAuthorizationBlocked(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const record = body as JsonRecord;
  const text = [record.responseText, record.message, record.error]
    .filter((value): value is string => typeof value === "string").join(" ");
  return /payees?\s+numbers?\s+is\s+not\s+allowed\s+to\s+receive\s+partner\s+revenue\s+share/i.test(text);
}

export class PlayPawaAccountInfoError extends Error {
  readonly statusCode: number | null;
  constructor(statusCode: number | null) {
    super("PlayPawa account details could not be verified.");
    this.name = "PlayPawaAccountInfoError";
    this.statusCode = statusCode;
  }
}

function record(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength = 180): string | null {
  return typeof value === "string" && value.trim() && value.length <= maxLength
    ? value.trim()
    : null;
}

function safeAmount(value: unknown): number | null {
  const amount = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim()
      ? Number(value)
      : Number.NaN;
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

function getPath(root: unknown, path: string[]): unknown {
  let current: unknown = root;
  for (const key of path) {
    if (!record(current)) return undefined;
    current = current[key];
  }
  return current;
}

function numericCollectionId(value: unknown): string | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  }
  return typeof value === "string" && /^[1-9]\d{0,14}$/.test(value.trim())
    ? value.trim() : null;
}

export function normalizePlayPawaMtnPhone(value: string): string | null {
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  if (/^07[89]\d{7}$/.test(digits)) return `250${digits.slice(1)}`;
  return /^2507[89]\d{7}$/.test(digits) ? digits : null;
}

export function requiresMtnAirtimeAccountVerification(input: {
  verticalId: string;
  serviceName: string;
  productName?: string | null;
  providerName?: string | null;
  recipientPhone: string;
}): boolean {
  const description = [input.verticalId, input.serviceName, input.productName, input.providerName]
    .filter((part): part is string => typeof part === "string")
    .join(" ")
    .toLowerCase()
    .replace(/[_-]+/g, " ");
  if (!/\b(airtime|top\s*up|recharge|voice|data|bundle|internet)\b/.test(description)) return false;
  if (/\b(airtel|tigo)\b/.test(description)) return false;
  return /\bmtn\b/.test(description) || normalizePlayPawaMtnPhone(input.recipientPhone) !== null;
}

export type PlayPawaAccountBasicInfo = {
  phoneNumber: string;
  givenName: string;
  familyName: string;
  registeredName: string;
};

export function parsePlayPawaAccountBasicInfo(
  body: unknown,
  expectedPhone: string,
): PlayPawaAccountBasicInfo {
  const expected = normalizePlayPawaMtnPhone(expectedPhone);
  const candidate = record(getPath(body, ["data"])) ? getPath(body, ["data"]) : body;
  const phoneNumber = safeString(getPath(candidate, ["phoneNumber"]), 24);
  const normalizedPhone = phoneNumber ? normalizePlayPawaMtnPhone(phoneNumber) : null;
  const givenName = safeString(getPath(candidate, ["givenName"]), 100) ?? "";
  const familyName = safeString(getPath(candidate, ["familyName"]), 100) ?? "";
  const registeredName = [givenName, familyName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  if (!expected || !normalizedPhone || normalizedPhone !== expected || !registeredName) {
    throw new PlayPawaAccountInfoError(null);
  }
  return { phoneNumber: normalizedPhone, givenName, familyName, registeredName };
}

export function playPawaCollectionReference(body: unknown, location: string | null): string | null {
  // The live status endpoint resolves a numeric database ID, not the MC payment reference.
  const ids = [
    getPath(body, ["id"]), getPath(body, ["data", "id"]),
    getPath(body, ["collection", "id"]), getPath(body, ["data", "collection", "id"]),
    getPath(body, ["payment", "id"]), body,
  ];
  for (const value of ids) {
    const id = numericCollectionId(value);
    if (id) return id;
  }
  if (location) {
    try {
      const url = new URL(location, `${API_BASE}/`);
      if (url.origin === new URL(API_BASE).origin &&
        url.pathname.startsWith(`${new URL(API_BASE).pathname}/`)) {
        const id = numericCollectionId(url.pathname.slice(new URL(API_BASE).pathname.length + 1));
        if (id) return id;
      }
    } catch {
      // Preserve an ambiguous attempt without repeating the charge.
    }
  }
  // Retain legacy references for support; do not mistake them for numeric IDs.
  const candidates = [
    getPath(body, ["transactionId"]),
    getPath(body, ["data", "transactionId"]),
    getPath(body, ["data", "collection", "transactionId"]),
    getPath(body, ["collection", "transactionId"]),
    getPath(body, ["payment", "transactionId"]),
  ];
  for (const candidate of candidates) {
    const id = safeString(candidate, 120);
    if (id && /^[A-Za-z0-9_-]{2,120}$/.test(id)) return id;
  }
  return null;
}

export function playPawaStatusName(body: unknown): string | null {
  const paths = [
    ["status", "name"],
    ["data", "status", "name"],
    ["collection", "status", "name"],
    ["data", "collection", "status", "name"],
    ["status"],
    ["data", "status"],
  ];
  for (const path of paths) {
    const value = safeString(getPath(body, path), 80);
    if (value) return value.toUpperCase();
  }
  return null;
}

export function classifyPlayPawaStatus(body: unknown, expectedTransactionId: string): {
  state: PlayPawaPaymentState;
  transactionId: string | null;
  providerStatus: string | null;
  collectedAmount: number | null;
} {
  const reference = playPawaCollectionReference(body, null);
  const reportedReference = getPath(body, ["transactionId"]) ?? getPath(body, ["data", "transactionId"]) ??
    getPath(body, ["collection", "transactionId"]) ?? getPath(body, ["data", "collection", "transactionId"]);
  const transactionId = safeString(reportedReference, 120) ?? reference;
  const providerStatus = playPawaStatusName(body);
  const normalizedStatus = providerStatus?.replace(/[\s-]+/g, "_");
  const dataAmount = getPath(body, ["amount"]) ?? getPath(body, ["data", "amount"]) ??
    getPath(body, ["collection", "amount"]) ?? getPath(body, ["data", "collection", "amount"]);
  const collectedAmount = safeAmount(dataAmount);

  if (!reference || (reference !== expectedTransactionId && transactionId !== expectedTransactionId)) {
    return { state: "review", transactionId, providerStatus, collectedAmount };
  }
  if (!providerStatus) {
    return { state: "review", transactionId, providerStatus, collectedAmount };
  }
  if (["SUCCESS", "SUCCEEDED", "SUCCESSFUL", "COMPLETED", "PAID", "PAYMENT_SUCCESS", "PAYMENT_SUCCEEDED", "PAYMENT_SUCCESSFUL"].includes(normalizedStatus ?? "")) {
    return { state: "succeeded", transactionId, providerStatus, collectedAmount };
  }
  if (["FAILED", "REJECTED", "DECLINED", "CANCELLED", "CANCELED", "PAYMENT_FAILED", "COLLECTION_FAILED"].includes(normalizedStatus ?? "")) {
    return { state: "failed", transactionId, providerStatus, collectedAmount };
  }
  if (["PENDING", "PROCESSING", "INITIATED", "ACCEPTED", "PAYMENT_PENDING"].includes(normalizedStatus ?? "")) {
    return { state: "pending", transactionId, providerStatus, collectedAmount };
  }
  return { state: "review", transactionId, providerStatus, collectedAmount };
}

function credentials(): { apiUser: string; apiSecret: string } {
  const apiUser = process.env.QTONE_PLAYPAWA_API_USER;
  const apiSecret = process.env.QTONE_PLAYPAWA_API_SECRET;
  if (!apiUser || !apiSecret) throw new PlayPawaRequestError(null);
  return { apiUser, apiSecret };
}

export function playPawaConfigured(): boolean {
  return Boolean(process.env.QTONE_PLAYPAWA_API_USER && process.env.QTONE_PLAYPAWA_API_SECRET);
}

export async function getPlayPawaAccountBasicInfo(phoneNumber: string): Promise<PlayPawaAccountBasicInfo> {
  const normalizedPhone = normalizePlayPawaMtnPhone(phoneNumber);
  if (!normalizedPhone) throw new PlayPawaAccountInfoError(400);
  const auth = credentials();
  let response: Response;
  try {
    response = await fetch(`${PLAYPAWA_ACCOUNT_INFO_URL}/${encodeURIComponent(normalizedPhone)}`, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
      headers: {
        "X-API-User": auth.apiUser,
        "X-API-Secret": auth.apiSecret,
        Accept: "application/json",
      },
    });
  } catch {
    throw new PlayPawaAccountInfoError(null);
  }
  if (!response.ok) throw new PlayPawaAccountInfoError(response.status);
  try {
    return parsePlayPawaAccountBasicInfo(await readJson(response), normalizedPhone);
  } catch {
    throw new PlayPawaAccountInfoError(response.status);
  }
}

export type PlayPawaTransferEvidence = {
  id: string | null;
  transactionId: string | null;
  mobileMoneyTransactionId?: string | null;
  providerTransferReference?: string | null;
  state: PlayPawaPaymentState;
  providerStatus: string | null;
  expectedPhone?: string;
  expectedAmount?: number;
  expectedTypeId?: 1 | 2;
  expectedBeneficiary?: string;
  recipientWalletConfirmed?: boolean;
  providerDisbursementConfirmed?: boolean;
  recordedAt?: string;
  confirmedAt?: string | null;
};
export type PlayPawaTransferRequest = {
  phoneNumber: string;
  typeId: 1 | 2;
  amount: number;
  message: string;
};
export type PlayPawaCombinedEvidence = {
  submissionBody?: unknown;
  collectionReference?: string | null;
  expectedPhone?: string;
  expectedAmount?: number;
  expectedTransfers?: Array<{ phone: string; amount: number; typeId: 1 | 2; beneficiary?: string }>;
  transfers: PlayPawaTransferEvidence[];
};

export function playPawaCombinedRequest(input: {
  phoneNumber: string; amount: number; message: string; payee?: string; transfers?: PlayPawaTransferRequest[];
}) {
  const transfers = input.transfers ?? (input.payee ? [{
    phoneNumber: input.payee, typeId: 1 as const, amount: input.amount, message: input.message,
  }] : []);
  if (!/^2507[89]\d{7}$/.test(input.phoneNumber) ||
      !Number.isSafeInteger(input.amount) || input.amount < 1 || !input.message || input.message.length > 120 ||
      transfers.length < 1 || transfers.length > 20 ||
      transfers.reduce((sum, item) => sum + item.amount, 0) !== input.amount ||
      transfers.some(item => !/^2507\d{8}$/.test(item.phoneNumber) ||
        !Number.isSafeInteger(item.amount) || item.amount < 1 || ![1, 2].includes(item.typeId) ||
        !item.message || item.message.length > 120)) {
    throw new PlayPawaRequestError(400);
  }
  return {
    collection: { phoneNumber: input.phoneNumber, amount: input.amount, message: input.message },
    transfers,
  };
}

export function playPawaTransferEvidence(body: unknown): PlayPawaTransferEvidence[] {
  const transfers = getPath(body, ["transfers"]) ?? getPath(body, ["data", "transfers"]);
  if (!Array.isArray(transfers)) return [];
  return transfers.map(value => ({
    id: numericCollectionId(getPath(value, ["id"])),
    transactionId: safeString(getPath(value, ["transactionId"]), 120),
    providerTransferReference: safeString(getPath(value, ["financialReferenceId"]), 120),
    state: "pending" as const,
    providerStatus: playPawaStatusName(value),
  }));
}

export function classifyPlayPawaTransfer(body: unknown, expected: {
  id: string; transactionId: string | null; phone: string; amount: number; typeId?: 1 | 2;
  collectionId?: string | null;
}): PlayPawaTransferEvidence {
  const result = classifyPlayPawaStatus(body, expected.id);
  const phone = getPath(body, ["payee", "payeeNumber"]) ?? getPath(body, ["data", "payee", "payeeNumber"]);
  const typeId = getPath(body, ["type", "id"]) ?? getPath(body, ["data", "type", "id"]);
  const expectedTypeId = expected.typeId ?? 1;
  const parent = getPath(body, ["collection", "id"]) ?? getPath(body, ["data", "collection", "id"]) ??
    getPath(body, ["collectionId"]) ?? getPath(body, ["data", "collectionId"]);
  const mismatch = result.collectedAmount !== expected.amount ||
    String(phone ?? "").replace(/^\+/, "") !== expected.phone || Number(typeId) !== expectedTypeId ||
    (expected.transactionId !== null && result.transactionId !== expected.transactionId) ||
     (expected.collectionId != null && (
       parent != null ? String(parent) !== expected.collectionId : expected.transactionId === null
     ));
  const state = mismatch ? "review" as const : result.state;
   // MoPay's financialReferenceId is not a wallet network reference.
   // Live recipient-confirmed transfers can have transferAccountId=0 and no
   // parent field. Bind their separate GET to the original ID + transaction
   // reference, recipient, amount and type; never claim independent wallet proof.
  const providerReference = safeString(getPath(body, ["transactionId"]) ??
    getPath(body, ["data", "transactionId"]), 120);
  const providerFinancialReference = safeString(getPath(body, ["financialReferenceId"]) ??
    getPath(body, ["data", "financialReferenceId"]), 120);
  return { id: expected.id, transactionId: result.transactionId, providerStatus: result.providerStatus,
    state, mobileMoneyTransactionId: null,
    providerTransferReference: providerFinancialReference,
     providerDisbursementConfirmed: state === "succeeded" &&
      !!providerReference?.trim() && !!providerFinancialReference?.trim() };
}

export function playPawaCollectionPayer(body: unknown): string | null {
  const collection = getPath(body, ["collection"]) ?? getPath(body, ["data", "collection"]) ??
    getPath(body, ["data"]) ?? body;
  return safeString(getPath(collection, ["payer", "paymentNumber"]), 24)?.replace(/^\+/, "") ?? null;
}

export async function requestPlayPawaCollectionTransfer(input: {
  phoneNumber: string; amount: number; message: string; payee?: string; transfers?: PlayPawaTransferRequest[];
}) {
  return submitPlayPawaCombined(playPawaCombinedRequest(input));
}

export type PlayPawaCombinedPayload = {
  collection: { phoneNumber: string; amount: number; message: string };
  transfers: PlayPawaTransferRequest[];
};

export function playPawaRejectedBeforeCollection(error: unknown): error is PlayPawaRequestError {
  if (!(error instanceof PlayPawaRequestError) ||
      ![400, 401, 403, 404, 405, 422].includes(error.statusCode ?? -1)) return false;
  // Any provider identifiers or transfer entries make the outcome ambiguous;
  // never retry a potentially accepted collection through a second provider.
  return !error.collectionId && !error.collectionReference && error.transfers.length === 0;
}

/** Internal caller must freeze and reserve the approved payload before submission. */
export async function submitPlayPawaCombined(payload: PlayPawaCombinedPayload) {
  const auth = credentials();
  const total = payload.transfers.reduce((sum, row) => sum + row.amount, 0);
  if (!/^2507[89]\d{7}$/.test(payload.collection.phoneNumber) ||
      !Number.isSafeInteger(payload.collection.amount) || payload.collection.amount < 1 ||
      total !== payload.collection.amount || payload.transfers.length < 1 || payload.transfers.length > 20 ||
      !payload.collection.message || payload.collection.message.length > 120 ||
      payload.transfers.some(row => !/^2507\d{8}$/.test(row.phoneNumber) ||
         !Number.isSafeInteger(row.amount) || row.amount < 1 || ![1, 2].includes(row.typeId) ||
        !row.message || row.message.length > 120)) {
    throw new PlayPawaRequestError(400);
  }
  let response: Response;
  try {
    response = await fetch(PLAYPAWA_COLLECTION_TRANSFER_URL, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: { "X-API-User": auth.apiUser, "X-API-Secret": auth.apiSecret,
        "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    });
  } catch { throw new PlayPawaRequestError(null); }
  const body = await readJson(response);
  if (![200, 201, 202].includes(response.status)) {
    throw new PlayPawaRequestError(response.status, body, response.headers.get("location"));
  }
  return { transactionId: playPawaCollectionReference(body, response.headers.get("location")),
    collectionReference: safeString(getPath(body, ["collection", "transactionId"]) ??
      getPath(body, ["data", "collection", "transactionId"]) ?? getPath(body, ["transactionId"]), 120),
    providerStatus: playPawaStatusName(body), transfers: playPawaTransferEvidence(body), body };
}

export async function getPlayPawaTransferStatus(id: string): Promise<unknown> {
  if (!numericCollectionId(id)) throw new PlayPawaRequestError(400);
  const auth = credentials();
  let response: Response;
  try {
    response = await fetch(`https://payments.playpawa.com/api/v1.1/payments/transfers/${encodeURIComponent(id)}`, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(12_000),
      headers: { "X-API-User": auth.apiUser, "X-API-Secret": auth.apiSecret, Accept: "application/json" },
    });
  } catch { throw new PlayPawaRequestError(null); }
  if (!response.ok) throw new PlayPawaRequestError(response.status);
  return readJson(response);
}

export function parsePlayPawaResponseBody(text: string): unknown {
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // Some accepted requests return the numeric collection ID as plain text.
    return numericCollectionId(text) ?? { responseText: text.slice(0, 4096), truncated: text.length > 4096 };
  }
}

async function readJson(response: Response): Promise<unknown> {
  return parsePlayPawaResponseBody(await response.text());
}

export async function requestPlayPawaCollection(input: {
  phoneNumber: string;
  amount: number;
  message: string;
}): Promise<{ transactionId: string | null; providerStatus: string | null }> {
  const auth = credentials();
  let response: Response;
  try {
    response = await fetch(API_BASE, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      headers: {
        "X-API-User": auth.apiUser,
        "X-API-Secret": auth.apiSecret,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(input),
    });
  } catch {
    throw new PlayPawaRequestError(null);
  }
  const body = await readJson(response);
  if (![200, 201, 202].includes(response.status)) {
    throw new PlayPawaRequestError(response.status);
  }
  const transactionId = playPawaCollectionReference(body, response.headers.get("location"));
  if (!transactionId || !numericCollectionId(transactionId)) {
    logger.warn({
      provider: "playpawa",
      statusCode: response.status,
      numericCollectionIdPresent: false,
      paymentReferencePresent: Boolean(transactionId),
    }, "Collection response has no numeric status-lookup ID; manual reconciliation is required. Do not retry the charge.");
  }
  return {
    transactionId,
    providerStatus: playPawaStatusName(body),
  };
}

export async function getPlayPawaCollectionStatus(
  transactionId: string,
): Promise<unknown> {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(transactionId)) {
    throw new PlayPawaRequestError(400);
  }
  const auth = credentials();
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/${encodeURIComponent(transactionId)}`, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
      headers: {
        "X-API-User": auth.apiUser,
        "X-API-Secret": auth.apiSecret,
        Accept: "application/json",
      },
    });
  } catch {
    throw new PlayPawaRequestError(null);
  }
  const body = await readJson(response);
  if (!response.ok) throw new PlayPawaRequestError(response.status);
  return body;
}
