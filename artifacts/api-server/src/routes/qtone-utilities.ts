import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createQtonePhoneChallenge } from "../lib/qtone-phone-onboarding";
import { resolvePlatformMarket } from "../lib/platform-market";
import { qtoneUtilityAccessExpiresAt } from "../lib/creator-page-access-policy";
import { commercePaypalReady, requirePaypalUtilityQuote, createPaypalUtilityCheckout, utilityPaypalState } from "../lib/paypal-commerce";
import { utilityCancellationAllowed } from "../lib/utility-cancellation";
import { and, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, ne, or, sql, sum } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { getAuth } from "@clerk/express";
import {
  CreateQtoneUtilitySettlementBody,
  CancelQtoneUtilityOrderParams,
  CreateQtoneUtilitySettlementResponse,
  GetQtoneAdminUtilityReportResponse,
  GetQtoneAdminUtilityReportQueryParams,
  ClaimQtoneUtilityPaymentBody,
  ReconcileQtoneUtilityOrderManuallyBody,
  GetQtoneUtilitySettlementsResponse,
  GetQtoneUtilityCatalogResponse,
  GetQtoneUtilityPaymentChecksResponse,
  GetQtoneUtilityOrderParams,
  GetQtoneUtilityOrderResponse,
  GetQtoneUtilityReceiptMessageResponse,
  GetQtoneUtilityReceiptPdfBody,
  GetQtoneUtilityReceiptPdfParams,
  SendQtoneUtilityReceiptSmsResponse,
  RefreshQtoneUtilitySettlementResponse,
  StartQtoneUtilitySettlementBody,
  StartQtoneUtilitySettlementResponse,
  CancelQtoneUtilitySettlementResponse,
  StartQtoneUtilityOrderBody,
  ValidateQtoneUtilityBody,
  ValidateQtoneUtilityResponse,
} from "@workspace/api-zod";
import type { QtoneUtilitySettlement } from "@workspace/api-zod";
import {
  db,
  qtoneAdminAuditTable,
  qtoneEligibleSalesTable,
  qtoneRewardRulesTable,
  qtoneUtilitySettlementsTable,
  qtoneUtilityOrdersTable,
  besoftCollectionsTable,
  paypalCommerceTable,
  type QtoneUtilityReceipt,
} from "@workspace/db";
import { getBeSoftConnection, resolveBeSoftEndpoints } from "../lib/besoft";
import { beSoftRequest, findProviderStatus, findTransactionId, readCookie } from "../lib/paid-radio";
import {
  calculateAvailableUtilityCollections,
  classifyBeSoftSettlement,
  type BeSoftPaymentStatus,
  type BeSoftSettlementStatus,
} from "../lib/qtone-settlement-rules";
import { getQtoneUserId, isQtoneSameOriginRequest, requireQtoneAdmin, requireQtoneAuth } from "../lib/qtone-auth";
import { setQtonePaidAccessCookie } from "../lib/qtone-membership";
import {
  UTILITY_UNAVAILABLE_MESSAGE, utilitySupplierBalanceAvailable, utilityAmountAllowed,
  utilityRecipientNameChanged, utilitySelectedBundle, isStarTimesService,
  isStarTimesBouquetOption, normalizeStarTimesDuration, utilityRequiresBundleSelection,
} from "../lib/qtone-utility-rules";
import { beSoftCollectionAvailable, readBeSoftCollection, submitBeSoftCollection } from "../lib/besoft-collections";
import { utilityDeliveryRecoveryAllowed, utilityReceiptMessage, utilityReceiptAvailable } from "../lib/qtone-utility-receipts";
import { getReceiptSmsState, requestReceiptSms } from "../lib/qtone-receipt-sms";
import { makeQtoneUtilityPdf } from "../lib/qtone-utility-pdf";
import { buildQtoneReceiptLink, buildCompactQtoneReceiptLink, qtoneReceiptLinkSms } from "../lib/qtone-utility-receipt-link";
import { activeCompanyPolicy, utilityCompanyCharge, recordCompanyUtilitySale, mainCollectionNumber, utilityPaymentCreditsFromSnapshot } from "../lib/company-policy-service";
import {
  EfasheUnavailableError,
  executeEfasheVend,
  getEfasheActiveRwandaServices,
  getEfasheVendStatus,
  validateEfasheVend,
  type EfasheValidation,
} from "../lib/qtone-utilities-provider";
import {
  classifyPlayPawaStatus,
  getPlayPawaAccountBasicInfo,
  getPlayPawaCollectionStatus,
  normalizePlayPawaMtnPhone,
  PlayPawaRequestError,
  requiresMtnAirtimeAccountVerification,
  playPawaConfigured, requestPlayPawaCollectionTransfer, getPlayPawaTransferStatus,
  classifyPlayPawaTransfer, playPawaCollectionPayer, type PlayPawaCombinedEvidence,
  playPawaRejectedBeforeCollection, type PlayPawaTransferRequest,
} from "../lib/qtone-playpawa";

const router: IRouter = Router();
type Order = typeof qtoneUtilityOrdersTable.$inferSelect;
type UtilitySettlement = typeof qtoneUtilitySettlementsTable.$inferSelect;
const RECEIPT_COOKIE = "qtone_utility_receipt";
const limits = new Map<string, { count: number; resetAt: number }>();
const ACTIVE_UTILITY_SETTLEMENT_STATUSES = ["requested", "starting", "awaiting_debit", "processing", "review"] as const;

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("Utility order security is unavailable.");
  return value;
}

function hash(value: string): string {
  return createHmac("sha256", secret()).update(`qtone-utility:${value}`).digest("hex");
}

function encrypt(value: string): string {
  const iv = randomBytes(12);
  const key = createHash("sha256").update(`qtone-utility:${secret()}`).digest();
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(part => part.toString("base64url")).join(".");
}

function decrypt(value: string): string {
  const [iv, tag, data] = value.split(".");
  if (!iv || !tag || !data) throw new Error("Stored utility data is unavailable.");
  const key = createHash("sha256").update(`qtone-utility:${secret()}`).digest();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

function masked(value: string): string {
  return `${"*".repeat(Math.min(8, Math.max(3, value.length - 4)))}${value.slice(-4)}`;
}

function normalizeRwandaPhone(value: string): string | null {
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  let digits = value.replace(/\D/g, "");
  if (/^07\d{8}$/.test(digits)) digits = `250${digits.slice(1)}`;
  return /^2507[89]\d{7}$/.test(digits) ? digits : null;
}

function allowed(req: Request, res: Response): boolean {
  res.setHeader("Cache-Control", "private, no-store");
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open this checkout directly in QTONE." });
    return false;
  }
  const key = hash(`rate:${req.ip ?? req.socket.remoteAddress ?? "unknown"}`);
  const now = Date.now();
  const entry = limits.get(key);
  if (entry && entry.resetAt > now && entry.count >= 30) {
    res.status(429).json({ error: "Too many checkout requests. Please wait a few minutes." });
    return false;
  }
  limits.set(key, entry && entry.resetAt > now
    ? { count: entry.count + 1, resetAt: entry.resetAt }
    : { count: 1, resetAt: now + 5 * 60_000 });
  if (limits.size > 3000) {
    for (const [subject, limit] of limits) if (limit.resetAt <= now) limits.delete(subject);
  }
  return true;
}

function setReceipt(req: Request, res: Response, id: string, token: string): void {
  const secure = req.secure || req.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  res.append("Set-Cookie", `${RECEIPT_COOKIE}=${id}.${token}; Path=/api/qtone/utilities; Max-Age=${31 * 86400}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`);
}

async function receiptOrder(req: Request, id: string): Promise<Order | null> {
  if (!isQtoneSameOriginRequest(req)) return null;
  const [row] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, id)).limit(1);
  if (!row) return null;
  // Signed-in owners can reopen an older receipt after a newer purchase has
  // replaced the single guest receipt cookie. A URL alone grants no access.
  if (row.userId && await getQtoneUserId(req) === row.userId) return row;
  return receiptCookieToken(req, row) ? row : null;
}

