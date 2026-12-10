type JsonRecord = Record<string, unknown>;
import { readEfasheEbmInvoice, type EfasheEbmInvoice } from "./qtone-electricity-invoice";
import { isSafeUtilityExtraInfoKey, isStarTimesService } from "./qtone-utility-rules";

export type EfasheAmountOption = {
  amount: number;
  currency: string;
  name?: string;
  bundleId?: string;
  category?: string;
  duration?: string;
  description?: string;
  extraInfoKey?: string;
};

export type EfasheVertical = {
  id: string;
  name: string;
  status: string;
};

export type EfasheValidation = {
  pdtId: string;
  pdtName: string;
  svcProviderName: string;
  verticalId: string;
  customerAccountNumber: string;
  customerAccountName: string;
  vendUnitId: "fixed" | "flexible";
  vendMin: number;
  vendMax: number;
  selectAmount: EfasheAmountOption[];
  stockStale: boolean;
  localStockMgt: boolean;
  stockedPdts: number;
  trxResult: string;
  trxId: string;
  availTrxBalance: number;
  deliveryMethods: Array<{ id: string; name: string }>;
};

export type EfasheVendStatus = {
  ebmInvoice: EfasheEbmInvoice | null;
  trxId: string;
  trxStatusId: "successful" | "failed" | "initiated" | "pending" | "timedout";
  customerAccountName: string;
  pdtName: string;
  amount: number;
  currency: string;
  spVendInfo: {
    receiptNo: string;
    voucher: string;
    units: string;
    unitsWorth: number;
  };
};

export class EfasheUnavailableError extends Error {
  readonly statusCode: number | null;
  constructor(statusCode: number | null = null) {
    super("The service supplier is temporarily unavailable.");
    this.name = "EfasheUnavailableError";
    this.statusCode = statusCode;
  }
}

let cachedToken: { value: string; expiresAt: number; config: string } | undefined;
let authPromise: Promise<string> | undefined;

function record(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  const parsed = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim()
      ? Number(value)
      : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function safeString(value: unknown, maxLength = 240): string {
  return typeof value === "string" ? value.slice(0, maxLength) : "";
}

function apiBase(): string {
  return "https://sb-api.efashe.com/rw/v2";
}

async function parseJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new EfasheUnavailableError();
  }
}

async function authenticate(): Promise<string> {
  const apiKey = process.env.EFASHE_QA_API_KEY;
  const apiSecret = process.env.EFASHE_QA_API_SECRET;
  if (!apiKey || !apiSecret) throw new EfasheUnavailableError();
  const config = `${apiKey}:${apiSecret}`;
  if (cachedToken?.config === config && cachedToken.expiresAt > Date.now() + 30_000) {
    return cachedToken.value;
  }
  if (authPromise) return authPromise;

  authPromise = (async () => {
    let response: Response;
    try {
      response = await fetch(`${apiBase()}/auth`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ api_key: apiKey, api_secret: apiSecret }),
      });
    } catch {
      throw new EfasheUnavailableError();
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new EfasheUnavailableError();
    }
    const body = await parseJson(response);
    const data = record(body) && record(body.data) ? body.data : null;
    const token = data && safeString(data.accessToken, 4000);
    if (!token) throw new EfasheUnavailableError();
    const expiryText = data && safeString(data.accessTokenExpiresAt, 100);
    const parsedExpiry = Date.parse(expiryText);
    const expiresAt = Number.isFinite(parsedExpiry) ? parsedExpiry : Date.now() + 4 * 60_000;
    cachedToken = { value: token, expiresAt, config };
    return token;
  })();
  try {
    return await authPromise;
  } finally {
    authPromise = undefined;
  }
}

