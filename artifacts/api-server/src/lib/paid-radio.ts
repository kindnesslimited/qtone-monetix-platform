import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { and, desc, eq, gt, isNotNull, isNull, lt, sql } from "drizzle-orm";
import {
  db,
  listenerAuthNoncesTable,
  listenerPurchasesTable,
  listenerSessionsTable,
} from "@workspace/db";
import { getBeSoftConnection, resolveBeSoftEndpoints } from "./besoft";
import { customerMobileMoneyProviders } from "./company-policy-service";
import {
  classifyPlayPawaStatus, classifyPlayPawaTransfer, getPlayPawaCollectionStatus, getPlayPawaTransferStatus, PlayPawaRequestError,
  playPawaCollectionPayer, playPawaConfigured, requestPlayPawaCollectionTransfer,
} from "./qtone-playpawa";
import {
  PAID_RADIO_PRODUCTS,
  normalizeMsisdn,
  phoneIsValid,
  type PaidRadioProduct,
} from "./radio-products";
import {
  FREE_LISTENER_AUTH_TIME_LIMIT_SECONDS,
  isApprovedFreeListenerDomain,
} from "./radio-free-sites";

export { PAID_RADIO_PRODUCTS, normalizeMsisdn } from "./radio-products";

const ACCESS_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const REPORTED_PROVIDER_FEE_PERCENT = 0;
const LISTENER_COOKIE = "monetix_listener";
const CHECKOUT_COOKIE = "monetix_checkout";
const CHECKOUT_COOKIE_MAX_AGE = 31 * DAY_MS;
const ICECAST_USER = "monetix";

type PurchaseStatus = "pending" | "succeeded" | "failed";
type SafeCheckout = {
  id: string;
  stationSlug: string;
  provider: "besoft" | "playpawa";
  status: PurchaseStatus;
  amount: number;
  currency: "RWF" | "TZS";
  accessDays: number;
  accessCode: string | null;
  expiresAt: Date | null;
  message: string;
};
type ActiveListenerSession = {
  id: string;
  purchaseId: string;
  stationSlug: string;
  expiresAt: Date;
};
class BeSoftRequestError extends Error {
  readonly statusCode: number | null;
  constructor(statusCode: number | null) {
    super("BeSoft payment request failed");
    this.statusCode = statusCode;
  }
}

function appSecret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("Paid listening is not configured.");
  return value;
}

function hmac(value: string): string {
  return createHmac("sha256", appSecret()).update(value).digest("hex");
}

function secureEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function encryptionKey(): Buffer {
  return createHash("sha256").update(appSecret()).digest();
}

function encrypt(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".");
}