function tokenMatchesReceipt(row: Order, token: unknown): token is string {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return false;
  const expected = Buffer.from(row.receiptTokenHash, "hex");
  const actual = Buffer.from(hash(`${row.id}:${token}`), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function receiptCookieToken(req: Request, row: Order): string | null {
  const cookie = readCookie(req.headers.cookie, RECEIPT_COOKIE);
  if (!cookie || cookie.length > 180) return null;
  const [cookieId, token, extra] = cookie.split(".");
  return cookieId === row.id && !extra && tokenMatchesReceipt(row, token) ? token : null;
}

function receiptLinkSms(req: Request, row: Order) {
  const token = receiptCookieToken(req, row);
  const referer = req.get("referer");
  if (!token || !referer) return null;
  try {
    const page = new URL(referer);
    const requestOrigin = req.get("origin");
    if (requestOrigin) {
      if (new URL(requestOrigin).origin !== page.origin) return null;
    } else if (page.host !== req.get("host")) {
      return null;
    }
    const link = (row.verticalId === "electricity" ? buildCompactQtoneReceiptLink : buildQtoneReceiptLink)({
      origin: page.origin, appPath: page.pathname, orderId: row.id, token,
    });
    const receipt = row.deliveryReceiptCipher ? JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt : null;
    return link ? qtoneReceiptLinkSms(link, row.verticalId === "electricity"
      ? { amount: row.amount ?? 0, voucher: receipt?.voucher ?? null } : undefined) : null;
  } catch { return null; }
}

function startAutomaticReceiptSms(req: Request, row: Order): void {
  if (!utilityReceiptAvailable(row) || !row.payerPhoneCipher) return;
  try {
    const message = receiptLinkSms(req, row);
    if (!message) return;
    void requestReceiptSms(row.id, decrypt(row.payerPhoneCipher), message.smsMessage, { retryFailed: false })
      .catch(() => { /* SMS failure must never change confirmed payment or delivery. */ });
  } catch {
    // Receipt/SMS issues must never turn a confirmed payment or vend into an order failure.
  }
}

function quoteDetails(validation: EfasheValidation) {
  const isStarTimes = isStarTimesService(validation.verticalId, validation.pdtName, validation.svcProviderName);
  const allAmountOptions = validation.selectAmount
    .filter(option => Number.isSafeInteger(option.amount) && option.amount > 0 && option.currency === "RWF")
    .map(option => ({ amount: option.amount, currencyCode: "RWF",
      ...(option.name || option.description ? { label: option.name || option.description } : {}),
      ...(option.bundleId ? { bundleId: option.bundleId, category: option.category, duration: option.duration,
        description: option.description, extraInfoKey: option.extraInfoKey } : {}) }));
  const amountOptions = isStarTimes
    ? allAmountOptions.flatMap(option => {
      const duration = normalizeStarTimesDuration(option.duration) ??
        normalizeStarTimesDuration(option.label) ??
        normalizeStarTimesDuration(option.description);
      if (!duration) return [];
      const identified = { ...option, duration };
      return isStarTimesBouquetOption(identified) ? [identified] : [];
    })
    : allAmountOptions;
  const deliveryMethodId = ["direct_topup", "print", "sms"]
    .find(id => validation.deliveryMethods.some(method => method.id === id));
  const minAmount = Math.max(1, Math.ceil(validation.vendMin));
  const maxAmount = Math.floor(validation.vendMax);
  if (
    !deliveryMethodId || validation.stockStale ||
    (validation.localStockMgt && validation.stockedPdts < 1) ||
    (validation.vendUnitId === "fixed" && !amountOptions.length) ||
    (validation.vendUnitId === "flexible" && maxAmount < minAmount)
  ) return null;
  return { amountOptions, deliveryMethodId, minAmount, maxAmount };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

const MTN_RECIPIENT_VERIFICATION_SOURCE = "playpawa_account_basic_info";

function recipientVerificationCipher(phoneNumber: string, registeredName: string): string {
  return encrypt(JSON.stringify({
    source: MTN_RECIPIENT_VERIFICATION_SOURCE,
    phoneNumber,
    registeredName,
  }));
}

function storedMtnRecipientVerification(cipher: string | null): { phoneNumber: string; registeredName: string } | null {
  if (!cipher) return null;
  try {
    const value = record(JSON.parse(decrypt(cipher)));
    if (value?.source !== MTN_RECIPIENT_VERIFICATION_SOURCE ||
        typeof value.phoneNumber !== "string" || typeof value.registeredName !== "string") return null;
    const phoneNumber = normalizePlayPawaMtnPhone(value.phoneNumber);
    const registeredName = value.registeredName.trim().replace(/\s+/g, " ");
    return phoneNumber && registeredName ? { phoneNumber, registeredName } : null;
  } catch {
    // Older quotes contain only the supplier-provided name; they are not proof
    // that the new PlayPawa account lookup was shown and confirmed.
    return null;
  }
}

function sameRegisteredName(left: string, right: string): boolean {
  const normalize = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
  return normalize(left) === normalize(right);
}

function responseFor(row: Order) {
  let receipt: QtoneUtilityReceipt | null = null;
  if (row.status === "delivered" && row.deliveryReceiptCipher) {
    receipt = JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt;
  }
  const messages: Record<string, string> = {
    payment_pending: row.paymentStatus === "review"
      ? row.collectionConfirmed && row.collectedAmount !== (row.customerChargeAmount ?? row.amount)
        ? `The provider confirmed a collection different from the requested total. No utility was delivered; QTONE is reviewing the difference.`
        : "Payment needs confirmation. Do not pay again yet. Check later or submit a claim if money was deducted."
      : row.paymentStatus === "succeeded"
        ? "Payment received. The business-account credit is being verified. Do not pay again."
        : row.collectionProvider === "playpawa"
        ? row.providerPaymentTransactionId
          ? "A Mobile Money request is awaiting confirmation. If the check fails, you can choose another payment and claim this reference."
          : "We could not verify this payment. You can try another Mobile Money option; keep your reference if money was deducted."
        : row.providerPaymentTransactionId
          ? "A Mobile Money request is awaiting confirmation. You may choose another payment option if this check fails; keep the reference if both requests complete."
          : "Payment confirmation is delayed. You can start another payment; keep this order reference to claim any deduction.",
    fulfilling: row.efasheExecutionStartedAt && !row.efashePollEndpoint
      ? "Payment received. The service network is still confirming delivery. Use Retry delivery to check the same request. Do not pay again."
      : "Payment confirmed. Your service is being delivered. Your 30 days of QTONE access begin only after delivery succeeds.",
    delivered: "Service delivered. Your 30 days of QTONE access are active in this browser.",
    cancelled: "Purchase cancelled before any payment was requested.",
    payment_failed: "Payment failed. Please try again.",
    delivery_failed: "Payment was received, but service delivery failed. Retry delivery checks the original service request. Do not pay again. If it remains unsuccessful, contact QTONE support with this order reference.",
  };
  return GetQtoneUtilityOrderResponse.parse({
    verticalId: row.verticalId,
    collectionProvider: row.collectionProvider === "paypal" ? "paypal" : "mobile_money",
    paymentRoute: row.collectionProvider === "besoft" ? "alternate_mobile_money" :
      row.collectionProvider === "paypal" ? "paypal" : "mobile_money",
    id: row.id,
    serviceName: row.serviceName,
    providerName: row.providerName,
    amount: row.amount ?? 0,
    totalAmount: row.customerChargeAmount ?? row.amount ?? 0,
    serviceCharge: (row.customerChargeAmount ?? row.amount ?? 0) - (row.amount ?? 0),
    currencyCode: "RWF",
    status: row.status,
    paymentStatus: row.paymentStatus,
    deliveryStatus: row.deliveryStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    accessExpiresAt: row.accessExpiresAt?.toISOString() ?? null,
    message: messages[row.status],
    receipt,
    supportClaimStatus: row.supportClaimStatus,
    supportClaimNote: row.supportClaimNote,
    supportClaimReference: row.supportClaimReference,
    supportClaimedAt: row.supportClaimedAt?.toISOString() ?? null,
    adminSupportNote: row.adminSupportNote,
    adminSupportAt: row.adminSupportAt?.toISOString() ?? null,
  });
}

function bindPlayPawaTransferEvidence(
  evidence: PlayPawaCombinedEvidence["transfers"],
  expected: PlayPawaTransferRequest[],
  beneficiaries: string[] = [],
) {
  return evidence.map((transfer, index) => {
    const allocation = expected[index];
    return allocation ? {
      ...transfer,
      expectedPhone: allocation.phoneNumber,
      expectedAmount: allocation.amount,
      expectedTypeId: allocation.typeId,
      expectedBeneficiary: beneficiaries[index] ?? "main",
    } : transfer;
  });
}

function playPawaAirtimeProof(row: Order) {
  if (!row.playpawaEvidenceCipher) return [];
  try {
    const evidence = JSON.parse(decrypt(row.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence;
    return evidence.transfers.map((transfer, index) => ({
      beneficiary: evidence.expectedTransfers?.[index]?.beneficiary ?? transfer.expectedBeneficiary ?? "main",
      reference: transfer.transactionId ?? transfer.id,
      state: transfer.state,
    }));
  } catch {
    return [];
  }
}

async function updateOrder(id: string, patch: Partial<typeof qtoneUtilityOrdersTable.$inferInsert>): Promise<Order> {
  const [row] = await db.update(qtoneUtilityOrdersTable).set({ ...patch, updatedAt: new Date() })
    .where(eq(qtoneUtilityOrdersTable.id, id)).returning();
  if (!row) throw new Error("Utility order not found.");
  return row;
}

async function responseWithPayment(row: Order) {
  const result = responseFor(row);
  if (row.collectionProvider !== "paypal") return result;
  const id = row.providerPaymentTransactionId?.startsWith("paypal:") ? row.providerPaymentTransactionId.slice(7) : null;
  if (!id) return result;
  const [payment] = await db.select().from(paypalCommerceTable).where(and(
    eq(paypalCommerceTable.id, id), eq(paypalCommerceTable.subjectId, row.id),
  ));
  return { ...result, paypalPaymentId: payment?.id ?? null, paypalAmountMinor: payment?.amountMinor ?? null,
    checkoutUrl: payment?.status === "pending" ? payment.approvalUrl : null };
}

async function reconcilePlayPawaOrder(row: Order): Promise<Order> {
  const waitingForCredits = row.paymentStatus === "succeeded" &&
    ["transfer_pending", "transfer_review"].includes(row.collectionProviderStatus ?? "");
  if ((row.status !== "payment_pending" && !waitingForCredits) || !row.providerPaymentTransactionId || !row.amount) return row;
  let body: unknown;
  try {
    body = await getPlayPawaCollectionStatus(row.providerPaymentTransactionId);
  } catch {
    return row;
  }
  const result = classifyPlayPawaStatus(body, row.providerPaymentTransactionId);
  if (row.playpawaEvidenceCipher &&
      (!row.payerPhoneCipher || playPawaCollectionPayer(body) !== decrypt(row.payerPhoneCipher))) {
    return updateOrder(row.id, { paymentStatus: "review", collectionProviderStatus: "payer_mismatch" });
  }
  const statusPatch = {
    collectionProviderStatus: result.providerStatus,
    collectedAmount: result.collectedAmount,
    collectionConfirmed: result.state === "succeeded",
    updatedAt: new Date(),
  };
  if (result.state === "failed") {
    const [failed] = await db.update(qtoneUtilityOrdersTable).set({
      ...statusPatch, paymentStatus: "failed", status: "payment_failed",
    }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "payment_pending"))).returning();
    return failed ?? row;
  }
  if (result.state === "pending") {
    const [pending] = await db.update(qtoneUtilityOrdersTable).set(statusPatch)
      .where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "payment_pending"))).returning();
    return pending ?? row;
  }
  if (result.state !== "succeeded" || result.collectedAmount !== (row.customerChargeAmount ?? row.amount)) {
    const [review] = await db.update(qtoneUtilityOrdersTable).set({
      ...statusPatch, paymentStatus: "review",
    }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "payment_pending"))).returning();
    return review ?? row;
  }
  if (row.playpawaEvidenceCipher) {
    const evidence = JSON.parse(decrypt(row.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence;
    if (evidence.collectionReference && evidence.collectionReference !== result.transactionId) {
      return updateOrder(row.id, { paymentStatus: "review", collectionProviderStatus: "collection_reference_mismatch" });
    }
    const expectedTransfers = evidence.expectedTransfers ??
      (evidence.expectedPhone && evidence.expectedAmount
        ? [{ phone: evidence.expectedPhone, amount: evidence.expectedAmount, typeId: 1 as const }]
        : []);
    const transfers = await Promise.all(evidence.transfers.map(async (transfer, index) => {
      const expected = expectedTransfers[index];
      if (!transfer.id || !expected) return { ...transfer, state: "review" as const };
      try {
        const classified = classifyPlayPawaTransfer(await getPlayPawaTransferStatus(transfer.id), {
          id: transfer.id, transactionId: transfer.transactionId,
          phone: expected.phone, amount: expected.amount, typeId: expected.typeId,
        });
        return {
          ...classified,
          expectedPhone: expected.phone,
          expectedAmount: expected.amount,
          expectedTypeId: expected.typeId,
          expectedBeneficiary: expected.beneficiary ?? "main",
        };
      } catch { return { ...transfer, state: "pending" as const }; }
    }));
    const complete = expectedTransfers.length > 0 && transfers.length === expectedTransfers.length &&
      transfers.every(t => t.state === "succeeded");
    const review = transfers.length !== expectedTransfers.length ||
      transfers.some(t => t.state === "review" || t.state === "failed");
    row = await updateOrder(row.id, {
      ...statusPatch, playpawaEvidenceCipher: encrypt(JSON.stringify({ ...evidence, transfers })),
      paymentStatus: "succeeded",
      ...(row.status === "payment_pending" ? { status: "fulfilling" } : {}),
      collectionProviderStatus: complete ? result.providerStatus : review ? "transfer_review" : "transfer_pending",
    });
    return row;
  }
  const [confirmed] = await db.update(qtoneUtilityOrdersTable).set({
    ...statusPatch, paymentStatus: "succeeded", status: "fulfilling",
  }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "payment_pending"))).returning();
  return confirmed ?? row;
}