async function request(path: string, method: "GET" | "POST", body?: unknown): Promise<unknown> {
  const token = await authenticate();
  let response: Response;
  try {
    response = await fetch(new URL(path, `${apiBase()}/`), {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(18_000),
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new EfasheUnavailableError();
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new EfasheUnavailableError(response.status);
  }
  return parseJson(response);
}

export function parseEfasheVerticals(body: unknown): EfasheVertical[] {
  if (!record(body) || !Array.isArray(body.data)) throw new EfasheUnavailableError();
  return body.data.flatMap((item): EfasheVertical[] => {
    if (!record(item)) return [];
    const id = safeString(item.id, 80);
    const name = safeString(item.name, 160);
    const status = safeString(item.status, 40).toLowerCase();
    return id && name && status === "active" ? [{ id, name, status }] : [];
  });
}

export async function getEfasheActiveRwandaServices(): Promise<EfasheVertical[]> {
  return parseEfasheVerticals(await request("verticals", "GET"));
}

export function parseEfasheValidation(body: unknown): EfasheValidation {
  if (!record(body) || !record(body.data)) throw new EfasheUnavailableError();
  const data = body.data;
  const vendUnitId = data.vendUnitId === "fixed" || data.vendUnitId === "flexible"
    ? data.vendUnitId
    : null;
  const vendMin = finiteNumber(data.vendMin);
  const vendMax = finiteNumber(data.vendMax);
  const availableBalance = finiteNumber(data.availTrxBalance);
  type ListedAmount = EfasheAmountOption;
  const isStarTimes = isStarTimesService(data.verticalId as string, data.pdtName as string, data.svcProviderName as string);
  const selectAmounts: ListedAmount[] = Array.isArray(data.selectAmount)
    ? data.selectAmount.flatMap((option) => {
      if (!record(option)) return [];
      const amount = finiteNumber(option.amount);
      const currency = safeString(option.currency, 3).toUpperCase();
      const bundleId = safeString(option.bundleId, 100);
      const name = safeString(option.name, 120);
      const duration = safeString(option.duration, 80);
      const category = safeString(option.category, 80);
      const description = safeString(option.description, 300);
      const suppliedKey = safeString(option.extraInfoKey, 64) || (bundleId ? safeString(data.stockExtraInfoKey, 64) : "");
      const extraInfoKey = isSafeUtilityExtraInfoKey(suppliedKey) ? suppliedKey : "";
      return amount !== null && amount > 0 && currency === "RWF"
        ? [{ amount, currency, ...(name ? { name } : {}), ...(bundleId ? { bundleId } : {}),
          ...(category ? { category } : {}), ...(duration ? { duration } : {}),
          ...(description ? { description } : {}), ...(extraInfoKey ? { extraInfoKey } : {}) }]
        : [];
    })
    : [];
  const stockAmounts: ListedAmount[] = [];
  const suppliedStockExtraInfoKey = safeString(data.stockExtraInfoKey, 64);
  const extraInfoKey = isSafeUtilityExtraInfoKey(suppliedStockExtraInfoKey) ? suppliedStockExtraInfoKey : "";
  function readStock(items: unknown, category = "", duration = "", depth = 0) {
    if (!Array.isArray(items) || depth > 8) return;
    for (const item of items.slice(0, 1000)) {
      if (!record(item) || (item.statusId && item.statusId !== "active")) continue;
      if (item.kind === "ers_bundle_group") {
        readStock(item.items,
          item.levelName === "package" ? safeString(item.label, 80) : category,
          item.levelName === "duration" ? safeString(item.label, 80) : duration,
          depth + 1);
        continue;
      }
      if (item.kind === "ers_bundle") {
        const amount = finiteNumber(item.price);
        const bundleId = safeString(item.id, 100);
        const name = safeString(item.label, 120);
        const itemKey = safeString(item.extraInfoKey, 64) || extraInfoKey;
        if (amount === null || !Number.isSafeInteger(amount) || amount <= 0 ||
          !bundleId || !name || item.currency !== "RWF" ||
          !(isStarTimes ? isSafeUtilityExtraInfoKey(itemKey) : itemKey === "bundle_id")) continue;
        stockAmounts.push({ amount, currency: "RWF", name, bundleId, extraInfoKey: itemKey,
          category, duration, description: safeString(item.description, 300) });
        continue;
      }
      const amount = finiteNumber(item.worth);
      const name = safeString(item.skuName, 120).trim();
      const skuId = isStarTimes ? safeString(item.skuId, 100) : "";
      const itemKey = safeString(item.extraInfoKey, 64) || extraInfoKey;
      if (isStarTimes && amount !== null && Number.isSafeInteger(amount) && amount > 0 &&
        skuId && name && isSafeUtilityExtraInfoKey(itemKey) &&
        (!item.currency || safeString(item.currency, 3).toUpperCase() === "RWF")) {
        stockAmounts.push({ amount, currency: "RWF", name, bundleId: skuId, extraInfoKey: itemKey,
          category: safeString(item.category, 80), duration: safeString(item.duration, 80),
          description: safeString(item.description, 300) });
      } else if (amount !== null && amount > 0) {
        stockAmounts.push({ amount, currency: "RWF", ...(name ? { name } : {}) });
      }
    }
  }
  readStock(data.stock);
  const amountOptionMap = new Map<string, ListedAmount>();
  for (const option of selectAmounts) {
    const key = option.bundleId ? `bundle:${option.bundleId}` : `${option.currency}:${option.amount}`;
    amountOptionMap.set(key, option);
  }
  for (const option of stockAmounts) {
    const key = option.bundleId ? `bundle:${option.bundleId}` : `${option.currency}:${option.amount}`;
    if (!amountOptionMap.has(key) || option.name) amountOptionMap.set(key, option);
  }
  const amountOptions = Array.from(amountOptionMap.values());
  const deliveryMethods = Array.isArray(data.deliveryMethods)
    ? data.deliveryMethods.flatMap((method) => {
      if (!record(method)) return [];
      const id = safeString(method.id, 80);
      const name = safeString(method.name, 100);
      return id ? [{ id, name }] : [];
    })
    : [];
  const trxId = safeString(data.trxId, 150);
  const pdtId = safeString(data.pdtId, 100);
  const pdtName = safeString(data.pdtName, 160);
  const verticalId = safeString(data.verticalId, 80);
  if (
    !vendUnitId ||
    vendMin === null ||
    vendMax === null ||
    vendMin < 0 ||
    vendMax < vendMin ||
    availableBalance === null ||
    !trxId ||
    !pdtId ||
    !pdtName ||
    !verticalId
  ) {
    throw new EfasheUnavailableError();
  }
  return {
    pdtId,
    pdtName,
    svcProviderName: safeString(data.svcProviderName, 160),
    verticalId,
    customerAccountNumber: safeString(data.customerAccountNumber, 100),
    customerAccountName: safeString(data.customerAccountName, 160).trim()
      || safeString(data.accountName, 160).trim(),
    vendUnitId,
    vendMin,
    vendMax,
    selectAmount: amountOptions,
    stockStale: data.stockStale === true,
    localStockMgt: data.localStockMgt === true,
    stockedPdts: finiteNumber(data.stockedPdts) ?? 0,
    trxResult: safeString(data.trxResult, 80),
    trxId,
    availTrxBalance: availableBalance,
    deliveryMethods,
  };
}

export async function validateEfasheVend(
  verticalId: string,
  customerAccountNumber: string,
): Promise<EfasheValidation> {
  return parseEfasheValidation(await request("vend/validate", "POST", {
    verticalId,
    customerAccountNumber,
  }));
}

type EfasheVendInput = {
  trxId: string;
  verticalId: string;
  customerAccountNumber: string;
  amount: number;
  deliveryMethodId: string;
  deliverTo: string;
  extraInfo?: Record<string, string>;
};

export function efasheVendPayload(input: EfasheVendInput) {
  return {
    trxId: input.trxId,
    verticalId: input.verticalId,
    customerAccountNumber: input.customerAccountNumber,
    amount: input.amount,
    deliveryMethodId: input.deliveryMethodId,
    deliverTo: input.deliverTo,
    callBack: "",
    ...(input.extraInfo ? { extraInfo: input.extraInfo } : {}),
  };
}

export async function executeEfasheVend(input: EfasheVendInput): Promise<{ pollEndpoint: string; retryAfterSecs: number }> {
  const body = await request("vend/execute", "POST", efasheVendPayload(input));
  const data = record(body) && record(body.data) ? body.data : null;
  const pollEndpoint = data && safeString(data.pollEndpoint, 300);
  const retryAfterSecs = data ? finiteNumber(data.retryAfterSecs) : null;
  const pollId = pollEndpoint ? validateEfashePollEndpoint(pollEndpoint) : null;
  if (!pollEndpoint || !pollId || pollId !== input.trxId) {
    throw new EfasheUnavailableError();
  }
  return { pollEndpoint, retryAfterSecs: retryAfterSecs ?? 10 };
}

export function validateEfashePollEndpoint(endpoint: string): string | null {
  const match = endpoint.match(/^\/?(?:rw\/v2\/)?vend\/([A-Za-z0-9-]+)\/status$/);
  if (match) return match[1];
  const absolute = endpoint.match(/^https:\/\/sb-api\.efashe\.com\/rw\/v2\/vend\/([A-Za-z0-9-]+)\/status$/);
  return absolute?.[1] ?? null;
}

export async function getEfasheVendStatus(trxId: string): Promise<EfasheVendStatus> {
  const body = await request(`vend/${encodeURIComponent(trxId)}/status`, "GET");
  if (!record(body) || !record(body.data)) throw new EfasheUnavailableError();
  const data = body.data;
  const spVendInfo = record(data.spVendInfo) ? data.spVendInfo : {};
  const status = safeString(data.trxStatusId, 20).toLowerCase();
  if (!["successful", "failed", "initiated", "pending", "timedout"].includes(status)) {
    throw new EfasheUnavailableError();
  }
  const amount = finiteNumber(data.amount);
  if (amount === null) throw new EfasheUnavailableError();
  return {
    trxId: safeString(data.trxId, 150),
    trxStatusId: status as EfasheVendStatus["trxStatusId"],
    customerAccountName: safeString(data.customerAccountName, 160),
    pdtName: safeString(data.pdtName, 160),
    amount,
    currency: safeString(data.currency, 3).toUpperCase(),
    ebmInvoice: readEfasheEbmInvoice(data, spVendInfo),
    spVendInfo: {
      receiptNo: safeString(spVendInfo.receiptNo, 180),
      voucher: safeString(spVendInfo.voucher, 1000),
      units: safeString(spVendInfo.units, 100),
      unitsWorth: finiteNumber(spVendInfo.unitsWorth) ?? 0,
    },
  };
}