function decrypt(value: string): string {
  const [ivText, tagText, dataText] = value.split(".");
  if (!ivText || !tagText || !dataText) throw new Error("Stored access code is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function rateLimitSubject(value: string): string {
  const normalized = normalizeMsisdn(value);
  return hmac(`rate-limit:${normalized ?? value.slice(0, 32)}`);
}

export function hashListenerPayerMsisdn(value: string): string | null {
  const normalized = normalizeMsisdn(value);
  if (!normalized ||
      !Object.values(PAID_RADIO_PRODUCTS).some((product) => phoneIsValid(product.country, normalized))) {
    return null;
  }
  return hmac(`payer:${normalized}`);
}

export function listenerRecoveryRateLimitSubject(value: string): string {
  return hmac(`listener-recovery-rate:${value.trim().toLowerCase()}`);
}

export function listenerRecoveryOtpHash(challengeId: string, email: string, code: string): string {
  return hmac(`listener-recovery-otp:${challengeId}:${email}:${code}`);
}

export function listenerRecoveryOtpMatches(expected: string, challengeId: string, email: string, code: string): boolean {
  return secureEqual(expected, listenerRecoveryOtpHash(challengeId, email, code));
}

function getPayouts(product: PaidRadioProduct): { owner: string; monetix: string } | null {
  const owner = normalizeMsisdn(process.env[product.ownerPayoutEnv] ?? "");
  const monetix = normalizeMsisdn(process.env[product.monetixPayoutEnv] ?? "");
  if (!owner || !monetix || !phoneIsValid(product.country, owner) || !phoneIsValid(product.country, monetix)) return null;
  if (product.sharedWalletApproved && owner !== monetix) return null;
  if (!product.sharedWalletApproved && owner === monetix) return null;
  return { owner, monetix };
}

function hasRoute(
  methods: Awaited<ReturnType<typeof getBeSoftConnection>>["methods"],
  product: PaidRadioProduct,
  code: string,
  direction: "debit" | "credit",
): boolean {
  return methods.some((method) =>
    method.code === code &&
    method.country === product.country &&
    method.currency === product.currency &&
    method.direction === direction,
  );
}

export async function canSellProduct(product: PaidRadioProduct): Promise<boolean> {
  if (!process.env.BESOFT_API_KEY || !process.env.BESOFT_API_SECRET ||
      !process.env.BESOFT_BASE_URL || !process.env.SESSION_SECRET ||
      process.env.SESSION_SECRET.length < 32) {
    return false;
  }
  const payouts = getPayouts(product);
  if (!payouts) return false;
  const connection = await getBeSoftConnection();
  return connection.status === "connected" &&
    hasRoute(connection.methods, product, product.collectionMethod, "debit") &&
    hasRoute(connection.methods, product, product.payoutMethod, "credit");
}

let providerColumnsReady: Promise<void> | undefined;
function ensureListenerProviderColumns(): Promise<void> {
  providerColumnsReady ??= (async () => {
    await db.execute(sql`ALTER TABLE listener_purchases ADD COLUMN IF NOT EXISTS collection_provider text NOT NULL DEFAULT 'besoft'`);
    await db.execute(sql`ALTER TABLE listener_purchases ADD COLUMN IF NOT EXISTS provider_transfer_id text`);
    await db.execute(sql`ALTER TABLE listener_purchases ADD COLUMN IF NOT EXISTS provider_transfer_reference text`);
  })().catch(error => { providerColumnsReady = undefined; throw error; });
  return providerColumnsReady;
}

export async function listenerMobileMoneyOptions(product: PaidRadioProduct) {
  await ensureListenerProviderColumns();
  const enabled = await customerMobileMoneyProviders();
  const besoftAvailable = enabled.besoft && await canSellProduct(product);
  const payouts = getPayouts(product);
  const mopayAvailable = product.country === "RW" && enabled.mopay && playPawaConfigured() &&
    product.sharedWalletApproved && !!payouts && /^2507\d{8}$/.test(payouts.owner);
  return { besoftAvailable, mopayAvailable };
}

function accessCodeDigest(slug: string, code: string): string {
  return hmac(`access-code:${slug}:${code.toUpperCase()}`);
}

function checkoutToken(idempotencyKey: string): string {
  return hmac(`checkout-cookie:${idempotencyKey}`);
}

function safeCheckout(
  row: typeof listenerPurchasesTable.$inferSelect,
  code: string | null,
  message: string,
): SafeCheckout {
  return {
    id: row.id,
    stationSlug: row.stationSlug,
    provider: row.collectionProvider,
    status: row.status,
    amount: row.amountMinor,
    currency: row.currency as "RWF" | "TZS",
    accessDays: ACCESS_DAYS,
    accessCode: code,
    expiresAt: row.expiresAt,
    message,
  };
}

export function findTransactionId(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const root = body as Record<string, unknown>;
  const data = root.data && typeof root.data === "object" ? root.data as Record<string, unknown> : {};
  const debit = data.debit && typeof data.debit === "object" ? data.debit as Record<string, unknown> : {};
  const transaction = data.transaction && typeof data.transaction === "object" ? data.transaction as Record<string, unknown> : {};
  for (const value of [
    root.transaction_id, root.id, data.transaction_id, data.id,
    debit.transaction_id, debit.id, transaction.id,
  ]) {
    if (typeof value === "string" && value.length > 0 && value.length <= 150) return value;
  }
  return null;
}

function settlementFrom(body: unknown): "pending" | "processing" | "paid" | "failed" | "review" | null {
  if (!body || typeof body !== "object") return null;
  const root = body as Record<string, unknown>;
  const data = root.data && typeof root.data === "object" ? root.data as Record<string, unknown> : {};
  const value = data.settlement_status ?? root.settlement_status;
  if (typeof value !== "string") return null;
  const status = value.toLowerCase();
  if (["success", "succeeded", "completed", "settled", "paid"].includes(status)) return "paid";
  if (["failed", "rejected", "cancelled", "canceled"].includes(status)) return "failed";
  if (["pending", "initiated"].includes(status)) return "pending";
  if (["processing", "queued"].includes(status)) return "processing";
  return "review";
}

function feeMinorFrom(body: unknown): number | null {
  if (!body || typeof body !== "object") return null;
  const root = body as Record<string, unknown>;
  const data = root.data && typeof root.data === "object" ? root.data as Record<string, unknown> : {};
  const value = data.fee_amount ?? root.fee_amount;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

export function findProviderStatus(body: unknown): "succeeded" | "failed" | "pending" | null {
  if (!body || typeof body !== "object") return null;
  const root = body as Record<string, unknown>;
  const data = root.data && typeof root.data === "object" ? root.data as Record<string, unknown> : {};
  const transaction = data.transaction && typeof data.transaction === "object" ? data.transaction as Record<string, unknown> : {};
  const debit = data.debit && typeof data.debit === "object" ? data.debit as Record<string, unknown> : {};
  const candidates = [root.status, data.status, transaction.status, debit.status];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const status = candidate.toLowerCase();
    if (["success", "succeeded", "successful", "completed"].includes(status)) return "succeeded";
    if (["failed", "rejected", "cancelled", "canceled"].includes(status)) return "failed";
    if (["pending", "processing", "initiated", "queued"].includes(status)) return "pending";
  }
  return null;
}

export async function beSoftRequest(url: URL, method: "GET" | "POST", body?: unknown): Promise<unknown> {
  const key = process.env.BESOFT_API_KEY;
  const secret = process.env.BESOFT_API_SECRET;
  if (!key || !secret) throw new BeSoftRequestError(null);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(18_000),
      headers: {
        "X-API-Key": key,
        "X-API-Secret": secret,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new BeSoftRequestError(null);
  }
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    if (!response.ok) throw new BeSoftRequestError(response.status);
  }
  if (!response.ok) throw new BeSoftRequestError(response.status);
  return json;
}