export async function reconcileOrder(original: Order): Promise<Order> {
  let row = original;
  if (row.collectionProvider === "paypal" && row.status === "payment_pending") {
    try {
      await utilityPaypalState(row.id);
      const [current] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, row.id));
      if (current) row = current;
    } catch { return row; }
  }
  const checkingProviderResult = row.status === "payment_pending" ||
    (row.paymentStatus === "succeeded" && row.collectionConfirmed &&
      ((row.collectionProvider === "playpawa" && ["transfer_pending", "transfer_review"].includes(row.collectionProviderStatus ?? "")) ||
       (row.collectionProvider === "besoft" && ["credit_pending", "credit_failed_review"].includes(row.collectionProviderStatus ?? ""))));
  if (checkingProviderResult && row.providerPaymentTransactionId && row.amount) {
    if (row.collectionProvider === "paypal") {
      if (row.status === "payment_pending") return row;
    } else if (row.collectionProvider === "playpawa") {
      row = await reconcilePlayPawaOrder(row);
    } else {
      try {
        const evidence = await readBeSoftCollection(row.providerPaymentTransactionId, row.customerChargeAmount ?? row.amount);
        const status = evidence.status;
        const providerStatus = evidence.debitStatus === "succeeded" && evidence.creditStatus === "failed"
          ? "credit_failed_review"
          : evidence.debitStatus === "succeeded" && evidence.creditStatus !== "succeeded"
            ? "credit_pending" : status ?? "pending";
        if (row.status === "payment_pending" && status === "pending" && evidence.debitStatus === "succeeded") {
          row = await updateOrder(row.id, {
            status: "fulfilling", paymentStatus: "succeeded", collectionConfirmed: true,
            collectedAmount: row.customerChargeAmount ?? row.amount, collectionProviderStatus: providerStatus,
          });
        } else if (row.status === "payment_pending" && (status === "failed" || status === "succeeded")) {
          row = await updateOrder(row.id, {
            paymentStatus: status, collectionProviderStatus: providerStatus,
            collectionConfirmed: status === "succeeded",
            collectedAmount: status === "succeeded" ? row.customerChargeAmount ?? row.amount : null,
            status: status === "succeeded" ? "fulfilling" : "payment_failed",
          });
          if (row.status === "payment_failed") return row;
        } else if (row.paymentStatus === "succeeded" && row.collectionConfirmed) {
          row = await updateOrder(row.id, { collectionProviderStatus: providerStatus });
        }
      } catch {
        return row;
      }
    }
  }
  if (row.collectionConfirmed && row.paymentStatus === "succeeded" && row.companyPolicyCipher) {
    await db.transaction(tx => recordCompanyUtilitySale(tx, row, playPawaAirtimeProof(row)));
  }
  if (row.status !== "fulfilling" || row.paymentStatus !== "succeeded" || !row.amount) return row;
  if (!row.efasheExecutionStartedAt) {
    const bundleOptions = row.amountOptions.filter(option => option.bundleId);
    const selected = bundleOptions.filter(option => option.selected);
    const needsBundle = utilityRequiresBundleSelection(row.verticalId, row.serviceName);
    if ((needsBundle && !bundleOptions.length) || (bundleOptions.length &&
      (selected.length !== 1 || selected[0].extraInfoKey !== "bundle_id" || selected[0].amount !== row.amount ||
        (isStarTimesService(row.verticalId, row.serviceName) && !isStarTimesBouquetOption(selected[0]))))) {
      return updateOrder(row.id, { status: "delivery_failed", deliveryStatus: "failed" });
    }
    // Only one worker/request may submit the vend. The supplier trxId is its idempotency key.
    const [claimed] = await db.update(qtoneUtilityOrdersTable).set({
      efasheExecutionStartedAt: new Date(), updatedAt: new Date(),
    }).where(and(
      eq(qtoneUtilityOrdersTable.id, row.id),
      eq(qtoneUtilityOrdersTable.status, "fulfilling"),
      eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
      isNull(qtoneUtilityOrdersTable.efasheExecutionStartedAt),
    )).returning();
    if (!claimed) return row;
    row = claimed;
    try {
      const result = await executeEfasheVend({
        trxId: row.efasheTransactionId,
        verticalId: row.verticalId,
        customerAccountNumber: decrypt(row.serviceAccountCipher),
        amount: row.amount!,
        deliveryMethodId: row.deliveryMethodId,
        deliverTo: row.deliveryMethodId === "sms" && row.payerPhoneCipher ? decrypt(row.payerPhoneCipher) : "",
        ...(selected[0]?.bundleId ? { extraInfo: { bundle_id: selected[0].bundleId } } : {}),
      });
      row = await updateOrder(row.id, { efashePollEndpoint: result.pollEndpoint });
    } catch (error) {
      if (error instanceof EfasheUnavailableError && error.statusCode !== null && [400, 401, 403, 404, 412, 422, 424].includes(error.statusCode)) {
        return updateOrder(row.id, { status: "delivery_failed", deliveryStatus: "failed" });
      }
      // The supplier may have accepted a timed-out request. Fall through to
      // poll the same trxId immediately; never create another debit or vend.
    }
  }
  try {
    const result = await getEfasheVendStatus(row.efasheTransactionId);
    if (result.trxId !== row.efasheTransactionId || result.amount !== row.amount || result.currency !== "RWF") return row;
    if (result.trxStatusId === "failed" || result.trxStatusId === "timedout") {
      const [failed] = await db.update(qtoneUtilityOrdersTable).set({
        status: "delivery_failed", deliveryStatus: "failed", updatedAt: new Date(),
      }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "fulfilling"))).returning();
      if (failed) return failed;
      // A concurrent success must not be overwritten by a stale failure check.
      const [current] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, row.id));
      return current ?? row;
    }
    if (result.trxStatusId === "successful") {
      const receipt: QtoneUtilityReceipt = {
        ...(row.verticalId === "electricity" ? { ebmInvoice: result.ebmInvoice, ebmCheckedAt: new Date().toISOString() } : {}),
        accountName: result.customerAccountName || null,
        voucher: result.spVendInfo.voucher || null,
        receiptNumber: result.spVendInfo.receiptNo || null,
        units: result.spVendInfo.units || null,
        unitsWorth: result.spVendInfo.unitsWorth || null,
      };
      const [delivered] = await db.transaction(async (tx) => {
        const [updated] = await tx.update(qtoneUtilityOrdersTable).set({
          status: "delivered", deliveryStatus: "succeeded",
          accessExpiresAt: qtoneUtilityAccessExpiresAt(),
          deliveryReceiptCipher: encrypt(JSON.stringify(receipt)), updatedAt: new Date(),
        }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "fulfilling"))).returning();
        if (!updated || !updated.amount) return [updated];

        const systemActor = "qtone-utility-fulfillment";
        const companySnapshot = await recordCompanyUtilitySale(tx, updated, playPawaAirtimeProof(updated));
        await tx.insert(qtoneEligibleSalesTable).values({
          countryCode: "RW",
          currencyCode: "RWF",
          supplierCode: "efashe",
          productCode: updated.verticalId,
          providerTransactionId: updated.efasheTransactionId,
          saleAmountMinor: updated.amount,
          commissionAmountMinor: 0,
          companyPolicyVersion: companySnapshot?.policyVersion ?? null,
          creatorAllocationBps: companySnapshot
            ? ["airtime", "voiceDataBundle"].includes(companySnapshot.category)
              ? companySnapshot.config.airtimeAllocationBps?.creator ?? 0
              : ["rra", "other"].includes(companySnapshot.category) ? 0 : companySnapshot.config.creatorContributionBps
            : 4000,
          saleStatus: "eligible",
          commissionStatus: "pending",
          occurredAt: new Date(),
          sourceReference: updated.providerPaymentTransactionId,
          adminNote: "Mobile Money payment confirmed and eFashe service delivery succeeded.",
          createdBy: systemActor,
          updatedBy: systemActor,
        }).onConflictDoNothing({
          target: [qtoneEligibleSalesTable.supplierCode, qtoneEligibleSalesTable.providerTransactionId],
        }).returning();

        const [rule] = await tx.insert(qtoneRewardRulesTable).values({
          countryCode: "RW",
          currencyCode: "RWF",
          currencyExponent: 0,
          supplierCode: "efashe",
          productCode: updated.verticalId,
          productLabel: updated.serviceName,
          allocationBasis: "confirmed_commission",
          supplierCommissionBps: 0,
          customerCashbackBps: 0,
          creatorPoolBps: 4000,
          qtoneRevenueBps: 0,
          enabled: true,
          createdBy: systemActor,
          updatedBy: systemActor,
        }).onConflictDoNothing({
          target: [
            qtoneRewardRulesTable.countryCode,
            qtoneRewardRulesTable.supplierCode,
            qtoneRewardRulesTable.productCode,
          ],
        }).returning();

        if (rule) {
          await tx.insert(qtoneAdminAuditTable).values({
            actorId: systemActor,
            action: "utility_reward_rule_created",
            entityType: "reward_rule",
            entityId: rule.id,
            beforeState: null,
            afterState: rule,
            note: "Created the default 2% QTONE creator pool rule for a delivered Rwanda eFashe service. Administrators can edit it.",
          });
        }
        return [updated];
      });
      if (delivered) return delivered;
      const [current] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, row.id)).limit(1);
      return current ?? row;
    }
  } catch {
    // An uncertain status must remain pending, never be represented as delivery or trigger another charge.
  }
  return row;
}

router.get("/qtone/utilities/catalog", async (_req, res): Promise<void> => {
  try {
    const services = await getEfasheActiveRwandaServices();
    res.setHeader("Cache-Control", "private, max-age=60");
    res.json(GetQtoneUtilityCatalogResponse.parse({
      playpawaAvailable: playPawaConfigured() && /^2507\d{8}$/.test((await mainCollectionNumber()).replace(/^\+/, "")),
      besoftAvailable: await beSoftCollectionAvailable("RW"),
      paypalAvailable: commercePaypalReady("qtone"),
      services: services.map(service => ({ verticalId: service.id, name: service.name })),
      checkedAt: new Date().toISOString(),
    }));
  } catch {
    res.status(503).json({ error: "The live service catalog is temporarily unavailable. No payment has been started." });
  }
});

router.post("/qtone/utilities/validate", requireQtoneAuth, async (req, res): Promise<void> => {
  try {
    if (!allowed(req, res)) return;
    const parsed = ValidateQtoneUtilityBody.safeParse(req.body);
    if (!parsed.success || !/^[+A-Za-z0-9][A-Za-z0-9 ./_-]{2,79}$/.test(parsed.data.customerAccountNumber.trim())) {
      res.status(400).json({ error: "Choose a service and enter its valid phone, meter, decoder or account reference." });
      return;
    }
    const account = parsed.data.customerAccountNumber.trim();
    const service = (await getEfasheActiveRwandaServices()).find(item => item.id === parsed.data.verticalId);
    if (!service) {
      res.status(400).json({ error: "This service is not active in the supplier catalog." });
      return;
    }
    const validation = await validateEfasheVend(service.id, account);
    const details = quoteDetails(validation);
    const isStarTimes = isStarTimesService(service.id, service.name, validation.pdtName, validation.svcProviderName);
    if (isStarTimes && (!details || !details.amountOptions.some(isStarTimesBouquetOption))) {
      res.status(409).json({
        error: "The supplier did not return a selectable daily, weekly or monthly StarTimes bouquet. No payment was started.",
        paymentStarted: false,
      });
      return;
    }
    if (!details || validation.verticalId !== service.id) {
      res.status(409).json({ error: "This service currently has no available purchase option. No payment has been started." });
      return;
    }
    const mtnRecipientRequired = requiresMtnAirtimeAccountVerification({
      verticalId: service.id,
      serviceName: service.name,
      productName: validation.pdtName,
      providerName: validation.svcProviderName,
      recipientPhone: account,
    });
    let verifiedMtnRecipient: Awaited<ReturnType<typeof getPlayPawaAccountBasicInfo>> | null = null;
    if (mtnRecipientRequired) {
      const mtnPhone = normalizePlayPawaMtnPhone(account);
      if (!mtnPhone) {
        res.status(400).json({ error: "Enter a valid Rwanda MTN recipient number. No payment has been started.", paymentStarted: false });
        return;
      }
      try {
        verifiedMtnRecipient = await getPlayPawaAccountBasicInfo(mtnPhone);
      } catch {
        res.status(503).json({
          error: "We could not verify this MTN number. Check the number or try again later; no payment has been started.",
          paymentStarted: false,
        });
        return;
      }
    }
    const recipientName = verifiedMtnRecipient?.registeredName || validation.customerAccountName?.trim() || null;
    const id = randomUUID();
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(Date.now() + 10 * 60_000);
    await db.insert(qtoneUtilityOrdersTable).values({
      id, userId: await getQtoneUserId(req) ?? null,
      receiptTokenHash: hash(`${id}:${token}`),
      verticalId: service.id, serviceName: service.name,
      providerName: validation.svcProviderName || validation.pdtName,
      productId: validation.pdtId, productName: validation.pdtName,
      deliveryMethodId: details.deliveryMethodId,
      pricingType: validation.vendUnitId, minAmount: details.minAmount,
      maxAmount: details.maxAmount, amountOptions: details.amountOptions,
      availableTrxBalance: Math.min(2_147_483_647, Math.max(0, Math.floor(validation.availTrxBalance))),
      serviceAccountCipher: encrypt(account), maskedServiceAccount: masked(account),
      recipientNameCipher: verifiedMtnRecipient
        ? recipientVerificationCipher(verifiedMtnRecipient.phoneNumber, verifiedMtnRecipient.registeredName)
        : recipientName ? encrypt(recipientName) : null,
      efasheTransactionId: validation.trxId, quoteExpiresAt: expires,
    });
    setReceipt(req, res, id, token);
    res.json(ValidateQtoneUtilityResponse.parse({
      quoteId: id, serviceName: service.name,
      productName: validation.pdtName,
      providerName: validation.svcProviderName || validation.pdtName,
      recipientName,
      mtnRecipientVerified: !!verifiedMtnRecipient,
      mtnRecipientPhone: verifiedMtnRecipient?.phoneNumber ?? null,
      pricingType: validation.vendUnitId, minAmount: details.minAmount,
      maxAmount: details.maxAmount, amountOptions: details.amountOptions,
      stockAvailable: true, currencyCode: "RWF", expiresAt: expires.toISOString(),
    }));
  } catch {
    res.status(503).json({ error: "The supplier could not validate this account. Check the reference and try again. You have not been charged." });
  }
});

router.get("/qtone/utilities/orders/:orderId/charge-quote", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!allowed(req, res)) return;
  const amount = Number(req.query.amount);
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 2_000_000_000 || !/^[a-f0-9-]{36}$/i.test(req.params.orderId)) {
    res.status(400).json({ error: "Choose a valid whole-RWF service amount." }); return;
  }
  const order = await receiptOrder(req, req.params.orderId);
  if (!order || order.status !== "quoted" || order.quoteExpiresAt.getTime() <= Date.now() || !utilityAmountAllowed(order, amount)) {
    res.status(409).json({ error: "Validate the service and choose an available amount again." }); return;
  }
  if (!utilitySupplierBalanceAvailable(order.availableTrxBalance, amount)) {
    res.status(503).json({ error: UTILITY_UNAVAILABLE_MESSAGE, paymentStarted: false }); return;
  }
  res.json((await utilityCompanyCharge(order, amount)).quote);
});

router.post("/qtone/utilities/orders/:orderId/cancel", requireQtoneAuth, async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  const params = CancelQtoneUtilityOrderParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "A valid purchase reference is required." }); return; }
  const row = await receiptOrder(req, params.data.orderId);
  if (!row || row.userId !== await getQtoneUserId(req)) {
    res.status(404).json({ error: "Purchase not found for your account and receipt." }); return;
  }
  if (row.status === "cancelled") { res.json(responseFor(row)); return; }
  if (!utilityCancellationAllowed(row)) {
    res.status(409).json({ error: "Payment has already been requested or received. Decline the Mobile Money prompt on your phone to cancel. If money was deducted, do not pay again; this purchase needs reconciliation." }); return;
  }
  const [cancelled] = await db.update(qtoneUtilityOrdersTable).set({
    status: "cancelled", updatedAt: new Date(),
  }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "quoted"),
    eq(qtoneUtilityOrdersTable.paymentStatus, "pending"), eq(qtoneUtilityOrdersTable.collectionConfirmed, false),
    isNull(qtoneUtilityOrdersTable.providerPaymentTransactionId),
    isNull(qtoneUtilityOrdersTable.efasheExecutionStartedAt))).returning();
  if (!cancelled) {
    res.status(409).json({ error: "Payment has already been requested or received. Decline the Mobile Money prompt on your phone to cancel. Do not pay again; this order stays tracked until the provider confirms the outcome." });
    return;
  }
  res.json(responseFor(cancelled));
});