function idempotencyLegKey(key: string, leg: string): string {
  return `${key}-${leg}`;
}

export async function createListenerPurchase(input: {
  slug: string;
  payerMsisdn: string;
  payerEmail: string;
  idempotencyKey: string;
  provider?: "besoft" | "playpawa";
}): Promise<{ checkout: SafeCheckout; receiptToken: string }> {
  await ensureListenerProviderColumns();
  const product = PAID_RADIO_PRODUCTS[input.slug as PaidRadioProduct["slug"]];
  if (!product) throw new Error("This station does not have a payment route configured.");
  const options = await listenerMobileMoneyOptions(product);
  const provider = input.provider ?? (product.country === "RW" && options.mopayAvailable ? "playpawa" : "besoft");
  const payer = normalizeMsisdn(input.payerMsisdn);
  if (!payer || !phoneIsValid(product.country, payer)) {
    throw new Error(product.country === "RW"
      ? "Enter a valid Rwanda mobile-money number with country code 250."
      : "Enter a valid Tanzania mobile-money number with country code 255.");
  }
  if (provider === "playpawa" && !/^2507[89]\d{7}$/.test(payer)) {
    throw new Error("M Mobile Money currently accepts Rwanda numbers beginning 25078 or 25079.");
  }
  const payerEmail = input.payerEmail.trim().toLowerCase();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(payerEmail)) {
    throw new Error("Enter a valid email address for access-code recovery.");
  }
  if (provider === "besoft" ? !options.besoftAvailable : !options.mopayAvailable) {
    throw new Error("That Mobile Money option is not available for this station.");
  }
  const payouts = getPayouts(product);
  if (!payouts) throw new Error("The station payout destinations need correction in secure settings.");
  const receiptToken = checkoutToken(input.idempotencyKey);
  const checkoutTokenHash = hmac(`checkout-hash:${receiptToken}`);
  const payerHash = hmac(`payer:${payer}`);
  const existing = await db.select().from(listenerPurchasesTable)
    .where(eq(listenerPurchasesTable.idempotencyKey, input.idempotencyKey)).limit(1);
  if (existing[0]) {
    const row = existing[0];
    if (row.stationSlug !== product.slug || row.payerHash !== payerHash || row.payerEmail !== payerEmail ||
        row.collectionProvider !== provider) {
      throw new Error("This checkout reference was already used. Start a new payment attempt.");
    }
    if (!secureEqual(row.checkoutTokenHash, checkoutTokenHash)) throw new Error("Checkout could not be verified.");
    const code = row.accessCodeCipher ? decrypt(row.accessCodeCipher) : null;
    return { checkout: safeCheckout(row, code, "This payment attempt is already recorded; checking its status."), receiptToken };
  }

  // The merchant fee was reported as 0%. This allocation follows that setting;
  // the provider still validates its actual charge_percent before creating legs.
  const fee = Math.round(product.amount * REPORTED_PROVIDER_FEE_PERCENT / 100);
  const net = product.amount - fee;
  const ownerShare = Math.floor(net * 0.70);
  const monetixShare = net - ownerShare;
  const [purchase] = await db.insert(listenerPurchasesTable).values({
    idempotencyKey: input.idempotencyKey,
    stationSlug: product.slug,
    payerHash,
    payerEmail,
    amountMinor: product.amount,
    currency: product.currency,
    country: product.country,
    collectionMethod: product.collectionMethod,
    collectionProvider: provider,
    ownerAllocationMinor: ownerShare,
    monetixAllocationMinor: monetixShare,
    checkoutTokenHash,
  }).onConflictDoNothing().returning();

  if (!purchase) {
    const raced = await db.select().from(listenerPurchasesTable)
      .where(eq(listenerPurchasesTable.idempotencyKey, input.idempotencyKey)).limit(1);
    const row = raced[0];
    if (!row || row.stationSlug !== product.slug || row.payerHash !== payerHash || row.payerEmail !== payerEmail ||
        row.collectionProvider !== provider) {
      throw new Error("Checkout could not be created. Please start a new attempt.");
    }
    const code = row.accessCodeCipher ? decrypt(row.accessCodeCipher) : null;
    return { checkout: safeCheckout(row, code, "This payment attempt is already recorded; checking its status."), receiptToken };
  }

  const credits = product.sharedWalletApproved
    ? [{
        amount: net,
        currency: product.currency,
        payment_method: product.payoutMethod,
        payee_identifier: payouts.owner,
        description: "B&B KIGALI FM 30-day listening proceeds",
        idempotency_key: idempotencyLegKey(input.idempotencyKey, "shared-payout"),
        country: product.country,
      }]
    : [
        {
          amount: ownerShare,
          currency: product.currency,
          payment_method: product.payoutMethod,
          payee_identifier: payouts.owner,
          description: `${product.slug} owner 70% share`,
          idempotency_key: idempotencyLegKey(input.idempotencyKey, "owner"),
          country: product.country,
        },
        {
          amount: monetixShare,
          currency: product.currency,
          payment_method: product.payoutMethod,
          payee_identifier: payouts.monetix,
          description: "Monetix 30% share",
          idempotency_key: idempotencyLegKey(input.idempotencyKey, "monetix"),
          country: product.country,
        },
      ];
  const request = {
    idempotency_key: input.idempotencyKey,
    debit: {
      amount: product.amount,
      currency: product.currency,
      payment_method: product.collectionMethod,
      payer_identifier: payer,
      description: `${product.slug} 30-day listener access`,
      idempotency_key: idempotencyLegKey(input.idempotencyKey, "debit"),
      country: product.country,
      metadata: { station_slug: product.slug, access_days: ACCESS_DAYS },
    },
    credits,
  };

  if (provider === "playpawa") {
    try {
      const response = await requestPlayPawaCollectionTransfer({
        phoneNumber: payer,
        amount: product.amount,
        message: `${product.slug} 30-day listener access`,
        transfers: credits.map(credit => ({
          phoneNumber: credit.payee_identifier,
          typeId: 1 as const,
          amount: credit.amount,
          message: credit.description,
        })),
      });
      const transfer = response.transfers.length === 1 ? response.transfers[0] : undefined;
      const [updated] = await db.update(listenerPurchasesTable).set({
        providerTransactionId: response.transactionId,
        providerTransferId: transfer?.id,
        providerTransferReference: transfer?.transactionId,
        updatedAt: new Date(),
      }).where(eq(listenerPurchasesTable.id, purchase.id)).returning();
      return {
        checkout: safeCheckout(updated ?? purchase, null,
          response.transactionId && transfer?.id
            ? "M Mobile Money request sent. Approve it on your phone. Access stays locked until the collection and recipient credit are both confirmed."
            : "The request may have reached M Mobile Money, but its status reference is incomplete. Do not pay again; check this same attempt later."),
        receiptToken,
      };
    } catch (error) {
      if (error instanceof PlayPawaRequestError && (error.collectionId || error.transfers.length)) {
        const [updated] = await db.update(listenerPurchasesTable).set({
          providerTransactionId: error.collectionId,
          providerTransferId: error.transfers.length === 1 ? error.transfers[0]?.id : null,
          providerTransferReference: error.transfers.length === 1 ? error.transfers[0]?.transactionId : null,
          updatedAt: new Date(),
        }).where(eq(listenerPurchasesTable.id, purchase.id)).returning();
        return { checkout: safeCheckout(updated ?? purchase, null,
          "M Mobile Money may have accepted the request. Do not pay again; check this same attempt later."), receiptToken };
      }
      return {
        checkout: safeCheckout(purchase, null, "M Mobile Money's response is delayed. Do not pay again; check this same attempt later."),
        receiptToken,
      };
    }
  }

  try {
    const endpoints = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL!);
    const response = await beSoftRequest(endpoints.debitCredit, "POST", request);
    const transactionId = findTransactionId(response);
    const providerFeeMinor = feeMinorFrom(response);
    const settlementStatus = settlementFrom(response);
    if (!transactionId) {
      await db.update(listenerPurchasesTable).set({
        ...(providerFeeMinor === null ? {} : { providerFeeMinor }),
        ...(settlementStatus === null ? {} : { settlementStatus }),
        updatedAt: new Date(),
      }).where(eq(listenerPurchasesTable.id, purchase.id));
      return {
        checkout: safeCheckout(purchase, null, "BeSoft received the request, but its confirmation is delayed. Do not pay again; check this page shortly."),
        receiptToken,
      };
    }
    const [updated] = await db.update(listenerPurchasesTable)
      .set({
        providerTransactionId: transactionId,
        ...(providerFeeMinor === null ? {} : { providerFeeMinor }),
        ...(settlementStatus === null ? {} : { settlementStatus }),
        updatedAt: new Date(),
      })
      .where(eq(listenerPurchasesTable.id, purchase.id))
      .returning();
    return {
      checkout: safeCheckout(updated ?? purchase, null, "Payment request sent. Approve it on your phone, then wait for BeSoft confirmation."),
      receiptToken,
    };
  } catch (error) {
    if (error instanceof BeSoftRequestError && error.statusCode !== null && error.statusCode < 500) {
      const [failed] = await db.update(listenerPurchasesTable)
        .set({ status: "failed", updatedAt: new Date() })
        .where(eq(listenerPurchasesTable.id, purchase.id))
        .returning();
      return {
        checkout: safeCheckout(failed ?? purchase, null, "BeSoft did not accept this payment request. No listening code was issued."),
        receiptToken,
      };
    }
    // A timeout or server error may have happened after the provider accepted it.
    // Preserve the idempotency record and never submit a second debit automatically.
    return {
      checkout: safeCheckout(purchase, null, "BeSoft's response is delayed. Do not pay again; check this same payment attempt shortly."),
      receiptToken,
    };
  }
}

async function reconcilePurchase(
  row: typeof listenerPurchasesTable.$inferSelect,
): Promise<typeof listenerPurchasesTable.$inferSelect> {
  if (row.status !== "pending" || !row.providerTransactionId) return row;
  if (row.collectionProvider === "playpawa") {
    if (!row.providerTransferId) return row;
    try {
      const product = PAID_RADIO_PRODUCTS[row.stationSlug as PaidRadioProduct["slug"]];
      if (!product) return row;
      const collectionBody = await getPlayPawaCollectionStatus(row.providerTransactionId);
      const collection = classifyPlayPawaStatus(collectionBody, row.providerTransactionId);
      if (collection.state === "failed") {
        const [failed] = await db.update(listenerPurchasesTable).set({ status: "failed", updatedAt: new Date() })
          .where(and(eq(listenerPurchasesTable.id, row.id), eq(listenerPurchasesTable.status, "pending"))).returning();
        return failed ?? row;
      }
      const payer = playPawaCollectionPayer(collectionBody);
      if (collection.state !== "succeeded" || collection.collectedAmount !== row.amountMinor ||
          !payer || !secureEqual(hashListenerPayerMsisdn(payer) ?? "", row.payerHash)) return row;
      const payouts = getPayouts(product);
      if (!payouts) return row;
      const transferBody = await getPlayPawaTransferStatus(row.providerTransferId);
      const transfer = classifyPlayPawaTransfer(transferBody, {
        id: row.providerTransferId,
        transactionId: row.providerTransferReference,
        phone: payouts.owner,
        amount: row.amountMinor,
        typeId: 1,
        collectionId: row.providerTransactionId,
      });
      if (transfer.state !== "succeeded" || !transfer.providerDisbursementConfirmed ||
          !transfer.providerTransferReference) return row;
    } catch {
      return row;
    }
  } else {
    let providerStatus: "succeeded" | "failed" | "pending" | null = null;
    try {
      const endpoints = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL!);
      const statusUrl = endpoints.transactionStatus(row.providerTransactionId);
      const body = await beSoftRequest(statusUrl, "GET");
      providerStatus = findProviderStatus(body);
      const settlementStatus = settlementFrom(body);
      if (settlementStatus && settlementStatus !== row.settlementStatus) {
        await db.update(listenerPurchasesTable)
          .set({ settlementStatus, updatedAt: new Date() })
          .where(eq(listenerPurchasesTable.id, row.id));
        row = { ...row, settlementStatus };
      }
    } catch {
      return row;
    }
    if (providerStatus === "failed") {
      const [failed] = await db.update(listenerPurchasesTable)
        .set({ status: "failed", updatedAt: new Date() })
        .where(and(eq(listenerPurchasesTable.id, row.id), eq(listenerPurchasesTable.status, "pending")))
        .returning();
      return failed ?? row;
    }
    if (providerStatus !== "succeeded") return row;
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + ACCESS_DAYS * DAY_MS);
  const accessCode = randomBytes(6).toString("hex").toUpperCase();
  const [succeeded] = await db.update(listenerPurchasesTable)
    .set({
      status: "succeeded",
      accessCodeHash: accessCodeDigest(row.stationSlug, accessCode),
      accessCodeCipher: encrypt(accessCode),
      expiresAt,
      updatedAt: now,
    })
    .where(and(
      eq(listenerPurchasesTable.id, row.id),
      eq(listenerPurchasesTable.status, "pending"),
      isNull(listenerPurchasesTable.accessCodeHash),
    ))
    .returning();
  if (succeeded) return succeeded;
  const latest = await db.select().from(listenerPurchasesTable)
    .where(eq(listenerPurchasesTable.id, row.id)).limit(1);
  return latest[0] ?? row;
}