router.post("/qtone/utilities/orders", requireQtoneAuth, async (req, res): Promise<void> => {
  let debitAttempted = false;
  try {
    if (!allowed(req, res)) return;
    const parsed = StartQtoneUtilityOrderBody.safeParse(req.body);
    const phone = parsed.success ? normalizeRwandaPhone(parsed.data.payerPhone) : null;
    if (!parsed.success || !phone) {
      res.status(400).json({ error: "Enter a valid Rwanda MTN Mobile Money number and permitted amount." });
      return;
    }
    const requestedProvider = parsed.data.paymentProvider ?? "mobile_money";
    let paymentProvider: "playpawa" | "besoft" | "paypal" =
      requestedProvider === "paypal" ? "paypal" :
        requestedProvider === "besoft" ? "besoft" : "playpawa";
    let playpawaPayee = "";
    if (paymentProvider === "playpawa") {
      const configuredPayee = (await mainCollectionNumber()).replace(/^\+/, "");
      if (playPawaConfigured() && /^2507\d{8}$/.test(configuredPayee)) {
        playpawaPayee = configuredPayee;
      } else {
        res.status(503).json({ error: "Mopay Mobile Money is temporarily unavailable. No payment was started.", paymentStarted: false });
        return;
      }
    }
    let row = await receiptOrder(req, parsed.data.quoteId);
    if (!row) {
      res.status(404).json({ error: "This quote is not available in this browser. Validate the service again." });
      return;
    }
    if (row.userId !== await getQtoneUserId(req)) {
      res.status(409).json({
        error: "Start a new quote in your own member account. No payment has started.",
        paymentStarted: false,
      });
      return;
    }
    if (row.status !== "quoted") {
      if (row.status === "cancelled") {
        res.status(409).json({ error: "This purchase was cancelled. Start a new quote.", paymentStarted: false }); return;
      }
      res.status(202).json(await responseWithPayment(row));
      return;
    }
    if (row.quoteExpiresAt.getTime() < Date.now() || !utilityAmountAllowed(row, parsed.data.amount)) {
      res.status(409).json({ error: "The quote expired or the amount is not permitted. Validate the service again." });
      return;
    }
    let quotedBundle = utilitySelectedBundle(row.amountOptions, parsed.data.bundleId, parsed.data.amount);
    const isStarTimes = isStarTimesService(row.verticalId, row.serviceName);
    if (isStarTimes && !isStarTimesBouquetOption(quotedBundle)) quotedBundle = null;
    if (utilityRequiresBundleSelection(row.verticalId, row.serviceName) && !quotedBundle) {
      res.status(409).json({ error: isStarTimes
        ? "Choose a daily, weekly or monthly StarTimes bouquet and validate the decoder again. No payment was started."
        : "Choose an available bundle and validate the number again. No payment was started." });
      return;
    }
    if (paymentProvider === "besoft" && !await beSoftCollectionAvailable("RW")) {
      res.status(503).json({ error: "Mobile Money is temporarily unavailable. No payment was started.", paymentStarted: false });
      return;
    }
    const serviceAccount = decrypt(row.serviceAccountCipher);
    const mtnRecipientRequired = requiresMtnAirtimeAccountVerification({
      verticalId: row.verticalId,
      serviceName: row.serviceName,
      productName: row.productName,
      providerName: row.providerName,
      recipientPhone: serviceAccount,
    });
    const savedMtnRecipient = mtnRecipientRequired
      ? storedMtnRecipientVerification(row.recipientNameCipher)
      : null;
    if (mtnRecipientRequired && parsed.data.recipientConfirmed !== true) {
      res.status(409).json({
        error: "Confirm the verified MTN recipient name and number before paying. No payment was started.",
        paymentStarted: false,
      });
      return;
    }
    if (mtnRecipientRequired && !savedMtnRecipient) {
      res.status(409).json({
        error: "Verify the MTN recipient again and review the registered name before paying. No payment was started.",
        paymentStarted: false,
      });
      return;
    }
    // Refresh stock, permitted amount and supplier float immediately before requesting customer money.
    const validation = await validateEfasheVend(row.verticalId, serviceAccount);
    if (!utilitySupplierBalanceAvailable(validation.availTrxBalance, parsed.data.amount)) {
      // Also invalidate the earlier preview so the customer cannot keep approving
      // a quote whose supplier float has since been spent.
      await updateOrder(row.id, {
        availableTrxBalance: Number.isFinite(validation.availTrxBalance)
          ? Math.max(0, Math.floor(validation.availTrxBalance)) : 0,
      });
      res.status(503).json({ error: UTILITY_UNAVAILABLE_MESSAGE, paymentStarted: false });
      return;
    }
    if (mtnRecipientRequired && savedMtnRecipient) {
      let currentMtnRecipient: Awaited<ReturnType<typeof getPlayPawaAccountBasicInfo>>;
      try {
        currentMtnRecipient = await getPlayPawaAccountBasicInfo(serviceAccount);
      } catch {
        res.status(503).json({
          error: "We could not recheck this MTN recipient. No payment was started; try again later.",
          paymentStarted: false,
        });
        return;
      }
      if (currentMtnRecipient.phoneNumber !== savedMtnRecipient.phoneNumber ||
          !sameRegisteredName(currentMtnRecipient.registeredName, savedMtnRecipient.registeredName)) {
        res.status(409).json({
          error: "The registered recipient details changed. Validate the number again and confirm the updated name. No payment was started.",
          paymentStarted: false,
        });
        return;
      }
    } else if (["airtime", "ers"].includes(row.verticalId) &&
        utilityRecipientNameChanged(row.recipientNameCipher ? decrypt(row.recipientNameCipher) : null, validation.customerAccountName)) {
      res.status(409).json({ error: "The recipient name has changed since your quote. Validate the number again and review the updated details. No payment was started." });
      return;
    }
    const details = quoteDetails(validation);
    const currentBundle = details && utilitySelectedBundle(details.amountOptions, parsed.data.bundleId, parsed.data.amount);
    if (!details || validation.verticalId !== row.verticalId || validation.pdtId !== row.productId ||
      (utilityRequiresBundleSelection(row.verticalId, row.serviceName) &&
        (!currentBundle || currentBundle.extraInfoKey !== "bundle_id" ||
          (isStarTimes && !isStarTimesBouquetOption(currentBundle)))) ||
      !utilityAmountAllowed(
        { ...details, pricingType: validation.vendUnitId },
        parsed.data.amount,
        utilityRequiresBundleSelection(row.verticalId, row.serviceName),
      )) {
      res.status(409).json({ error: "The supplier cannot currently fulfil this amount. You have not been charged. Choose another service or try later." });
      return;
    }
    if (["airtime", "ers"].includes(row.verticalId) && paymentProvider === "paypal") {
      res.status(409).json({ error: "Airtime and voice/data bundles require Mobile Money so cashback and payment shares can be sent together.", paymentStarted: false });
      return;
    }
    const companyCharge = await utilityCompanyCharge(
      row, parsed.data.amount, paymentProvider === "paypal" ? "paypal" : "mobile_money",
    );
    const directSplitRequired = !!companyCharge.snapshotCipher &&
      ["electricity", "startimes"].includes(companyCharge.quote.category);
    if (paymentProvider === "paypal" && directSplitRequired) {
      res.status(409).json({ error: "Electricity and StarTimes cashback and fund credits require Mobile Money. No payment was started.", paymentStarted: false });
      return;
    }
    const configuredUtilityCredits = utilityPaymentCreditsFromSnapshot(companyCharge.snapshotCipher, parsed.data.amount, phone, row.id);
    const utilityCredits = paymentProvider === "paypal" ? null : configuredUtilityCredits;
    if (["airtime", "ers"].includes(row.verticalId) && !utilityCredits) {
      res.status(503).json({ error: "Mobile Money cashback is temporarily unavailable. No payment was taken; please try again later.", paymentStarted: false });
      return;
    }
    if (directSplitRequired && !utilityCredits) {
      res.status(503).json({ error: "Utility cashback and fund credits are temporarily unavailable. No payment was taken; please try again later.", paymentStarted: false });
      return;
    }
    const expectedTransferBeneficiaries = paymentProvider === "playpawa"
      ? utilityCredits?.map(credit => credit.beneficiary) ?? ["main"]
      : [];
    const expectedTransfers: PlayPawaTransferRequest[] = paymentProvider === "playpawa"
      ? (utilityCredits?.map(credit => ({
          phoneNumber: credit.phone, typeId: credit.typeId, amount: credit.amount, message: credit.message,
        })) ?? [{
          phoneNumber: playpawaPayee, typeId: 1, amount: companyCharge.quote.totalAmount,
          message: `QTONE ${row.id}`,
        }])
      : [];
    if (companyCharge.quote.policyVersion > 0 && parsed.data.policyVersion !== companyCharge.quote.policyVersion) {
      res.status(409).json({ error: "Payment rules changed. Review the updated total before approving. No payment has started." }); return;
    }
    const paypalQuote = paymentProvider === "paypal" ? await requirePaypalUtilityQuote(
      parsed.data.paypalQuoteId, (await getQtoneUserId(req))!, row.id,
      companyCharge.quote.totalAmount, parsed.data.amount, companyCharge.quote.policyVersion,
    ) : null;
    if (paypalQuote && !commercePaypalReady("qtone")) {
      res.status(503).json({ error: "PayPal is temporarily unavailable.", paymentStarted: false }); return;
    }
    const [claimed] = await db.update(qtoneUtilityOrdersTable).set({
      status: "payment_pending", amount: parsed.data.amount,
      customerChargeAmount: companyCharge.quote.totalAmount, companyPolicyCipher: companyCharge.snapshotCipher,
      payerPhoneCipher: encrypt(phone), maskedPaymentPhone: masked(phone),
      collectionProvider: paymentProvider,
      ...(paypalQuote ? { providerPaymentTransactionId: `paypal:${paypalQuote.id}` } : {}),
      playpawaEvidenceCipher: paymentProvider === "playpawa" ? encrypt(JSON.stringify({
        expectedPhone: playpawaPayee, expectedAmount: companyCharge.quote.totalAmount,
        expectedTransfers: expectedTransfers.map(({ phoneNumber, amount, typeId }, index) => ({
          phone: phoneNumber, amount, typeId, beneficiary: expectedTransferBeneficiaries[index] ?? "main",
        })),
        transfers: [],
      } satisfies PlayPawaCombinedEvidence)) : null,
      efasheTransactionId: validation.trxId,
      deliveryMethodId: details.deliveryMethodId, updatedAt: new Date(),
      ...(currentBundle?.label ? { productName: `${validation.pdtName} · ${currentBundle.label}` } : {}),
      amountOptions: details.amountOptions.map(option => ({ ...option,
        ...(option.bundleId ? { selected: option.bundleId === parsed.data.bundleId } : {}) })),
    }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "quoted"))).returning();
    if (!claimed) {
      const current = await receiptOrder(req, row.id);
      if (!current) throw new Error("Order disappeared.");
      res.status(202).json(await responseWithPayment(current));
      return;
    }
    row = claimed;
    debitAttempted = true;
    try {
      if (paypalQuote) {
        const checkout = await createPaypalUtilityCheckout(paypalQuote);
        row = await updateOrder(row.id, {
          providerPaymentTransactionId: `paypal:${checkout.id}`, collectionProviderStatus: "paypal_approval_pending",
        });
        res.status(202).json({ ...responseFor(row), checkoutUrl: checkout.approvalUrl, paypalPaymentId: checkout.id });
        return;
      } else if (paymentProvider === "playpawa") {
        try {
          const collection = await requestPlayPawaCollectionTransfer({
            phoneNumber: phone, amount: row.customerChargeAmount ?? row.amount!,
            transfers: expectedTransfers, message: `QTONE ${row.id}`,
          });
          row = await updateOrder(row.id, {
            providerPaymentTransactionId: collection.transactionId,
            collectionProviderStatus: collection.providerStatus,
            playpawaEvidenceCipher: encrypt(JSON.stringify({
              collectionReference: collection.collectionReference,
              expectedPhone: playpawaPayee,
              expectedAmount: row.customerChargeAmount ?? row.amount!,
              expectedTransfers: expectedTransfers.map(({ phoneNumber, amount, typeId }, index) => ({
                phone: phoneNumber, amount, typeId, beneficiary: expectedTransferBeneficiaries[index] ?? "main",
              })),
              transfers: bindPlayPawaTransferEvidence(collection.transfers, expectedTransfers, expectedTransferBeneficiaries),
            } satisfies PlayPawaCombinedEvidence)),
          });
        } catch (providerFailure) {
          if (!playPawaRejectedBeforeCollection(providerFailure)) throw providerFailure;
          // PlayPawa explicitly rejected before creating a collection. No charge
          // was started; the member may explicitly retry Mopay later.
          row = await updateOrder(row.id, {
            status: "payment_failed", paymentStatus: "failed",
            collectionProviderStatus: "provider_rejected_no_collection",
            playpawaEvidenceCipher: null,
          });
          res.status(202).json({
            ...responseFor(row),
            paymentStarted: false,
            error: "Mopay Mobile Money declined the request before starting a payment. No payment was taken; please try again later.",
          });
          return;
        }
      } else {
        const collection = await submitBeSoftCollection({
          payer: phone, amount: row.customerChargeAmount ?? row.amount!, currency: "RWF", country: "RW",
          key: `qtone-utility-${row.id}`,
          ...(utilityCredits ? { credits: utilityCredits.map(credit => ({
            beneficiary: credit.beneficiary, payee: credit.phone,
            amount: credit.amount, description: credit.message,
          })) } : {}),
        });
        row = await updateOrder(row.id, {
          providerPaymentTransactionId: findTransactionId(collection),
          collectionProviderStatus: findProviderStatus(collection),
        });
      }
    } catch (error) {
      const statusCode = error && typeof error === "object" && "statusCode" in error &&
        typeof error.statusCode === "number" ? error.statusCode : null;
      const providerError = paymentProvider === "playpawa" && error instanceof PlayPawaRequestError ? error : null;
      const rejectedBeforeCharge = paymentProvider === "besoft" &&
        [400, 401, 403, 404, 422].includes(statusCode ?? -1);
      if (providerError?.payeeAuthorizationBlocked) {
        req.log.warn({ provider: "playpawa", statusCode, failure: "payee_authorization_blocked" },
          "Mopay revenue-share payee requires provider authorization; collection remains under review");
      }
      row = await updateOrder(row.id, {
        ...(rejectedBeforeCharge ? { status: "payment_failed", paymentStatus: "failed" } : { paymentStatus: "review" }),
        collectionProviderStatus: rejectedBeforeCharge
          ? "provider_rejected_no_charge"
          : providerError?.payeeAuthorizationBlocked
            ? "payee_authorization_blocked_requires_reconciliation"
            : statusCode ? `HTTP_${statusCode}_requires_reconciliation` : "submission_outcome_unknown",
        ...(providerError ? {
          providerPaymentTransactionId: providerError.collectionId,
          playpawaEvidenceCipher: encrypt(JSON.stringify({
            submissionBody: providerError.providerBody, expectedPhone: playpawaPayee,
            collectionReference: providerError.collectionReference,
            expectedAmount: row.customerChargeAmount ?? row.amount!, transfers: providerError.transfers,
          } satisfies PlayPawaCombinedEvidence)),
        } : {}),
      });
    }
    res.status(202).json(await responseWithPayment(row));
  } catch {
    res.status(503).json({
      paymentStarted: debitAttempted,
      error: debitAttempted
        ? "Checkout could not be confirmed. You may choose another payment option; the first request may still complete. Keep this order reference if you were charged."
        : "Checkout is temporarily unavailable. No payment was started; please try again later.",
    });
  }
});

router.get("/qtone/utilities/orders/:orderId/account", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  if (resolvePlatformMarket(req) !== "qtone") { res.status(404).json({ error: "QTONE account setup is unavailable here." }); return; }
  const parsed = GetQtoneUtilityOrderParams.safeParse(req.params);
  const row = parsed.success ? await receiptOrder(req, parsed.data.orderId) : null;
  if (!row || row.status !== "delivered" || row.paymentStatus !== "succeeded" || !row.payerPhoneCipher) {
    res.status(404).json({ error: "A confirmed utility receipt is required." }); return;
  }
  const userId = await getQtoneUserId(req);
  // Account-first purchases belong to the signed-in buyer, independently of
  // the wallet paying or the phone/meter receiving the service.
  res.json({ linked: !!userId && row.userId === userId });
});

router.post("/qtone/utilities/orders/:orderId/account/code", async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  if (resolvePlatformMarket(req) !== "qtone") { res.status(404).json({ error: "QTONE account setup is unavailable here." }); return; }
  const parsed = GetQtoneUtilityOrderParams.safeParse(req.params);
  const row = parsed.success ? await receiptOrder(req, parsed.data.orderId) : null;
  if (!row || row.status !== "delivered" || row.paymentStatus !== "succeeded" || !row.payerPhoneCipher) {
    res.status(404).json({ error: "Complete your utility purchase first." }); return;
  }
  if (row.userId) {
    res.status(409).json({ error: "This purchase is already linked to its member account. Sign in to that account to continue." }); return;
  }
  try {
    const result = await createQtonePhoneChallenge({
      phone: decrypt(row.payerPhoneCipher), ip: req.ip ?? "unknown",
      linkUserId: await getQtoneUserId(req), utilityOrderId: row.id,
    });
    res.status("error" in result ? result.status ?? 503 : 202).json(result);
  } catch {
    res.status(503).json({ error: "The SMS code could not be sent. Please try again later." });
  }
});

router.get("/qtone/utilities/payment-checks", requireQtoneAuth, async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  if (resolvePlatformMarket(req) !== "qtone") { res.status(404).json({ error: "QTONE payment checks are unavailable here." }); return; }
  const userId = await getQtoneUserId(req);
  if (!userId) { res.status(401).json({ error: "QTONE sign-in required." }); return; }
  try {
    const rows = await db.select().from(qtoneUtilityOrdersTable).where(and(
      eq(qtoneUtilityOrdersTable.userId, userId),
      inArray(qtoneUtilityOrdersTable.status, ["payment_pending", "payment_failed"]),
      inArray(qtoneUtilityOrdersTable.paymentStatus, ["pending", "failed", "review"]),
      eq(qtoneUtilityOrdersTable.collectionConfirmed, false),
    )).orderBy(desc(qtoneUtilityOrdersTable.updatedAt)).limit(20);
    res.json(GetQtoneUtilityPaymentChecksResponse.parse(rows.map(responseFor)));
  } catch {
    res.status(503).json({ error: "Saved payment checks are temporarily unavailable." });
  }
});

router.get("/qtone/utilities/orders/:orderId", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = GetQtoneUtilityOrderParams.safeParse(req.params);
  if (!parsed.success) { res.status(404).json({ error: "Purchase not found." }); return; }
  try {
    let row = await receiptOrder(req, parsed.data.orderId);
    if (!row || row.status === "quoted") { res.status(404).json({ error: "Purchase not found for this browser receipt." }); return; }
    if (!row.lastProviderCheckAt || row.lastProviderCheckAt.getTime() < Date.now() - 10_000) {
      await updateOrder(row.id, { lastProviderCheckAt: new Date() });
      row = await reconcileOrder(row);
    }
    if (row.status === "delivered" && row.accessExpiresAt && row.accessExpiresAt.getTime() > Date.now()) {
      setQtonePaidAccessCookie(req, res, row.id, row.accessExpiresAt);
    }
    startAutomaticReceiptSms(req, row);
    res.json(await responseWithPayment(row));
  } catch {
    res.status(503).json({ error: "Order status is temporarily unavailable. You may choose another payment option; the first request may still complete. Keep this order reference if you were charged." });
  }
});

router.post("/qtone/utilities/orders/:orderId/claim", requireQtoneAuth, async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  const params = GetQtoneUtilityOrderParams.safeParse(req.params);
  const body = ClaimQtoneUtilityPaymentBody.safeParse(req.body);
  if (!params.success || !body.success || body.data.note.trim().length < 5) {
    res.status(400).json({ error: "Add a short note about the deduction and try again." });
    return;
  }
  const row = await receiptOrder(req, params.data.orderId);
  if (!row || row.userId !== await getQtoneUserId(req)) {
    res.status(404).json({ error: "Purchase not found for your account." });
    return;
  }
  if (!["payment_pending", "payment_failed"].includes(row.status) ||
      !["pending", "failed", "review"].includes(row.paymentStatus) || row.collectionConfirmed) {
    res.status(409).json({ error: "This purchase does not need a payment claim." });
    return;
  }
  const [updated] = await db.update(qtoneUtilityOrdersTable).set({
    supportClaimStatus: "open",
    supportClaimNote: body.data.note.trim(),
    supportClaimReference: body.data.paymentReference?.trim().slice(0, 120) || null,
    supportClaimedAt: new Date(),
    updatedAt: new Date(),
  }).where(and(
    eq(qtoneUtilityOrdersTable.id, row.id),
    inArray(qtoneUtilityOrdersTable.status, ["payment_pending", "payment_failed"]),
    inArray(qtoneUtilityOrdersTable.paymentStatus, ["pending", "failed", "review"]),
    eq(qtoneUtilityOrdersTable.collectionConfirmed, false),
  )).returning();
  if (!updated) { res.status(409).json({ error: "Payment confirmation changed. Refresh this purchase before submitting a claim." }); return; }
  res.json(await responseWithPayment(updated));
});

router.post("/qtone/admin/utilities/orders/:orderId/reconcile", requireQtoneAdmin, async (req, res): Promise<void> => {
  const params = GetQtoneUtilityOrderParams.safeParse(req.params);
  const body = ReconcileQtoneUtilityOrderManuallyBody.safeParse(req.body);
  if (!params.success || !body.success || body.data.note.trim().length < 5) {
    res.status(400).json({ error: "A decision and detailed support note are required." });
    return;
  }
  if (body.data.decision === "payment_confirmed" && !body.data.providerReference?.trim()) {
    res.status(400).json({ error: "Enter the verified provider transaction reference before confirming payment." });
    return;
  }
  const adminId = await getQtoneUserId(req);
  if (!adminId) { res.status(401).json({ error: "Administrator sign-in is required." }); return; }

  try {
    const updated = await db.transaction(async tx => {
      const [row] = await tx.select().from(qtoneUtilityOrdersTable)
        .where(eq(qtoneUtilityOrdersTable.id, params.data.orderId)).for("update").limit(1);
      if (!row) return { error: "not_found" as const };
      if (!["payment_pending", "payment_failed"].includes(row.status) ||
          !["pending", "failed", "review"].includes(row.paymentStatus) ||
          row.collectionConfirmed || row.efasheExecutionStartedAt) return { error: "conflict" as const };

      const now = new Date();
      const decision = body.data.decision;
      const patch = decision === "payment_confirmed"
        ? {
            paymentStatus: "succeeded" as const,
            collectionConfirmed: true,
            collectedAmount: row.customerChargeAmount ?? row.amount,
            status: "fulfilling" as const,
            collectionProviderStatus: "admin_manual_confirmed",
            adminEvidenceReference: body.data.providerReference!.trim().slice(0, 120),
            supportClaimStatus: "resolved" as const,
          }
        : decision === "no_payment"
          ? {
              paymentStatus: "failed" as const,
              status: "payment_failed" as const,
              collectionProviderStatus: "admin_manual_no_payment",
              supportClaimStatus: "resolved" as const,
            }
          : { paymentStatus: "review" as const };
      const [saved] = await tx.update(qtoneUtilityOrdersTable).set({
        ...patch,
        adminSupportNote: body.data.note.trim().slice(0, 500),
        adminSupportBy: adminId,
        adminSupportAt: now,
        updatedAt: now,
      }).where(and(
        eq(qtoneUtilityOrdersTable.id, row.id),
        inArray(qtoneUtilityOrdersTable.status, ["payment_pending", "payment_failed"]),
        inArray(qtoneUtilityOrdersTable.paymentStatus, ["pending", "failed", "review"]),
        eq(qtoneUtilityOrdersTable.collectionConfirmed, false),
        isNull(qtoneUtilityOrdersTable.efasheExecutionStartedAt),
      )).returning();
      if (!saved) return { error: "conflict" as const };
      await tx.insert(qtoneAdminAuditTable).values({
        actorId: adminId,
        action: `utility_payment_manually_${decision}`,
        entityType: "utility_order",
        entityId: row.id,
        beforeState: {
          status: row.status, paymentStatus: row.paymentStatus,
          collectionProviderStatus: row.collectionProviderStatus,
          collectedAmount: row.collectedAmount,
        },
        afterState: {
          status: saved.status, paymentStatus: saved.paymentStatus,
          collectionProviderStatus: saved.collectionProviderStatus,
          collectedAmount: saved.collectedAmount,
          providerReference: saved.adminEvidenceReference,
          supportClaimStatus: saved.supportClaimStatus,
          note: body.data.note.trim(),
          ip: req.ip ?? "unknown",
        },
        note: body.data.note.trim(),
      });
      return { row: saved };
    });
    if ("error" in updated) {
      res.status(updated.error === "not_found" ? 404 : 409).json({
        error: updated.error === "not_found"
          ? "Purchase not found."
          : "This order changed or is no longer safe for manual reconciliation. Refresh the report.",
      });
      return;
    }
    const result = body.data.decision === "payment_confirmed"
      ? await reconcileOrder(updated.row)
      : updated.row;
    res.json(await responseWithPayment(result));
  } catch {
    res.status(503).json({ error: "Manual reconciliation could not be saved. Refresh the order before retrying." });
  }
});