export async function getListenerCheckout(
  purchaseId: string,
  receiptToken: string | undefined,
): Promise<SafeCheckout | null> {
  if (!receiptToken) return null;
  await ensureListenerProviderColumns();
  const tokenHash = hmac(`checkout-hash:${receiptToken}`);
  const rows = await db.select().from(listenerPurchasesTable)
    .where(and(
      eq(listenerPurchasesTable.id, purchaseId),
      eq(listenerPurchasesTable.checkoutTokenHash, tokenHash),
    )).limit(1);
  if (!rows[0]) return null;
  const row = await reconcilePurchase(rows[0]);
  const code = row.accessCodeCipher ? decrypt(row.accessCodeCipher) : null;
  const message = row.status === "succeeded"
    ? "Payment confirmed. Save your listening code; it is valid for 30 days and can be active on one device at a time."
    : row.status === "failed"
      ? "Payment was not completed. No listening code was issued."
      : row.providerTransactionId
        ? row.collectionProvider === "playpawa"
          ? "Waiting for M Mobile Money to confirm the collection and recipient credit. No listening code is issued until both are confirmed."
          : "Waiting for B Mobile Money to confirm payment. Approve the request on your phone if it is still pending."
        : "Payment status is not yet confirmed. Do not pay again; check this same attempt later.";
  return safeCheckout(row, code, message);
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      try { return decodeURIComponent(part.slice(separator + 1).trim()); } catch { return undefined; }
    }
  }
  return undefined;
}