router.post("/qtone/utilities/orders/:orderId/receipt.pdf", async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  const parsed = GetQtoneUtilityReceiptPdfParams.safeParse(req.params);
  const body = GetQtoneUtilityReceiptPdfBody.safeParse(req.body ?? {});
  if (!parsed.success || !body.success) { res.status(400).json({ error: "Invalid receipt request." }); return; }
  try {
    const [row] = await db.select().from(qtoneUtilityOrdersTable)
      .where(eq(qtoneUtilityOrdersTable.id, parsed.data.orderId)).limit(1);
    if (!row) { res.status(404).json({ error: "Receipt not found or access could not be verified." }); return; }
    const owner = row.userId && await getQtoneUserId(req) === row.userId;
    const authorized = !!owner || !!receiptCookieToken(req, row) || tokenMatchesReceipt(row, body.data.receiptToken);
    if (!authorized) { res.status(404).json({ error: "Receipt not found or access could not be verified." }); return; }
    if (!utilityReceiptAvailable(row) || !row.amount || !row.deliveryReceiptCipher) {
      res.status(409).json({ error: "The receipt is available after payment and service delivery are confirmed." });
      return;
    }
    const receipt = JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt;
    const totalPaid = row.customerChargeAmount ?? row.amount;
    const paypalPaymentId = row.collectionProvider === "paypal" && row.providerPaymentTransactionId?.startsWith("paypal:")
      ? row.providerPaymentTransactionId.slice(7) : null;
    const [paypalReceipt] = paypalPaymentId ? await db.select().from(paypalCommerceTable)
      .where(eq(paypalCommerceTable.id, paypalPaymentId)) : [];
    const pdf = makeQtoneUtilityPdf({
      ...(paypalReceipt ? { paypalAmountMinor: paypalReceipt.amountMinor } : {}),
      orderId: row.id,
      date: row.createdAt.toISOString(),
      serviceName: row.serviceName,
      productName: row.productName || row.serviceName,
      maskedServiceAccount: row.maskedServiceAccount,
      maskedPaymentPhone: row.maskedPaymentPhone,
      value: row.amount,
      totalPaid,
      serviceCharge: Math.max(0, totalPaid - row.amount),
      paymentReference: row.providerPaymentTransactionId || row.id,
      accountName: receipt.accountName,
      voucher: receipt.voucher,
      receiptNumber: receipt.receiptNumber,
      units: receipt.units,
      unitsWorth: receipt.unitsWorth,
      ebmInvoice: receipt.ebmInvoice,
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Disposition", `attachment; filename="QTONE-receipt-${row.id}.pdf"`);
    res.status(200).type("application/pdf").send(pdf);
  } catch {
    res.status(503).json({ error: "The receipt could not be generated. Please try again." });
  }
});

router.get("/qtone/utilities/purchases", requireQtoneAuth, async (req, res) => {
  const userId = (await getQtoneUserId(req))!;
  const rows = await db.select().from(qtoneUtilityOrdersTable).where(and(
    eq(qtoneUtilityOrdersTable.userId, userId), ne(qtoneUtilityOrdersTable.status, "quoted"),
  )).orderBy(desc(qtoneUtilityOrdersTable.createdAt)).limit(50);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ items: rows.map(responseFor) });
});

router.post("/qtone/utilities/orders/:orderId/refresh-invoice", async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  const params = GetQtoneUtilityOrderParams.safeParse(req.params);
  if (!params.success) { res.status(404).json({ error: "Purchase not found." }); return; }
  try {
    const row = await receiptOrder(req, params.data.orderId);
    if (!row) { res.status(404).json({ error: "Purchase not found for this customer." }); return; }
    if (row.verticalId !== "electricity" || !utilityReceiptAvailable(row) ||
      !row.deliveryReceiptCipher || !row.efasheTransactionId) {
      res.status(409).json({ error: "An invoice can be checked after electricity delivery is confirmed." }); return;
    }
    const receipt = JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt;
    if (receipt.ebmCheckedAt && Date.now() - Date.parse(receipt.ebmCheckedAt) < 30_000) {
      res.json(responseFor(row)); return;
    }
    // Read the ORIGINAL vend status only: never execute another vend or debit.
    const status = await getEfasheVendStatus(row.efasheTransactionId);
    if (status.trxId !== row.efasheTransactionId || status.trxStatusId !== "successful" ||
      status.amount !== row.amount || status.currency !== "RWF") {
      res.status(409).json({ error: "eFashe could not confirm fiscal details for this purchase. Your existing receipt is unchanged." }); return;
    }
    const checkedAt = new Date().toISOString();
    const [updated] = await db.update(qtoneUtilityOrdersTable).set({
      deliveryReceiptCipher: encrypt(JSON.stringify({ ...receipt,
        ebmInvoice: status.ebmInvoice ?? receipt.ebmInvoice ?? null, ebmCheckedAt: checkedAt,
      })), updatedAt: new Date(),
    }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "delivered"),
      eq(qtoneUtilityOrdersTable.deliveryReceiptCipher, row.deliveryReceiptCipher))).returning();
    if (!updated) { res.status(409).json({ error: "This receipt changed. Reload and check again." }); return; }
    res.setHeader("Cache-Control", "private, no-store").json(responseFor(updated));
  } catch {
    res.status(503).json({ error: "The eFashe invoice check is temporarily unavailable. Your payment, token and receipt are unchanged." });
  }
});

router.post("/qtone/utilities/orders/:orderId/retry-delivery", async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  const parsed = GetQtoneUtilityOrderParams.safeParse(req.params);
  if (!parsed.success) { res.status(404).json({ error: "Purchase not found." }); return; }
  try {
    let row = await receiptOrder(req, parsed.data.orderId);
    if (!row) { res.status(404).json({ error: "Purchase not found for this customer." }); return; }
    if (row.status === "delivered") {
      startAutomaticReceiptSms(req, row);
      res.json(responseFor(row));
      return;
    }
    if (!utilityDeliveryRecoveryAllowed({
      paymentStatus: row.paymentStatus, status: row.status, executionStarted: !!row.efasheExecutionStartedAt,
    })) {
      res.status(409).json({ error: "Delivery cannot be retried until payment is confirmed. Keep this order reference; do not pay again." });
      return;
    }
    if (row.lastProviderCheckAt && row.lastProviderCheckAt.getTime() > Date.now() - 10_000) {
      res.json(responseFor(row)); return;
    }
    // Never clear executionStartedAt or change the supplier transaction ID.
    // A previously submitted vend is only polled, never executed a second time.
    const [claimed] = await db.update(qtoneUtilityOrdersTable).set({
      status: "fulfilling", deliveryStatus: "pending", lastProviderCheckAt: new Date(), updatedAt: new Date(),
    }).where(and(
      eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, row.status),
      eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
      or(isNull(qtoneUtilityOrdersTable.lastProviderCheckAt), lt(qtoneUtilityOrdersTable.lastProviderCheckAt, new Date(Date.now() - 10_000))),
    )).returning();
    if (claimed) row = await reconcileOrder(claimed);
    else row = await receiptOrder(req, row.id) ?? row;
    if (row.status === "delivered" && row.accessExpiresAt && row.accessExpiresAt.getTime() > Date.now()) {
      setQtonePaidAccessCookie(req, res, row.id, row.accessExpiresAt);
    }
    startAutomaticReceiptSms(req, row);
    res.json(responseFor(row));
  } catch {
    res.status(503).json({ error: "The service network is temporarily unavailable. Retry delivery to check the same request. Do not pay again." });
  }
});

router.get("/qtone/utilities/orders/:orderId/receipt-message", async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  const parsed = GetQtoneUtilityOrderParams.safeParse(req.params);
  if (!parsed.success) { res.status(404).json({ error: "Receipt not found." }); return; }
  try {
    const row = await receiptOrder(req, parsed.data.orderId);
    if (!row) { res.status(404).json({ error: "Receipt not found for this customer." }); return; }
    if (!utilityReceiptAvailable(row) || !row.amount || !row.deliveryReceiptCipher) {
      res.status(409).json({ error: "A receipt is available only after the service is confirmed delivered." }); return;
    }
    startAutomaticReceiptSms(req, row);
    const receipt = JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt;
    const text = utilityReceiptMessage({
      orderId: row.id, verticalId: row.verticalId, serviceName: row.productName || row.serviceName,
      amount: row.amount, totalAmount: row.customerChargeAmount ?? row.amount, createdAt: row.createdAt, receipt,
    });
    const linkMessage = receiptLinkSms(req, row);
    const state = await getReceiptSmsState(row.id, !!linkMessage);
    res.json(GetQtoneUtilityReceiptMessageResponse.parse({
      ...text,
      smsMessage: linkMessage?.smsMessage ?? null,
      smsCharacters: linkMessage?.smsCharacters ?? null,
      ...state,
      ...(!linkMessage ? {
        smsAvailable: false,
        unavailableReason: "A secure link could not be prepared. Open this receipt from the QTONE purchase page.",
      } : {}),
    }));
  } catch {
    res.status(503).json({ error: "The receipt could not be loaded. Please try again." });
  }
});

router.post("/qtone/utilities/orders/:orderId/receipt-sms", async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  const parsed = GetQtoneUtilityOrderParams.safeParse(req.params);
  if (!parsed.success) { res.status(404).json({ error: "Receipt not found." }); return; }
  try {
    const row = await receiptOrder(req, parsed.data.orderId);
    if (!row) { res.status(404).json({ error: "Receipt not found for this customer." }); return; }
    if (!utilityReceiptAvailable(row) || !row.amount || !row.deliveryReceiptCipher || !row.payerPhoneCipher) {
      res.status(409).json({ error: "SMS receipts require a confirmed paid and delivered service." }); return;
    }
    const linkMessage = receiptLinkSms(req, row);
    if (!linkMessage) {
      res.status(409).json({ error: "A secure receipt link could not be created from this QTONE page." });
      return;
    }
    const receipt = JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt;
    const text = utilityReceiptMessage({
      orderId: row.id, verticalId: row.verticalId, serviceName: row.productName || row.serviceName,
      amount: row.amount, totalAmount: row.customerChargeAmount ?? row.amount, createdAt: row.createdAt, receipt,
    });
    await requestReceiptSms(row.id, decrypt(row.payerPhoneCipher), linkMessage.smsMessage);
    res.json(SendQtoneUtilityReceiptSmsResponse.parse({
      ...text,
      smsMessage: linkMessage.smsMessage,
      smsCharacters: linkMessage.smsCharacters,
      ...await getReceiptSmsState(row.id, true),
    }));
  } catch {
    res.status(503).json({ error: "The SMS request could not be confirmed. Reload the receipt to check its status before trying again." });
  }
});