export async function getActiveListenerSession(
  cookieHeader: string | undefined,
  stationSlug: string,
): Promise<ActiveListenerSession | null> {
  const token = readCookie(cookieHeader, LISTENER_COOKIE);
  if (!token || token.length > 256) return null;
  await ensureListenerProviderColumns();
  const tokenHash = hmac(`listener-cookie:${token}`);
  const rows = await db.select({
    session: listenerSessionsTable,
    purchase: listenerPurchasesTable,
  }).from(listenerSessionsTable)
    .innerJoin(listenerPurchasesTable, eq(listenerSessionsTable.purchaseId, listenerPurchasesTable.id))
    .where(and(
      eq(listenerSessionsTable.sessionTokenHash, tokenHash),
      eq(listenerPurchasesTable.stationSlug, stationSlug),
      eq(listenerPurchasesTable.status, "succeeded"),
      isNull(listenerSessionsTable.revokedAt),
      gt(listenerSessionsTable.expiresAt, new Date()),
      gt(listenerPurchasesTable.expiresAt, new Date()),
    )).limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.session.id,
    purchaseId: row.purchase.id,
    stationSlug: row.purchase.stationSlug,
    expiresAt: row.purchase.expiresAt!,
  };
}

export async function redeemListenerAccess(
  stationSlug: string,
  accessCodeValue: string,
): Promise<{ cookie: string; expiresAt: Date } | null> {
  const product = PAID_RADIO_PRODUCTS[stationSlug as PaidRadioProduct["slug"]];
  if (!product) return null;
  const accessCode = accessCodeValue.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-F0-9]{12}$/.test(accessCode)) return null;
  await ensureListenerProviderColumns();
  const digest = accessCodeDigest(stationSlug, accessCode);
  const now = new Date();
  const purchases = await db.select().from(listenerPurchasesTable)
    .where(and(
      eq(listenerPurchasesTable.stationSlug, stationSlug),
      eq(listenerPurchasesTable.accessCodeHash, digest),
      eq(listenerPurchasesTable.status, "succeeded"),
      gt(listenerPurchasesTable.expiresAt, now),
    )).limit(1);
  const purchase = purchases[0];
  if (!purchase?.expiresAt) return null;
  const rawCookie = randomBytes(32).toString("base64url");
  const tokenHash = hmac(`listener-cookie:${rawCookie}`);
  await db.insert(listenerSessionsTable).values({
    purchaseId: purchase.id,
    sessionTokenHash: tokenHash,
    expiresAt: purchase.expiresAt,
  }).onConflictDoUpdate({
    target: listenerSessionsTable.purchaseId,
    set: {
      sessionTokenHash: tokenHash,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: purchase.expiresAt,
      revokedAt: null,
    },
  });
  return { cookie: rawCookie, expiresAt: purchase.expiresAt };
}