router.get("/qtone/admin/utilities/report", requireQtoneAdmin, async (req, res): Promise<void> => {
  const parsed = GetQtoneAdminUtilityReportQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a valid utility-report date range and filters." });
    return;
  }
  const fromDate = parsed.data.from ? new Date(`${parsed.data.from}T00:00:00.000Z`) : undefined;
  const toDate = parsed.data.to ? new Date(`${parsed.data.to}T00:00:00.000Z`) : undefined;
  if ((fromDate && (!Number.isFinite(fromDate.getTime()) || fromDate.toISOString().slice(0, 10) !== parsed.data.from)) ||
    (toDate && (!Number.isFinite(toDate.getTime()) || toDate.toISOString().slice(0, 10) !== parsed.data.to)) ||
    (fromDate && toDate && (fromDate > toDate || toDate.getTime() - fromDate.getTime() > 366 * 24 * 60 * 60 * 1000))) {
    res.status(400).json({ error: "Choose a valid utility-report date range and filters." });
    return;
  }
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const { search, status = "all", pageSize = 25 } = parsed.data;
    const baseFilters = [ne(qtoneUtilityOrdersTable.status, "quoted")];
    if (fromDate) baseFilters.push(gte(qtoneUtilityOrdersTable.createdAt, fromDate));
    if (toDate) {
      const toExclusive = new Date(toDate);
      toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
      baseFilters.push(lt(qtoneUtilityOrdersTable.createdAt, toExclusive));
    }
    const normalizedSearch = search?.trim();
    if (normalizedSearch) {
      const term = `%${normalizedSearch}%`;
      baseFilters.push(or(
        sql`${qtoneUtilityOrdersTable.id}::text ILIKE ${term}`,
        ilike(qtoneUtilityOrdersTable.serviceName, term),
        ilike(qtoneUtilityOrdersTable.productName, term),
        ilike(qtoneUtilityOrdersTable.providerName, term),
        ilike(qtoneUtilityOrdersTable.providerPaymentTransactionId, term),
        ilike(qtoneUtilityOrdersTable.maskedPaymentPhone, term),
        ilike(qtoneUtilityOrdersTable.maskedServiceAccount, term),
      )!);
    }
    const summaryWhere = and(...baseFilters);
    const orderFilters = [...baseFilters];
    if (status === "paid") orderFilters.push(eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"));
    if (status === "delivered") orderFilters.push(eq(qtoneUtilityOrdersTable.status, "delivered"));
    if (status === "failed") orderFilters.push(or(
      eq(qtoneUtilityOrdersTable.status, "payment_failed"),
      eq(qtoneUtilityOrdersTable.status, "delivery_failed"),
    )!);
    if (status === "pending") orderFilters.push(or(
      and(eq(qtoneUtilityOrdersTable.status, "payment_pending"), eq(qtoneUtilityOrdersTable.paymentStatus, "pending")),
      eq(qtoneUtilityOrdersTable.status, "fulfilling"),
    )!);
    if (status === "review") orderFilters.push(eq(qtoneUtilityOrdersTable.paymentStatus, "review"));
    const orderWhere = and(...orderFilters);
    const [totals, paid, delivered, failed, pending, review, confirmedCollected, rowCount] = await Promise.all([
      db.select({ value: count() }).from(qtoneUtilityOrdersTable).where(summaryWhere),
      db.select({ value: count(), gross: sum(qtoneUtilityOrdersTable.amount) }).from(qtoneUtilityOrdersTable).where(and(
        ...baseFilters,
        eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
      )),
      db.select({ value: count() }).from(qtoneUtilityOrdersTable).where(and(
        ...baseFilters,
        eq(qtoneUtilityOrdersTable.status, "delivered"),
      )),
      db.select({ value: count() }).from(qtoneUtilityOrdersTable).where(and(
        ...baseFilters,
        or(eq(qtoneUtilityOrdersTable.status, "payment_failed"), eq(qtoneUtilityOrdersTable.status, "delivery_failed")),
      )),
      db.select({ value: count() }).from(qtoneUtilityOrdersTable).where(and(
        ...baseFilters,
        or(
          and(eq(qtoneUtilityOrdersTable.status, "payment_pending"), eq(qtoneUtilityOrdersTable.paymentStatus, "pending")),
          eq(qtoneUtilityOrdersTable.status, "fulfilling"),
        ),
      )),
      db.select({ value: count() }).from(qtoneUtilityOrdersTable).where(and(
        ...baseFilters,
        eq(qtoneUtilityOrdersTable.paymentStatus, "review"),
      )),
      db.select({
        value: sql<number>`coalesce(sum(coalesce(${qtoneUtilityOrdersTable.collectedAmount}, ${qtoneUtilityOrdersTable.amount})), 0)::int`,
      }).from(qtoneUtilityOrdersTable).where(and(
        ...baseFilters,
        or(
          eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
          and(eq(qtoneUtilityOrdersTable.paymentStatus, "review"), eq(qtoneUtilityOrdersTable.collectionConfirmed, true)),
        ),
      )),
      db.select({ value: count() }).from(qtoneUtilityOrdersTable).where(orderWhere),
    ]);
    const totalRows = rowCount[0]?.value ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    const currentPage = Math.min(parsed.data.page, totalPages);
    const orders = await db.select().from(qtoneUtilityOrdersTable)
      .where(orderWhere)
      .orderBy(desc(qtoneUtilityOrdersTable.createdAt))
      .limit(pageSize)
      .offset((currentPage - 1) * pageSize);
    res.json(GetQtoneAdminUtilityReportResponse.parse({
      generatedAt: new Date().toISOString(),
      totalOrders: totals[0]?.value ?? 0, paidOrders: paid[0]?.value ?? 0,
      deliveredOrders: delivered[0]?.value ?? 0, failedOrders: failed[0]?.value ?? 0,
      pendingOrders: pending[0]?.value ?? 0, reviewOrders: review[0]?.value ?? 0,
      grossPaidRwf: Number(paid[0]?.gross ?? 0),
      confirmedCollectedRwf: Number(confirmedCollected[0]?.value ?? 0),
      page: currentPage, pageSize, totalRows, totalPages,
      orders: orders.map(row => ({
        collectionTransactionReference: row.playpawaEvidenceCipher
          ? (JSON.parse(decrypt(row.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence).collectionReference ?? null
          : null,
        transfers: row.playpawaEvidenceCipher
          ? (JSON.parse(decrypt(row.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence).transfers
          : [],
        id: row.id, serviceName: row.serviceName, providerName: row.providerName,
        amount: row.amount, currencyCode: "RWF", status: row.status,
        paymentStatus: row.paymentStatus, deliveryStatus: row.deliveryStatus,
        paymentReference: row.providerPaymentTransactionId,
        collectionProvider: row.collectionProvider,
        collectionProviderStatus: row.collectionProviderStatus,
        collectionConfirmed: row.collectionConfirmed,
        collectedAmount: row.collectedAmount,
        maskedPaymentPhone: row.maskedPaymentPhone, maskedServiceAccount: row.maskedServiceAccount,
        supportClaimStatus: row.supportClaimStatus,
        supportClaimNote: row.supportClaimNote,
        supportClaimReference: row.supportClaimReference,
        supportClaimedAt: row.supportClaimedAt?.toISOString() ?? null,
        adminSupportNote: row.adminSupportNote,
        adminSupportAt: row.adminSupportAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
        accessExpiresAt: row.accessExpiresAt?.toISOString() ?? null,
      })),
    }));
  } catch {
    res.status(503).json({ error: "Utility reports are temporarily unavailable." });
  }
});

function mapUtilitySettlement(row: UtilitySettlement) {
  return {
    id: row.id,
    amount: row.amount,
    currencyCode: "RWF",
    status: row.status,
    maskedPayerPhone: row.maskedPayerPhone,
    maskedPayeePhone: row.maskedPayeePhone,
    providerTransactionId: row.providerTransactionId,
    providerStatus: row.providerStatus,
    failureCode: row.failureCode,
    requestedAt: row.requestedAt,
    approvedAt: row.approvedAt,
    paidAt: row.paidAt,
  } satisfies QtoneUtilitySettlement;
}

function settlementStatusValue(body: unknown): BeSoftSettlementStatus {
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
  return null;
}

function settlementProviderState(body: unknown): {
  status: UtilitySettlement["status"];
  providerStatus: string | null;
} {
  const rawPaymentStatus = findProviderStatus(body);
  const paymentStatus: BeSoftPaymentStatus =
    rawPaymentStatus === "succeeded" || rawPaymentStatus === "failed" || rawPaymentStatus === "pending"
      ? rawPaymentStatus
      : null;
  const settlementStatus = settlementStatusValue(body);
  const providerStatus = settlementStatus ?? paymentStatus;
  return { status: classifyBeSoftSettlement(paymentStatus, settlementStatus), providerStatus };
}

async function utilitySettlementReport() {
  const [confirmed] = await db.select({
    value: sql<number>`coalesce(sum(coalesce(${qtoneUtilityOrdersTable.collectedAmount}, ${qtoneUtilityOrdersTable.amount})), 0)::int`,
  }).from(qtoneUtilityOrdersTable).where(and(
    ne(qtoneUtilityOrdersTable.collectionProvider, "paypal"),
    sql`not exists (select 1 from ${besoftCollectionsTable} where ${besoftCollectionsTable.requestKey} = 'qtone-utility-' || ${qtoneUtilityOrdersTable.id}::text)`,
    or(
    eq(qtoneUtilityOrdersTable.collectionConfirmed, true),
    eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
  )));
  const [paid] = await db.select({
    value: sql<number>`coalesce(sum(${qtoneUtilitySettlementsTable.amount}), 0)::int`,
  }).from(qtoneUtilitySettlementsTable).where(eq(qtoneUtilitySettlementsTable.status, "paid"));
  const [reserved] = await db.select({
    value: sql<number>`coalesce(sum(${qtoneUtilitySettlementsTable.amount}), 0)::int`,
  }).from(qtoneUtilitySettlementsTable).where(inArray(
    qtoneUtilitySettlementsTable.status,
    ACTIVE_UTILITY_SETTLEMENT_STATUSES,
  ));
  const settlements = await db.select().from(qtoneUtilitySettlementsTable)
    .orderBy(desc(qtoneUtilitySettlementsTable.requestedAt)).limit(50);
  const payer = normalizeRwandaPhone(process.env.QTONE_CASHOUT_PAYER_MSISDN ?? "");
  const payee = normalizeRwandaPhone(process.env.QTONE_UTILITY_SETTLEMENT_PAYEE_MSISDN ?? "");
  const configured = Boolean(
    payer && payee && payer !== payee &&
    process.env.BESOFT_API_KEY && process.env.BESOFT_API_SECRET && process.env.BESOFT_BASE_URL,
  );
  const confirmedCollectedRwf = Number(confirmed?.value ?? 0);
  const paidOutRwf = Number(paid?.value ?? 0);
  const reservedRwf = Number(reserved?.value ?? 0);
  const availableRwf = calculateAvailableUtilityCollections(confirmedCollectedRwf, paidOutRwf, reservedRwf);
  return GetQtoneUtilitySettlementsResponse.parse({
    generatedAt: new Date().toISOString(),
    confirmedCollectedRwf,
    paidOutRwf,
    reservedRwf,
    availableRwf,
    maskedPayerPhone: payer ? masked(payer) : "not configured",
    maskedPayeePhone: payee ? masked(payee) : "not configured",
    canRequestSettlement: configured && availableRwf > 0 && !await activeCompanyPolicy(),
    settlements: settlements.map(mapUtilitySettlement),
  });
}

async function applyUtilitySettlementProviderStatus(
  settlementId: string,
  actorId: string,
  body: unknown,
): Promise<UtilitySettlement | null> {
  const provider = settlementProviderState(body);
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(qtoneUtilitySettlementsTable)
      .where(eq(qtoneUtilitySettlementsTable.id, settlementId))
      .for("update")
      .limit(1);
    if (!row || !ACTIVE_UTILITY_SETTLEMENT_STATUSES.includes(row.status as typeof ACTIVE_UTILITY_SETTLEMENT_STATUSES[number])) return row ?? null;
    const [updated] = await tx.update(qtoneUtilitySettlementsTable).set({
      status: provider.status,
      providerStatus: provider.providerStatus,
      failureCode: provider.status === "failed"
        ? "provider_failed"
        : provider.status === "review"
          ? "provider_outcome_unclear"
          : null,
      paidAt: provider.status === "paid" ? new Date() : row.paidAt,
      updatedAt: new Date(),
    }).where(eq(qtoneUtilitySettlementsTable.id, settlementId)).returning();
    if (provider.status === "paid" || provider.status === "failed") {
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: provider.status === "paid" ? "utility_settlement_paid" : "utility_settlement_failed",
        entityType: "utility_settlement",
        entityId: settlementId,
        beforeState: { status: row.status, providerTransactionId: row.providerTransactionId },
        afterState: { status: updated?.status, providerStatus: updated?.providerStatus },
        note: provider.status === "paid"
          ? "BeSoft confirmed the payer-funded QTONE utility settlement."
          : "BeSoft reported that the QTONE utility settlement failed.",
      });
    }
    return updated ?? row;
  });
}

router.get("/qtone/admin/utilities/settlements", requireQtoneAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    res.json(await utilitySettlementReport());
  } catch {
    res.status(503).json({ error: "Utility settlement totals are temporarily unavailable." });
  }
});