export async function getListenerRecoveryCodes(email: string, payerHash: string) {
  await ensureListenerProviderColumns();
  const rows = await db.select().from(listenerPurchasesTable)
    .where(and(
      eq(listenerPurchasesTable.payerEmail, email),
      eq(listenerPurchasesTable.payerHash, payerHash),
      eq(listenerPurchasesTable.status, "succeeded"),
      gt(listenerPurchasesTable.expiresAt, new Date()),
      isNotNull(listenerPurchasesTable.accessCodeCipher),
    ))
    .orderBy(desc(listenerPurchasesTable.createdAt));
  const stationNames: Record<string, string> = {
    "bb-kigali-fm": "B&B KIGALI FM",
    "efm-tanzania": "EFM",
  };
  return rows.flatMap((row) => {
    if (!row.accessCodeCipher || !row.expiresAt) return [];
    return [{
      stationSlug: row.stationSlug,
      stationName: stationNames[row.stationSlug] ?? row.stationSlug,
      accessCode: decrypt(row.accessCodeCipher),
      amount: row.amountMinor,
      currency: row.currency as "RWF" | "TZS",
      expiresAt: row.expiresAt,
    }];
  });
}

export function accessCodeRateLimitSubject(stationSlug: string, accessCode: string): string {
  return hmac(`access-code-rate:${stationSlug}:${accessCode.replace(/[\s-]/g, "").toUpperCase()}`);
}

export async function listenerSessionById(
  sessionId: string,
  stationSlug: string,
): Promise<ActiveListenerSession | null> {
  await ensureListenerProviderColumns();
  const rows = await db.select({
    session: listenerSessionsTable,
    purchase: listenerPurchasesTable,
  }).from(listenerSessionsTable)
    .innerJoin(listenerPurchasesTable, eq(listenerSessionsTable.purchaseId, listenerPurchasesTable.id))
    .where(and(
      eq(listenerSessionsTable.id, sessionId),
      eq(listenerPurchasesTable.stationSlug, stationSlug),
      eq(listenerPurchasesTable.status, "succeeded"),
      isNull(listenerSessionsTable.revokedAt),
      gt(listenerSessionsTable.expiresAt, new Date()),
      gt(listenerPurchasesTable.expiresAt, new Date()),
    )).limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.session.id,
    purchaseId: row.purchase.id,
    stationSlug: row.purchase.stationSlug,
    expiresAt: row.purchase.expiresAt!,
  };
}

export function issueIcecastProof(session: ActiveListenerSession, mount: string): string {
  const payloadObject = {
    sessionId: session.id,
    purchaseId: session.purchaseId,
    stationSlug: session.stationSlug,
    mount,
    nonce: randomBytes(16).toString("hex"),
    expiresAt: session.expiresAt.getTime(),
    proofExpiresAt: Date.now() + 45_000,
  };
  const payload = Buffer.from(JSON.stringify(payloadObject)).toString("base64url");
  return `${payload}.${hmac(`icecast:${payload}`)}`;
}

export function issueFreeSiteIcecastProof(stationSlug: string, mount: string, domain: string): string {
  const payloadObject = {
    accessMode: "approved-free-site",
    stationSlug,
    mount,
    domain,
    nonce: randomBytes(16).toString("hex"),
    proofExpiresAt: Date.now() + 45_000,
  };
  const payload = Buffer.from(JSON.stringify(payloadObject)).toString("base64url");
  return `${payload}.${hmac(`icecast:${payload}`)}`;
}

export function issuePlatformMemberIcecastProof(stationSlug: string, mount: string, expiresAt: Date, monetixUserId?: string): string {
  const payload = Buffer.from(JSON.stringify({
    accessMode: "platform-member",
    stationSlug, mount, monetixUserId,
    nonce: randomBytes(16).toString("hex"),
    expiresAt: expiresAt.getTime(),
    proofExpiresAt: Date.now() + 45_000,
  })).toString("base64url");
  return `${payload}.${hmac(`icecast:${payload}`)}`;
}

// Continuation is ONLY an access recheck for a connection already admitted by
// Icecast/the gateway. Never use it to admit a new stream: it skips nonce
// consumption and the short ticket window, but still checks entitlement expiry
// and paid-session revocation. The public audio entry point always admits first.
export async function verifyIcecastProof(input: {
  mount: unknown;
  user: unknown;
  pass: unknown;
}, continuation = false): Promise<number | null> {
  if (input.user !== ICECAST_USER || typeof input.mount !== "string" ||
      typeof input.pass !== "string" || input.pass.length > 2048) return null;
  const [payload, signature, extra] = input.pass.split(".");
  if (!payload || !signature || extra) return null;
  if (!secureEqual(signature, hmac(`icecast:${payload}`))) return null;
  let data: unknown;
  try { data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); } catch { return null; }
  if (!data || typeof data !== "object") return null;
  const proof = data as Record<string, unknown>;
  if (typeof proof.stationSlug !== "string" || typeof proof.mount !== "string" ||
      typeof proof.nonce !== "string" || !/^[a-f0-9]{32}$/.test(proof.nonce) ||
      typeof proof.proofExpiresAt !== "number" ||
      proof.mount !== input.mount || (!continuation && proof.proofExpiresAt < Date.now()) ||
      proof.proofExpiresAt > Date.now() + 60_000) return null;
  const expectedSlug = proof.mount === "/live.mp3" ? "bb-kigali-fm"
    : proof.mount === "/efm.mp3" ? "efm-tanzania" : null;
  if (!expectedSlug || proof.stationSlug !== expectedSlug) return null;
  if (proof.accessMode === "platform-member") {
    if (typeof proof.expiresAt !== "number" || !Number.isSafeInteger(proof.expiresAt) ||
        proof.expiresAt <= Date.now()) return null;
    if (proof.monetixUserId !== undefined) {
      if (typeof proof.monetixUserId !== "string") return null;
      const { activeMonetixCardPass } = await import("./monetix-card-passes");
      const pass = await activeMonetixCardPass(proof.monetixUserId);
      if (!pass?.accessExpiresAt || pass.accessExpiresAt.getTime() < proof.expiresAt) return null;
    }
    if (continuation) return Math.max(1, Math.floor((proof.expiresAt - Date.now()) / 1000));
    await db.delete(listenerAuthNoncesTable)
      .where(lt(listenerAuthNoncesTable.expiresAt, new Date()));
    const [nonce] = await db.insert(listenerAuthNoncesTable).values({
      nonce: proof.nonce, expiresAt: new Date(proof.proofExpiresAt),
    }).onConflictDoNothing().returning();
    if (!nonce) return null;
    return Math.max(1, Math.floor((proof.expiresAt - Date.now()) / 1000));
  }
  if (proof.accessMode === "approved-free-site") {
    if (typeof proof.domain !== "string" ||
        !isApprovedFreeListenerDomain(expectedSlug, proof.domain)) return null;
    if (continuation) {
      const remaining = Math.floor((proof.proofExpiresAt - 45_000 +
        FREE_LISTENER_AUTH_TIME_LIMIT_SECONDS * 1000 - Date.now()) / 1000);
      return remaining > 0 ? remaining : null;
    }
    await db.delete(listenerAuthNoncesTable)
      .where(lt(listenerAuthNoncesTable.expiresAt, new Date()));
    const [nonce] = await db.insert(listenerAuthNoncesTable).values({
      nonce: proof.nonce,
      expiresAt: new Date(proof.proofExpiresAt),
    }).onConflictDoNothing().returning();
    if (!nonce) return null;
    return FREE_LISTENER_AUTH_TIME_LIMIT_SECONDS;
  }
  if (proof.accessMode !== undefined) return null;
  if (typeof proof.sessionId !== "string" || typeof proof.purchaseId !== "string" ||
      typeof proof.expiresAt !== "number") return null;
  const session = await listenerSessionById(proof.sessionId, expectedSlug);
  if (!session || session.purchaseId !== proof.purchaseId ||
      session.expiresAt.getTime() !== proof.expiresAt) return null;
  if (continuation) return Math.max(1, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000));
  await db.delete(listenerAuthNoncesTable)
    .where(lt(listenerAuthNoncesTable.expiresAt, new Date()));
  const [nonce] = await db.insert(listenerAuthNoncesTable).values({
    nonce: proof.nonce,
    expiresAt: new Date(proof.proofExpiresAt),
  }).onConflictDoNothing().returning();
  if (!nonce) return null;
  return Math.max(1, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000));
}

export const paidRadioCookieNames = {
  listener: LISTENER_COOKIE,
  checkout: CHECKOUT_COOKIE,
} as const;

export const paidRadioCookieMaxAge = {
  checkout: CHECKOUT_COOKIE_MAX_AGE,
} as const;

export async function revokeListenerCookie(cookie: string | undefined): Promise<void> {
  if (!cookie || cookie.length > 256) return;
  const tokenHash = hmac(`listener-cookie:${cookie}`);
  await db.update(listenerSessionsTable)
    .set({ revokedAt: new Date() })
    .where(and(
      eq(listenerSessionsTable.sessionTokenHash, tokenHash),
      isNull(listenerSessionsTable.revokedAt),
    ));
}