router.post("/qtone/admin/utilities/settlements", requireQtoneAdmin, async (req, res): Promise<void> => {
  if (await activeCompanyPolicy()) {
    res.status(409).json({ error: "Use Payment and Commission Settings → Company Transfers. The legacy gross-collection transfer is disabled to prevent overlapping distributions." }); return;
  }
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open this settlement from QTONE Admin." });
    return;
  }
  const parsed = CreateQtoneUtilitySettlementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a whole RWF amount greater than zero." });
    return;
  }
  const payer = normalizeRwandaPhone(process.env.QTONE_CASHOUT_PAYER_MSISDN ?? "");
  const payee = normalizeRwandaPhone(process.env.QTONE_UTILITY_SETTLEMENT_PAYEE_MSISDN ?? "");
  if (!payer || !payee || payer === payee ||
      !process.env.BESOFT_API_KEY || !process.env.BESOFT_API_SECRET || !process.env.BESOFT_BASE_URL) {
    res.status(409).json({ error: "Configure distinct Rwanda funding and settlement-recipient numbers, plus BeSoft credentials, in Replit Secrets." });
    return;
  }
  const actorId = getAuth(req).userId ?? "qtone-admin";
  const settlementId = randomUUID();
  const idempotencyKey = `qtone-utility-settlement-${settlementId}`;
  try {
    const row = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(8250311)`);
      const [existingDraft] = await tx.select({ id: qtoneUtilitySettlementsTable.id })
        .from(qtoneUtilitySettlementsTable)
        .where(eq(qtoneUtilitySettlementsTable.status, "requested"))
        .limit(1);
      if (existingDraft) throw new Error("an open settlement draft already exists");
      const [confirmed] = await tx.select({
        value: sql<number>`coalesce(sum(coalesce(${qtoneUtilityOrdersTable.collectedAmount}, ${qtoneUtilityOrdersTable.amount})), 0)::int`,
      }).from(qtoneUtilityOrdersTable).where(and(
        ne(qtoneUtilityOrdersTable.collectionProvider, "paypal"),
        sql`not exists (select 1 from ${besoftCollectionsTable} where ${besoftCollectionsTable.requestKey} = 'qtone-utility-' || ${qtoneUtilityOrdersTable.id}::text)`,
        or(
        eq(qtoneUtilityOrdersTable.collectionConfirmed, true),
        eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
      )));
      const [paid] = await tx.select({
        value: sql<number>`coalesce(sum(${qtoneUtilitySettlementsTable.amount}), 0)::int`,
      }).from(qtoneUtilitySettlementsTable).where(eq(qtoneUtilitySettlementsTable.status, "paid"));
      const [reserved] = await tx.select({
        value: sql<number>`coalesce(sum(${qtoneUtilitySettlementsTable.amount}), 0)::int`,
      }).from(qtoneUtilitySettlementsTable).where(inArray(
        qtoneUtilitySettlementsTable.status,
        ACTIVE_UTILITY_SETTLEMENT_STATUSES,
      ));
      const available = calculateAvailableUtilityCollections(
        Number(confirmed?.value ?? 0),
        Number(paid?.value ?? 0),
        Number(reserved?.value ?? 0),
      );
      if (parsed.data.amount > available) throw new Error("insufficient confirmed collections");
      const [created] = await tx.insert(qtoneUtilitySettlementsTable).values({
        id: settlementId,
        amount: parsed.data.amount,
        currencyCode: "RWF",
        status: "requested",
        idempotencyKey,
        providerIdempotencyKey: `qtone-util-${settlementId}`,
        payerPhoneCipher: encrypt(payer),
        payeePhoneCipher: encrypt(payee),
        maskedPayerPhone: masked(payer),
        maskedPayeePhone: masked(payee),
        requestedBy: actorId,
      }).returning();
      await tx.insert(qtoneAdminAuditTable).values({
        actorId,
        action: "utility_settlement_requested",
        entityType: "utility_settlement",
        entityId: settlementId,
        beforeState: null,
        afterState: { amount: created.amount, status: created.status },
        note: "Administrator reserved confirmed QTONE utility collections. No BeSoft transfer has started.",
      });
      return created;
    });
    res.status(201).json(CreateQtoneUtilitySettlementResponse.parse(mapUtilitySettlement(row)));
  } catch (error) {
    if (error instanceof Error && error.message === "insufficient confirmed collections") {
      res.status(409).json({ error: "The requested amount exceeds available provider-confirmed collections." });
      return;
    }
    if (error instanceof Error && error.message === "an open settlement draft already exists") {
      res.status(409).json({ error: "Cancel or start the existing settlement draft before creating another one." });
      return;
    }
    res.status(503).json({ error: "The settlement draft could not be created." });
  }
});

router.post("/qtone/admin/utilities/settlements/:settlementId/start", requireQtoneAdmin, async (req, res): Promise<void> => {
  if (await activeCompanyPolicy()) {
    res.status(409).json({ error: "New debits use Company Transfers under the approved policy. Existing references can still be refreshed and reconciled." }); return;
  }
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open this settlement from QTONE Admin." });
    return;
  }
  const settlementId = typeof req.params.settlementId === "string" ? req.params.settlementId : "";
  const parsed = StartQtoneUtilitySettlementBody.safeParse(req.body);
  if (!/^[0-9a-f-]{36}$/i.test(settlementId) || !parsed.success) {
    res.status(400).json({ error: "Confirm the last four digits of both displayed numbers." });
    return;
  }
  const [request] = await db.select().from(qtoneUtilitySettlementsTable)
    .where(eq(qtoneUtilitySettlementsTable.id, settlementId)).limit(1);
  if (!request) {
    res.status(404).json({ error: "Utility settlement not found." });
    return;
  }
  if (request.status !== "requested") {
    res.status(409).json({ error: "This settlement is not a draft. Refresh its existing transfer status instead." });
    return;
  }
  let payer: string;
  let payee: string;
  try {
    payer = normalizeRwandaPhone(decrypt(request.payerPhoneCipher)) ?? "";
    payee = normalizeRwandaPhone(decrypt(request.payeePhoneCipher)) ?? "";
  } catch {
    res.status(409).json({ error: "The settlement numbers could not be verified. No transfer was started." });
    return;
  }
  if (!payer || !payee || payer === payee ||
      payer.slice(-4) !== parsed.data.confirmPayerLast4 ||
      payee.slice(-4) !== parsed.data.confirmPayeeLast4) {
    res.status(400).json({ error: "The funding or recipient number confirmation did not match." });
    return;
  }
  const connection = await getBeSoftConnection();
  const hasCollection = connection.methods.some(method =>
    method.code === "mtn_momo_collection" && method.country === "RW" && method.currency === "RWF" && method.direction === "debit");
  const hasPayout = connection.methods.some(method =>
    method.code === "mtn_momo_disbursement" && method.country === "RW" && method.currency === "RWF" && method.direction === "credit");
  if (connection.status !== "connected" || !hasCollection || !hasPayout) {
    res.status(409).json({ error: "BeSoft must advertise Rwanda collection and disbursement routes before this transfer can start." });
    return;
  }
  const actorId = getAuth(req).userId ?? "qtone-admin";
  const [claimed] = await db.update(qtoneUtilitySettlementsTable).set({
    status: "starting",
    approvedBy: actorId,
    approvedAt: new Date(),
    updatedAt: new Date(),
  }).where(and(
    eq(qtoneUtilitySettlementsTable.id, settlementId),
    eq(qtoneUtilitySettlementsTable.status, "requested"),
  )).returning();
  if (!claimed) {
    res.status(409).json({ error: "Another administrator has already started or cancelled this settlement." });
    return;
  }
  try {
    const endpoints = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "");
    const response = await beSoftRequest(endpoints.debitCredit, "POST", {
      idempotency_key: request.providerIdempotencyKey,
      debit: {
        amount: request.amount, currency: "RWF", payment_method: "mtn_momo_collection",
        payer_identifier: payer, description: `QTONE utility settlement ${request.id}`,
        idempotency_key: `${request.providerIdempotencyKey}-debit`, country: "RW",
      },
      credits: [{
        amount: request.amount, currency: "RWF", payment_method: "mtn_momo_disbursement",
        payee_identifier: payee, description: `QTONE utility settlement ${request.id}`,
        idempotency_key: `${request.providerIdempotencyKey}-credit`, country: "RW",
      }],
    });
    const providerTransactionId = findTransactionId(response);
    if (!providerTransactionId) {
      await db.update(qtoneUtilitySettlementsTable).set({
        status: "review", providerStatus: findProviderStatus(response),
        failureCode: "missing_provider_transaction_id", updatedAt: new Date(),
      }).where(eq(qtoneUtilitySettlementsTable.id, settlementId));
    } else {
      await db.update(qtoneUtilitySettlementsTable).set({
        providerTransactionId, status: "awaiting_debit",
        providerStatus: findProviderStatus(response), failureCode: null, updatedAt: new Date(),
      }).where(eq(qtoneUtilitySettlementsTable.id, settlementId));
      await applyUtilitySettlementProviderStatus(settlementId, actorId, response);
    }
    await db.insert(qtoneAdminAuditTable).values({
      actorId,
      action: "utility_settlement_transfer_started",
      entityType: "utility_settlement",
      entityId: settlementId,
      beforeState: { status: "requested" },
      afterState: { status: providerTransactionId ? "awaiting_debit" : "review", providerTransactionId },
      note: "Administrator confirmed both numbers. BeSoft was asked to debit the configured payer and credit QTONE's utility settlement recipient; this is not a PlayPawa balance withdrawal.",
    });
  } catch (error) {
    const statusCode = typeof error === "object" && error !== null && "statusCode" in error
      ? (error as { statusCode?: unknown }).statusCode
      : null;
    if (typeof statusCode === "number" && statusCode >= 400 && statusCode < 500) {
      await db.update(qtoneUtilitySettlementsTable).set({
        status: "failed", failureCode: "provider_rejected", updatedAt: new Date(),
      }).where(eq(qtoneUtilitySettlementsTable.id, settlementId));
    } else {
      await db.update(qtoneUtilitySettlementsTable).set({
        status: "review", failureCode: "provider_outcome_unknown", updatedAt: new Date(),
      }).where(eq(qtoneUtilitySettlementsTable.id, settlementId));
    }
    req.log.warn({ settlementId, statusCode: typeof statusCode === "number" ? statusCode : undefined },
      "QTONE utility settlement transfer outcome requires reconciliation");
  }
  const [result] = await db.select().from(qtoneUtilitySettlementsTable)
    .where(eq(qtoneUtilitySettlementsTable.id, settlementId)).limit(1);
  if (!result) {
    res.status(503).json({ error: "Utility settlement status could not be loaded." });
    return;
  }
  res.json(StartQtoneUtilitySettlementResponse.parse(mapUtilitySettlement(result)));
});

router.post("/qtone/admin/utilities/settlements/:settlementId/refresh", requireQtoneAdmin, async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open this settlement from QTONE Admin." });
    return;
  }
  const settlementId = typeof req.params.settlementId === "string" ? req.params.settlementId : "";
  if (!/^[0-9a-f-]{36}$/i.test(settlementId)) {
    res.status(400).json({ error: "Choose a valid utility settlement." });
    return;
  }
  const [request] = await db.select().from(qtoneUtilitySettlementsTable)
    .where(eq(qtoneUtilitySettlementsTable.id, settlementId)).limit(1);
  if (!request) {
    res.status(404).json({ error: "Utility settlement not found." });
    return;
  }
  if (!request.providerTransactionId) {
    res.status(409).json({ error: "No BeSoft transaction reference is available. Do not start another transfer." });
    return;
  }
  if (!["awaiting_debit", "processing", "review"].includes(request.status)) {
    res.json(RefreshQtoneUtilitySettlementResponse.parse(mapUtilitySettlement(request)));
    return;
  }
  try {
    const endpoints = resolveBeSoftEndpoints(process.env.BESOFT_BASE_URL ?? "");
    const body = await beSoftRequest(endpoints.transactionStatus(request.providerTransactionId), "GET");
    await applyUtilitySettlementProviderStatus(settlementId, getAuth(req).userId ?? "qtone-admin", body);
  } catch {
    req.log.warn({ settlementId }, "Could not refresh QTONE utility settlement status from BeSoft");
  }
  const [result] = await db.select().from(qtoneUtilitySettlementsTable)
    .where(eq(qtoneUtilitySettlementsTable.id, settlementId)).limit(1);
  if (!result) {
    res.status(503).json({ error: "Utility settlement status could not be loaded." });
    return;
  }
  res.json(RefreshQtoneUtilitySettlementResponse.parse(mapUtilitySettlement(result)));
});

router.post("/qtone/admin/utilities/settlements/:settlementId/cancel", requireQtoneAdmin, async (req, res): Promise<void> => {
  if (!isQtoneSameOriginRequest(req)) {
    res.status(403).json({ error: "Open this settlement from QTONE Admin." });
    return;
  }
  const settlementId = typeof req.params.settlementId === "string" ? req.params.settlementId : "";
  if (!/^[0-9a-f-]{36}$/i.test(settlementId)) {
    res.status(400).json({ error: "Choose a valid utility settlement." });
    return;
  }
  const actorId = getAuth(req).userId ?? "qtone-admin";
  const [cancelled] = await db.update(qtoneUtilitySettlementsTable).set({
    status: "cancelled", updatedAt: new Date(),
  }).where(and(
    eq(qtoneUtilitySettlementsTable.id, settlementId),
    eq(qtoneUtilitySettlementsTable.status, "requested"),
  )).returning();
  if (!cancelled) {
    res.status(409).json({ error: "Only a draft without a started transfer can be cancelled." });
    return;
  }
  await db.insert(qtoneAdminAuditTable).values({
    actorId,
    action: "utility_settlement_cancelled",
    entityType: "utility_settlement",
    entityId: settlementId,
    beforeState: { status: "requested" },
    afterState: { status: "cancelled" },
    note: "Administrator cancelled the draft before starting any provider transfer.",
  });
  res.json(CancelQtoneUtilitySettlementResponse.parse(mapUtilitySettlement(cancelled)));
});

// Opportunistic reconciliation also runs without a buyer keeping checkout open.
// Compare-and-set guards prevent multiple autoscale instances submitting a second vend.
let reconciliationRunning = false;
const reconciliationTimer = setInterval(() => {
  if (reconciliationRunning) return;
  reconciliationRunning = true;
  void (async () => {
    const rows = await db.select().from(qtoneUtilityOrdersTable).where(or(
      and(eq(qtoneUtilityOrdersTable.status, "payment_pending"), isNotNull(qtoneUtilityOrdersTable.providerPaymentTransactionId)),
      eq(qtoneUtilityOrdersTable.status, "fulfilling"),
    )).orderBy(qtoneUtilityOrdersTable.updatedAt).limit(10);
    for (const row of rows) {
      const current = await updateOrder(row.id, { lastProviderCheckAt: new Date() });
      await reconcileOrder(current);
    }
  })().catch(() => { /* Provider outages remain pending in the ledger for reconciliation. */ })
    .finally(() => { reconciliationRunning = false; });
}, 30_000);
reconciliationTimer.unref();

export default router;
