import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createQtonePhoneChallenge } from "../lib/qtone-phone-onboarding";
import { resolvePlatformMarket } from "../lib/platform-market";
import { monetixStripeReady } from "../lib/monetix-stripe-setup";
import {
  createMonetixUtilityCardCheckout, refreshMonetixUtilityCardOrder,
  MONETIX_UTILITY_CARD_MIN_RWF,
} from "../lib/monetix-utility-card";
import { monetixCollectionPayee } from "../lib/monetix-mobile-policy";
import {
  monetixCashbackState, monetixCustomerCashbackEvidence, utilitySplitCreditsConfirmed,
} from "../lib/monetix-utility-policy";
import { ejohezaOptions, recordSavingsElection, syncSavingsProof } from "../lib/monetix-ejoheza";
import {
  isRraUtilityOrder, openFinance, sealFinance,
  type RraOrderSnapshot,
} from "../lib/company-policy-service";
import { decryptUtilityData as decrypt, encryptUtilityData as encrypt, hashUtilityData as hash } from "../lib/qtone-utility-crypto";
import { cashbackCheckDelay, observeCashbackOrder, registerCashbackCredit } from "../lib/monetix-cashback-audit";
import type { MonetixUtilitySnapshot } from "../lib/monetix-utility-policy";
import { qtoneUtilityAccessExpiresAt } from "../lib/creator-page-access-policy";
import { commercePaypalReady, requirePaypalUtilityQuote, createPaypalUtilityCheckout, utilityPaypalState } from "../lib/paypal-commerce";
import { utilityCancellationAllowed } from "../lib/utility-cancellation";
import { and, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, ne, or, sql, sum } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { getAuth } from "@clerk/express";
import {
  CreateQtoneUtilitySettlementBody,
  CancelQtoneUtilityOrderParams,
  CreateMonetixUtilityReceiptLinkBody,
  CreateMonetixUtilityReceiptLinkResponse,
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
  RefreshQtoneUtilitySettlementResponse,
  StartQtoneUtilitySettlementBody,
  StartQtoneUtilitySettlementResponse,
  CancelQtoneUtilitySettlementResponse,
  StartQtoneUtilityOrderBody,
  VerifyQtoneUtilityPayerBody,
  VerifyQtoneUtilityPayerResponse,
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
  isSafeUtilityExtraInfoKey, isStarTimesBouquetOption, starTimesBouquetDuration, utilityRequiresBundleSelection,
} from "../lib/qtone-utility-rules";
import { beSoftCollectionAvailable, readBeSoftCollection, submitBeSoftCollection } from "../lib/besoft-collections";
import { utilityDeliveryRecoveryAllowed, utilityReceiptMessage, utilityReceiptAvailable } from "../lib/qtone-utility-receipts";
import {
  requireQtoneAuthOrMonetixUtilityChannel,
  verifyMonetixUtilityChannelRequest,
} from "../lib/monetix-utility-channel-security";
import { makeQtoneUtilityPdf } from "../lib/qtone-utility-pdf";
import { buildQtoneReceiptLink, buildCompactQtoneReceiptLink } from "../lib/qtone-utility-receipt-link";
import { monetixReceiptNumber } from "../lib/monetix-receipt-numbers";
import { sendMonetixWhatsAppPdf } from "../lib/monetix-whatsapp-cloud";
import {
  findMonetixWhatsAppLocaleForOrder, findMonetixWhatsAppPhoneForOrder, monetixWhatsAppReceiptCaption,
  monetixWhatsAppReceiptRecipient,
} from "../lib/monetix-utility-channel-service";
import {
  activeCompanyPolicy, utilityCompanyCharge, recordCompanyUtilitySale, mainCollectionNumber,
  customerMobileMoneyProviders, utilityPaymentCreditsFromSnapshot, type UtilityCompanyTransferProof,
} from "../lib/company-policy-service";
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
  playPawaConfigured, requestPlayPawaCollectionTransfer, getPlayPawaTransferStatus, playPawaTransferEvidence,
  classifyPlayPawaTransfer, playPawaCollectionPayer, type PlayPawaCombinedEvidence,
  playPawaRejectedBeforeCollection, type PlayPawaTransferRequest,
} from "../lib/qtone-playpawa";

import { AIRTEL_NAME_SOURCE, getAirtelRecipient, isAirtelPhoneService, normalizeAirtelRwandaPhone, type AirtelRecipient } from "../lib/airtel-rwanda-kyc";
import { verifyUtilityPayerName } from "../lib/qtone-utility-payer-verification";
import { logger } from "../lib/logger";

const router: IRouter = Router();
type Order = typeof qtoneUtilityOrdersTable.$inferSelect;
type UtilitySettlement = typeof qtoneUtilitySettlementsTable.$inferSelect;
const RECEIPT_COOKIE = "qtone_utility_receipt";
const MONETIX_RECEIPT_MAX_ATTEMPTS = 3;
const MONETIX_RECEIPT_RETRY_DELAY_MS = 65_000;
const limits = new Map<string, { count: number; resetAt: number }>();
const ACTIVE_UTILITY_SETTLEMENT_STATUSES = ["requested", "starting", "awaiting_debit", "processing", "review"] as const;

function receiptTime(value: Date | null | undefined, rwanda: boolean): string | null {
  if (!value) return null;
  if (!rwanda) return value.toISOString();
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kigali", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(value).replace(",", "");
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
  if (!row || row.market !== resolvePlatformMarket(req)) return null;
  if (row.market === "monetix" && verifyMonetixUtilityChannelRequest(req)) return row;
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

function receiptLink(req: Request, row: Order) {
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
    return link;
  } catch { return null; }
}

function monetixReceiptOrigin(req: Request): string | null {
  if (process.env.NODE_ENV !== "production") return null;
  const forwarded = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = (forwarded || req.get("host") || "").toLowerCase();
  if (!["monetix.it", "www.monetix.it"].includes(host)) return null;
  return `https://${host}`;
}

async function buildUtilityReceiptPdf(
  row: Order,
  recipientTransfersProviderConfirmed = false,
): Promise<{ pdf: Buffer; receiptNumber: string | null; filename: string } | null> {
  if (!utilityReceiptAvailable(row) || !row.amount || !row.deliveryReceiptCipher) return null;
  if ((row.collectionProvider === "playpawa" ||
      (row.market === "monetix" && row.collectionProvider === "besoft")) &&
      !recipientTransfersProviderConfirmed) return null;
  const receipt = JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt;
  const totalPaid = row.customerChargeAmount ?? row.amount;
  const paypalPaymentId = row.collectionProvider === "paypal" && row.providerPaymentTransactionId?.startsWith("paypal:")
    ? row.providerPaymentTransactionId.slice(7) : null;
  const [paypalReceipt] = paypalPaymentId ? await db.select().from(paypalCommerceTable)
    .where(eq(paypalCommerceTable.id, paypalPaymentId)) : [];
  const monetixRwanda = row.market === "monetix" && row.currencyCode.toUpperCase() === "RWF";
  const businessReceiptNumber = monetixRwanda ? await monetixReceiptNumber(`utility:${row.id}`) : null;
  const customerCashback = row.cashbackEvidence
    ? monetixCustomerCashbackEvidence(row.cashbackEvidence) : null;
  const cashbackDestinationPhone = customerCashback?.rewardDestination === "ejoheza" && row.companyPolicyCipher
    ? (() => {
      const receiver = openFinance<Partial<MonetixUtilitySnapshot>>(row.companyPolicyCipher!).rewardReceiver;
      return receiver ? masked(receiver) : null;
    })()
    : customerCashback ? row.maskedPaymentPhone : null;
  const pdf = makeQtoneUtilityPdf({
    brand: monetixRwanda ? "BEPAY POCHI APP" : row.market === "monetix" ? "MONETIX" : "QTONE",
    language: row.market === "monetix" ? "rw" : "en",
    businessReceiptNumber,
    cashback: customerCashback ? {
      amount: customerCashback.amount,
      state: customerCashback.state,
      mobileMoneyTransactionId: customerCashback.reference,
      recipientWalletConfirmed: customerCashback.recipientWalletConfirmed,
      providerDisbursementConfirmed: customerCashback.providerDisbursementConfirmed,
      providerReference: customerCashback.providerReference,
      rewardDestination: customerCashback.rewardDestination,
      destinationPhone: cashbackDestinationPhone,
    } : null,
    paymentMethod: row.collectionProvider === "stripe" ? "Bank card" :
      row.collectionProvider === "paypal" ? "PayPal" :
        "Mobile Money",
    ...(paypalReceipt ? { paypalAmountMinor: paypalReceipt.amountMinor } : {}),
    orderId: row.id,
    date: receiptTime(row.paymentConfirmedAt ?? row.paymentStartedAt ?? row.createdAt, monetixRwanda)!,
    serviceName: row.serviceName,
    productName: row.productName || row.serviceName,
    maskedServiceAccount: row.maskedServiceAccount,
    maskedPaymentPhone: row.maskedPaymentPhone,
    value: row.amount,
    totalPaid,
    paymentStartedAt: receiptTime(row.paymentStartedAt, monetixRwanda),
    paymentConfirmedAt: receiptTime(row.paymentConfirmedAt, monetixRwanda),
    deliveryCompletedAt: receiptTime(row.deliveryCompletedAt, monetixRwanda),
    durationSeconds: row.paymentStartedAt && row.deliveryCompletedAt
      ? Math.max(0, Math.floor((row.deliveryCompletedAt.getTime() - row.paymentStartedAt.getTime()) / 1000)) : null,
    providerFeeAmount: row.collectionProvider === "stripe" ? row.providerFeeAmount : null,
    providerNetAmount: row.collectionProvider === "stripe" ? row.providerNetAmount : null,
    serviceCharge: Math.max(0, totalPaid - row.amount),
    paymentReference: row.providerPaymentTransactionId || row.id,
    accountName: receipt.accountName,
    voucher: receipt.voucher,
    receiptNumber: receipt.receiptNumber,
    units: receipt.units,
    unitsWorth: receipt.unitsWorth,
    ebmInvoice: receipt.ebmInvoice,
  });
  const filename = monetixRwanda
    ? `BEPAY-POCHI-${businessReceiptNumber}.pdf`
    : `${row.market === "monetix" ? "MONETIX" : "QTONE"}-receipt-${row.id}.pdf`;
  return { pdf, receiptNumber: businessReceiptNumber, filename };
}

async function claimMonetixWhatsAppReceipt(
  row: Order,
  recipientTransfersProviderConfirmed = false,
): Promise<Order | null> {
  if (row.market !== "monetix" || row.currencyCode.toUpperCase() !== "RWF" ||
    !row.deliveryReceiptCipher || !utilityReceiptAvailable(row)) return null;
  if (["playpawa", "besoft"].includes(row.collectionProvider) &&
      !recipientTransfersProviderConfirmed) return null;
  const receipt = JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt;
  if (receipt.whatsappReceiptStatus === "sending") {
    const lastUpdate = Date.parse(receipt.whatsappReceiptUpdatedAt ?? "");
    if (Number.isFinite(lastUpdate) && Date.now() - lastUpdate < 120_000) return null;
    await finishMonetixWhatsAppReceipt(row, "unknown").catch(() => {});
    return null;
  }
  if (receipt.whatsappReceiptStatus &&
    !["failed_pdf", "failed"].includes(receipt.whatsappReceiptStatus)) return null;
  if (["failed_pdf", "failed"].includes(receipt.whatsappReceiptStatus ?? "") &&
    Date.now() - Date.parse(receipt.whatsappReceiptUpdatedAt ?? "") < 60_000) return null;
  const nextReceipt: QtoneUtilityReceipt = {
    ...receipt,
    whatsappReceiptAttemptCount: (receipt.whatsappReceiptAttemptCount ?? 0) + 1,
    whatsappReceiptStatus: "sending",
    whatsappReceiptUpdatedAt: new Date().toISOString(),
    whatsappReceiptMessageId: undefined,
  };
  const [claimed] = await db.update(qtoneUtilityOrdersTable).set({
    deliveryReceiptCipher: encrypt(JSON.stringify(nextReceipt)),
    updatedAt: new Date(),
  }).where(and(
    eq(qtoneUtilityOrdersTable.id, row.id),
    eq(qtoneUtilityOrdersTable.status, "delivered"),
    eq(qtoneUtilityOrdersTable.deliveryReceiptCipher, row.deliveryReceiptCipher),
  )).returning();
  return claimed ?? null;
}

async function finishMonetixWhatsAppReceipt(
  row: Order,
  status: NonNullable<QtoneUtilityReceipt["whatsappReceiptStatus"]>,
  messageId?: string,
): Promise<void> {
  if (!row.deliveryReceiptCipher) return;
  const receipt = JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt;
  if (receipt.whatsappReceiptStatus !== "sending") return;
  const nextReceipt: QtoneUtilityReceipt = {
    ...receipt,
    whatsappReceiptStatus: status,
    whatsappReceiptUpdatedAt: new Date().toISOString(),
    ...(messageId ? { whatsappReceiptMessageId: messageId } : {}),
  };
  const [updated] = await db.update(qtoneUtilityOrdersTable).set({
    deliveryReceiptCipher: encrypt(JSON.stringify(nextReceipt)),
    updatedAt: new Date(),
  }).where(and(
    eq(qtoneUtilityOrdersTable.id, row.id),
    eq(qtoneUtilityOrdersTable.status, "delivered"),
    eq(qtoneUtilityOrdersTable.deliveryReceiptCipher, row.deliveryReceiptCipher),
  )).returning({ id: qtoneUtilityOrdersTable.id });
  if (updated && ["failed", "failed_pdf"].includes(status) &&
    (nextReceipt.whatsappReceiptAttemptCount ?? 0) < MONETIX_RECEIPT_MAX_ATTEMPTS) {
    const timer = setTimeout(() => {
      void (async () => {
        const [latest] = await db.select().from(qtoneUtilityOrdersTable)
          .where(eq(qtoneUtilityOrdersTable.id, row.id)).limit(1);
        if (latest) await startMonetixWhatsAppReceipt(latest);
      })().catch(() => {
        console.error("Monetix WhatsApp receipt retry failed.");
      });
    }, MONETIX_RECEIPT_RETRY_DELAY_MS);
    timer.unref();
  }
}

async function startMonetixWhatsAppReceipt(row: Order): Promise<void> {
  if (row.market !== "monetix" || row.currencyCode.toUpperCase() !== "RWF" ||
    !utilityReceiptAvailable(row)) return;
  const proof = await refreshUtilityReceiptCreditProof(row);
  if (!proof.confirmed) return;
  row = proof.order;
  const claimed = await claimMonetixWhatsAppReceipt(row, proof.confirmed);
  if (!claimed) return;
  void (async () => {
    let messageRequestStarted = false;
    try {
      const whatsappPhone = await findMonetixWhatsAppPhoneForOrder(claimed.id);
      const payerPhone = claimed.payerPhoneCipher ? decrypt(claimed.payerPhoneCipher) : null;
      const recipient = monetixWhatsAppReceiptRecipient(whatsappPhone, payerPhone);
      if (!recipient) throw new Error("A WhatsApp receipt recipient is not available.");
      const prepared = await buildUtilityReceiptPdf(claimed, proof.confirmed);
      if (!prepared?.receiptNumber) throw new Error("Receipt PDF is not ready.");
      messageRequestStarted = true;
      const receipt = claimed.deliveryReceiptCipher
        ? JSON.parse(decrypt(claimed.deliveryReceiptCipher)) as QtoneUtilityReceipt : null;
      const locale = await findMonetixWhatsAppLocaleForOrder(claimed.id, recipient);
       const customerCashback = claimed.cashbackEvidence
         ? monetixCustomerCashbackEvidence(claimed.cashbackEvidence) : null;
      const result = await sendMonetixWhatsAppPdf(
        recipient,
        prepared.pdf,
        prepared.filename,
        monetixWhatsAppReceiptCaption({
          locale,
          reference: claimed.id.slice(0, 8).toUpperCase(),
          voucher: receipt?.voucher ?? null,
          units: receipt?.units ?? null,
          cashback: customerCashback,
          receiptNumber: prepared.receiptNumber,
        }),
      );
      await finishMonetixWhatsAppReceipt(
        claimed,
        result.accepted ? "accepted" : result.status === null || result.status >= 500 ? "unknown" : "failed",
        result.providerMessageId,
      );
    } catch {
      await finishMonetixWhatsAppReceipt(claimed, messageRequestStarted ? "unknown" : "failed_pdf").catch(() => {});
    }
  })().catch(() => {
    // Receipt messaging cannot reverse a confirmed payment or delivered service.
  });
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
      const identified = { ...option, duration: starTimesBouquetDuration(option) };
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

function storedAirtelRecipient(cipher: string | null): AirtelRecipient | null {
  if (!cipher) return null;
  try {
    const value = record(JSON.parse(decrypt(cipher)));
    if (value?.source !== AIRTEL_NAME_SOURCE || typeof value.phoneNumber !== "string" ||
        typeof value.registeredName !== "string" || !value.registeredName.trim()) return null;
    const phoneNumber = normalizeAirtelRwandaPhone(value.phoneNumber);
    return phoneNumber ? { phoneNumber, registeredName: value.registeredName } : null;
  } catch { return null; }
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
  const monetixMessages: Record<string, string> = {
    payment_pending: row.paymentStatus === "review"
      ? "Payment needs confirmation. Do not pay again yet; check this reference later."
      : row.collectionProvider === "stripe"
        ? "Secure card checkout is ready. Complete payment in the Stripe page, then check this reference."
        : "Mobile Money request sent. Approve it on your phone, then check this reference.",
    fulfilling: "Payment received. The service network is confirming delivery.",
    delivered: "Service delivered.",
    cancelled: "Purchase cancelled before payment was requested.",
    payment_failed: "Payment failed. No service was delivered.",
    delivery_failed: "Payment was received, but service delivery needs support. Do not pay again.",
  };
  return GetQtoneUtilityOrderResponse.parse({
    market: row.market,
    cashback: row.cashbackEvidence
      ? monetixCustomerCashbackEvidence(row.cashbackEvidence)
      : null,
    verticalId: row.verticalId,
    collectionProvider: row.collectionProvider === "stripe" ? "stripe" :
      row.collectionProvider === "paypal" ? "paypal" : "mobile_money",
    paymentRoute: row.collectionProvider === "stripe" ? "card" :
      row.collectionProvider === "besoft" ? "alternate_mobile_money" :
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
    paymentStartedAt: row.paymentStartedAt?.toISOString() ?? null,
    paymentConfirmedAt: row.paymentConfirmedAt?.toISOString() ?? null,
    deliveryCompletedAt: row.deliveryCompletedAt?.toISOString() ?? null,
    durationSeconds: row.paymentStartedAt && row.deliveryCompletedAt
      ? Math.max(0, Math.floor((row.deliveryCompletedAt.getTime() - row.paymentStartedAt.getTime()) / 1000)) : null,
    accessExpiresAt: row.accessExpiresAt?.toISOString() ?? null,
    message: row.market === "monetix" ? monetixMessages[row.status] : messages[row.status],
    receiptWhatsappStatus: row.market === "monetix" && row.status === "delivered"
      ? row.currencyCode.toUpperCase() !== "RWF"
        ? "not_sent"
        : receipt?.whatsappReceiptStatus ?? "sending"
      : null,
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
      recordedAt: new Date().toISOString(),
      confirmedAt: null,
    } : transfer;
  });
}

function playPawaAirtimeProof(row: Order) {
  if (!row.playpawaEvidenceCipher) return [];
  try {
    const evidence = JSON.parse(decrypt(row.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence;
    return evidence.transfers.map((transfer, index) => ({
      beneficiary: transfer.expectedBeneficiary ?? evidence.expectedTransfers?.[index]?.beneficiary ?? "main",
      id: transfer.id,
      phone: transfer.expectedPhone ?? evidence.expectedTransfers?.[index]?.phone ?? null,
      typeId: transfer.expectedTypeId ?? evidence.expectedTransfers?.[index]?.typeId ?? null,
      reference: transfer.providerTransferReference ?? transfer.transactionId ?? transfer.id,
      providerReference: transfer.providerTransferReference ?? null,
      networkReference: transfer.mobileMoneyTransactionId ?? null,
      mobileMoneyTransactionId: transfer.mobileMoneyTransactionId ?? null,
      recipientWalletConfirmed: transfer.recipientWalletConfirmed === true,
      providerDisbursementConfirmed: transfer.providerDisbursementConfirmed === true,
      amount: transfer.expectedAmount ?? evidence.expectedTransfers?.[index]?.amount ?? null,
      state: transfer.state,
      recipientConfirmed: false,
      recordedAt: transfer.recordedAt ?? null,
      confirmedAt: transfer.confirmedAt ?? null,
    }));
  } catch {
    return [];
  }
}

async function refreshUtilityReceiptCreditProof(row: Order): Promise<{ order: Order; confirmed: boolean }> {
  const requiresPlayPawaProof = row.collectionProvider === "playpawa";
  const requiresBeSoftProof = row.market === "monetix" && row.collectionProvider === "besoft";
  if (!requiresPlayPawaProof && !requiresBeSoftProof) {
    return { order: row, confirmed: true };
  }
  if (!utilityReceiptAvailable(row) || !row.amount || !row.companyPolicyCipher || !row.payerPhoneCipher) {
    return { order: row, confirmed: false };
  }
  const amount = row.customerChargeAmount ?? row.amount;
  const credits = utilityPaymentCreditsFromSnapshot(
    row.companyPolicyCipher, row.amount, decrypt(row.payerPhoneCipher), row.id,
  )?.filter(credit => credit.amount > 0);
  if (!credits) return { order: row, confirmed: false };

  if (row.collectionProvider === "playpawa") {
    if (!row.collectionConfirmed || row.collectedAmount !== amount) return { order: row, confirmed: false };
    const refreshed = await refreshMonetixCashbackProof(row);
    const proofs = playPawaAirtimeProof(refreshed).flatMap(proof =>
      proof.phone && (proof.typeId === 1 || proof.typeId === 2) && proof.amount !== null
        ? [{
          beneficiary: proof.beneficiary, phone: proof.phone, amount: proof.amount,
          typeId: proof.typeId, state: proof.state,
          providerReference: proof.providerReference,
          providerDisbursementConfirmed: proof.providerDisbursementConfirmed,
          recipientWalletConfirmed: proof.recipientWalletConfirmed,
        }]
        : [],
    );
    return { order: refreshed, confirmed: utilitySplitCreditsConfirmed(credits, proofs) };
  }

  if (!row.providerPaymentTransactionId) return { order: row, confirmed: false };
  const evidence = await readBeSoftCollection(
    row.providerPaymentTransactionId, amount, row.currencyCode.toUpperCase(),
  );
  const creditEvidence = "creditEvidence" in evidence ? evidence.creditEvidence : [];
  const beneficiaries = credits.length ? credits.map(credit => credit.beneficiary) : ["main"];
  const allCreditsConfirmed = evidence.debitStatus === "succeeded" &&
    evidence.creditStatus === "succeeded" &&
    creditEvidence.length === beneficiaries.length &&
    beneficiaries.every(beneficiary => {
      const matches = creditEvidence.filter(credit => credit.beneficiary === beneficiary);
      return matches.length === 1 && matches[0].status === "succeeded" &&
        !!matches[0].reference?.trim();
    });
  const cashbackCredit = creditEvidence.find(credit => credit.beneficiary === "cashback");
  if (allCreditsConfirmed && cashbackCredit?.reference && row.cashbackEvidence) {
    // Save individual GET confirmation for the receipt caption. This is provider
    // evidence, not an independently verified customer-wallet transaction ID.
    row = await updateOrder(row.id, { collectionProviderStatus: "succeeded", cashbackEvidence: {
      ...row.cashbackEvidence,
      providerTransferState: "succeeded",
      providerDisbursementConfirmed: true,
      providerTransferReference: cashbackCredit.reference,
    } });
  }
  return { order: row, confirmed: allCreditsConfirmed };
}

async function updateOrder(id: string, patch: Partial<typeof qtoneUtilityOrdersTable.$inferInsert>): Promise<Order> {
  const [row] = await db.update(qtoneUtilityOrdersTable).set({
    ...patch, updatedAt: new Date(),
    // A late pending lookup must not overwrite another instance's proved credit.
    ...(patch.cashbackEvidence ? { cashbackEvidence: sql`case when
      ${qtoneUtilityOrdersTable.cashbackEvidence}->>'state'='paid'
      and ${qtoneUtilityOrdersTable.cashbackEvidence}->>'recipientWalletConfirmed'='true'
      and (${qtoneUtilityOrdersTable.market}<>'monetix' or (
        ${qtoneUtilityOrdersTable.cashbackEvidence}->>'providerTransferState'='succeeded'
        and exists (select 1 from monetix_cashback_credits settled
          where settled.order_id=${qtoneUtilityOrdersTable.id}
          and settled.network_reference=${qtoneUtilityOrdersTable.cashbackEvidence}->>'mobileMoneyTransactionId'
          and settled.amount=(${qtoneUtilityOrdersTable.cashbackEvidence}->>'amount')::integer)))
      then ${qtoneUtilityOrdersTable.cashbackEvidence}
      else ${JSON.stringify(patch.cashbackEvidence)}::jsonb end` } : {}),
  })
    .where(eq(qtoneUtilityOrdersTable.id, id)).returning();
  if (!row) throw new Error("Utility order not found.");
  await observeCashbackOrder(row);
  return row;
}

async function responseWithPayment(row: Order) {
  const result = responseFor(row);
  if (row.collectionProvider === "stripe") {
    if (row.status !== "payment_pending" || !row.providerPaymentTransactionId) return result;
    try {
      const { getUncachableStripeClient } = await import("../stripeClient");
      const session = await (await getUncachableStripeClient()).checkout.sessions.retrieve(row.providerPaymentTransactionId);
      const checkoutUrl = session.status === "open" && session.url &&
        new URL(session.url).hostname === "checkout.stripe.com" ? session.url : null;
      return { ...result, checkoutUrl };
    } catch {
      return { ...result, checkoutUrl: null };
    }
  }
  if (row.collectionProvider !== "paypal") return result;
  const id = row.providerPaymentTransactionId?.startsWith("paypal:") ? row.providerPaymentTransactionId.slice(7) : null;
  if (!id) return result;
  const [payment] = await db.select().from(paypalCommerceTable).where(and(
    eq(paypalCommerceTable.id, id), eq(paypalCommerceTable.subjectId, row.id),
  ));
  return { ...result, paypalPaymentId: payment?.id ?? null, paypalAmountMinor: payment?.amountMinor ?? null,
    checkoutUrl: payment?.status === "pending" ? payment.approvalUrl : null };
}

async function reconcilePlayPawaOrder(row: Order, forceLookup = false): Promise<Order> {
  const waitingForCredits = row.paymentStatus === "succeeded" &&
    ["transfer_pending", "transfer_review"].includes(row.collectionProviderStatus ?? "");
  if ((!forceLookup && row.status !== "payment_pending" && !waitingForCredits) || !row.providerPaymentTransactionId || !row.amount) return row;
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
      ...statusPatch, paymentStatus: "failed", status: "payment_failed", cashbackEvidence: null,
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
    // Recover missing submission IDs only from the original verified collection.
    const discovered = playPawaTransferEvidence(body);
    if (discovered.length) {
      const ids = new Set(evidence.transfers.map(transfer => transfer.id).filter(Boolean));
      evidence.transfers.push(...discovered.filter(transfer => transfer.id && !ids.has(transfer.id)));
    }
    const expectedTransfers = evidence.expectedTransfers ??
      (row.amount && row.payerPhoneCipher
        ? utilityPaymentCreditsFromSnapshot(row.companyPolicyCipher, row.amount, decrypt(row.payerPhoneCipher), row.id)
          ?.filter(credit => credit.amount > 0).map(credit => ({
            phone: credit.phone, amount: credit.amount, typeId: credit.typeId, beneficiary: credit.beneficiary,
          })) : null) ??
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
          collectionId: row.providerPaymentTransactionId,
        });
        return {
          ...classified,
          expectedPhone: expected.phone,
          expectedAmount: expected.amount,
          expectedTypeId: expected.typeId,
          expectedBeneficiary: expected.beneficiary ?? "main",
          recordedAt: transfer.recordedAt,
          confirmedAt: row.market !== "monetix"
            ? classified.state === "succeeded" ? transfer.confirmedAt ?? new Date().toISOString() : transfer.confirmedAt ?? null
            : classified.state === "succeeded" && classified.mobileMoneyTransactionId
              ? transfer.mobileMoneyTransactionId ? transfer.confirmedAt ?? new Date().toISOString() : new Date().toISOString()
              : null,
        };
      } catch { return { ...transfer, state: "pending" as const }; }
    }));
    const complete = expectedTransfers.length > 0 && transfers.length === expectedTransfers.length &&
      transfers.every(t => t.state === "succeeded" &&
        (row.market !== "monetix" || !!t.mobileMoneyTransactionId));
    const review = transfers.length !== expectedTransfers.length ||
      transfers.some(t => t.state === "review" || t.state === "failed");
    row = await updateOrder(row.id, {
      ...statusPatch, playpawaEvidenceCipher: encrypt(JSON.stringify({ ...evidence, expectedTransfers, transfers })),
      paymentStatus: "succeeded",
      paymentConfirmedAt: row.paymentConfirmedAt ?? new Date(),
      ...(row.status === "payment_pending" ? { status: "fulfilling" } : {}),
      collectionProviderStatus: complete ? result.providerStatus : review ? "transfer_review" : "transfer_pending",
    });
    return row;
  }
  const [confirmed] = await db.update(qtoneUtilityOrdersTable).set({
    ...statusPatch, paymentStatus: "succeeded", status: "fulfilling",
    paymentConfirmedAt: row.paymentConfirmedAt ?? new Date(),
  }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "payment_pending"))).returning();
  return confirmed ?? row;
}

async function syncUtilityCashbackEvidence(row: Order): Promise<Order> {
  if ((row.collectionProvider === "playpawa" ||
      (row.market === "monetix" && row.collectionProvider === "besoft")) &&
      row.amount && row.companyPolicyCipher) {
    const credits = row.payerPhoneCipher
      ? utilityPaymentCreditsFromSnapshot(row.companyPolicyCipher, row.amount, decrypt(row.payerPhoneCipher), row.id) : null;
    const cashback = credits?.find(credit => credit.beneficiary === "cashback");
    const proof = playPawaAirtimeProof(row).find(item => item.beneficiary === "cashback");
    if (cashback) {
      const providerDisbursementConfirmed = proof?.providerDisbursementConfirmed === true ||
        (row.collectionProvider === "besoft" && row.collectionProviderStatus === "succeeded" &&
          row.cashbackEvidence?.providerDisbursementConfirmed === true);
      const providerReportedReference = providerDisbursementConfirmed
        ? proof?.providerReference ?? row.cashbackEvidence?.providerTransferReference ?? null : null;
      const providerTransferState = proof?.state ?? row.cashbackEvidence?.providerTransferState ?? null;
      const recipientWalletConfirmed = row.cashbackEvidence?.recipientWalletConfirmed === true;
      const mobileMoneyTransactionId = recipientWalletConfirmed
        ? proof?.mobileMoneyTransactionId ?? row.cashbackEvidence?.mobileMoneyTransactionId ?? null : null;
      let conflict = false;
      if (row.market === "monetix" && mobileMoneyTransactionId && proof?.id && recipientWalletConfirmed) {
        try {
          await registerCashbackCredit({ orderId: row.id, transferId: proof.id,
            networkReference: mobileMoneyTransactionId, amount: cashback.amount, recipient: cashback.phone });
        } catch {
          conflict = true;
        }
      } else if (row.market === "monetix" && mobileMoneyTransactionId && recipientWalletConfirmed) {
        conflict = true;
      }
      row = await updateOrder(row.id, {
        ...(conflict ? { cashbackLastError: "A cashback credit identity conflicted with a recorded payment." } : {}),
        cashbackEvidence: {
        amount: cashback.amount, collectionAmount: credits!.filter(credit => credit.beneficiary !== "cashback")
          .reduce((sum, credit) => sum + credit.amount, 0),
        rewardDestination: row.cashbackEvidence?.rewardDestination ?? "cashback",
        recipientWalletConfirmed,
        providerDisbursementConfirmed: providerDisbursementConfirmed && !!providerReportedReference,
        state: conflict ? "review" : monetixCashbackState(
          providerTransferState, mobileMoneyTransactionId, recipientWalletConfirmed,
        ),
        reference: mobileMoneyTransactionId,
        mobileMoneyTransactionId,
        providerTransferState: conflict ? "review" : providerTransferState,
        providerTransferReference: providerReportedReference ?? row.cashbackEvidence?.providerTransferReference ??
          row.cashbackEvidence?.reference ?? null,
        recordedAt: row.cashbackEvidence?.recordedAt ?? proof?.recordedAt ?? row.paymentStartedAt?.toISOString(),
        confirmedAt: recipientWalletConfirmed && mobileMoneyTransactionId
          ? proof?.confirmedAt ?? row.cashbackEvidence?.confirmedAt ?? row.paymentConfirmedAt?.toISOString() ?? new Date().toISOString()
          : null,
      } });
    }
  }
  if (row.market === "monetix" && row.cashbackEvidence?.rewardDestination === "ejoheza") await syncSavingsProof(row);
  await observeCashbackOrder(row);
  return row;
}

// The cashback leg can still be crediting when the utility is delivered. Keep polling the
// transfer until it returns the Mobile Money financial reference, then record it.
async function refreshMonetixCashbackProof(row: Order): Promise<Order> {
  if (row.collectionProvider !== "playpawa" || !row.playpawaEvidenceCipher ||
    row.paymentStatus !== "succeeded") return row;
  const evidence = JSON.parse(decrypt(row.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence;
  const expectedTransfers = evidence.expectedTransfers ?? (
    row.amount && row.payerPhoneCipher
      ? utilityPaymentCreditsFromSnapshot(row.companyPolicyCipher, row.amount, decrypt(row.payerPhoneCipher), row.id)
        ?.filter(credit => credit.amount > 0).map(credit => ({
          phone: credit.phone, amount: credit.amount, typeId: credit.typeId, beneficiary: credit.beneficiary,
        })) ?? [] : []);
  let changed = false;
  let lookupFailed = false;
  const transfers = await Promise.all(evidence.transfers.map(async (transfer, index) => {
    let expected = expectedTransfers.find(item => item.beneficiary === transfer.expectedBeneficiary) ?? expectedTransfers[index];
    if (!transfer.id || !expected) return { ...transfer, state: "review" as const, mobileMoneyTransactionId: null };
    try {
      const body = await getPlayPawaTransferStatus(transfer.id);
      let classified = classifyPlayPawaTransfer(body, {
        id: transfer.id, transactionId: transfer.transactionId,
        phone: expected.phone, amount: expected.amount, typeId: expected.typeId,
        collectionId: row.providerPaymentTransactionId,
      });
      // Match by verified identity, not the provider's array ordering.
      if (classified.state === "review") {
        const matches = expectedTransfers.map(candidate => ({ expected: candidate, classified: classifyPlayPawaTransfer(body, {
          id: transfer.id!, transactionId: transfer.transactionId, phone: candidate.phone,
          amount: candidate.amount, typeId: candidate.typeId, collectionId: row.providerPaymentTransactionId,
        }) })).filter(candidate => candidate.classified.state !== "review");
        if (matches.length === 1) { expected = matches[0].expected; classified = matches[0].classified; }
      }
      changed = true;
      return {
        ...transfer,
        ...classified,
        expectedPhone: expected.phone,
        expectedAmount: expected.amount,
        expectedTypeId: expected.typeId,
        expectedBeneficiary: expected.beneficiary ?? transfer.expectedBeneficiary ?? "main",
        recordedAt: transfer.recordedAt,
        confirmedAt: classified.state === "succeeded" && classified.mobileMoneyTransactionId
          ? transfer.mobileMoneyTransactionId ? transfer.confirmedAt ?? new Date().toISOString() : new Date().toISOString()
          : null,
      };
    } catch { lookupFailed = true; return transfer; }
  }));
  if (!changed && !lookupFailed) return syncUtilityCashbackEvidence(row);
  const complete = expectedTransfers.length > 0 && transfers.length === expectedTransfers.length &&
    transfers.every(t => t.state === "succeeded" && !!t.mobileMoneyTransactionId);
  const review = transfers.some(t => t.state === "review" || t.state === "failed");
  row = await updateOrder(row.id, {
    playpawaEvidenceCipher: encrypt(JSON.stringify({ ...evidence, expectedTransfers, transfers })),
    cashbackLastError: lookupFailed ? "Original provider transfer lookup is unavailable; no new payment was submitted." : null,
    ...(["transfer_pending", "transfer_review"].includes(row.collectionProviderStatus ?? "")
      ? { collectionProviderStatus: complete ? "SUCCESSFUL" : review ? "transfer_review" : "transfer_pending" } : {}),
  });
  return syncUtilityCashbackEvidence(row);
}

/** Only original provider lookups: safe even after supplier delivery failed. Never submits money. */
export async function reconcileMonetixCashbackOnly(orderId: string, requireCheck = false) {
  const [original] = await db.select().from(qtoneUtilityOrdersTable).where(and(
    eq(qtoneUtilityOrdersTable.id, orderId), eq(qtoneUtilityOrdersTable.market, "monetix"),
  ));
  if (!original || original.collectionProvider !== "playpawa" || !original.paymentStartedAt) {
    throw new Error("Original Mobile Money payment not found.");
  }
  const [claimed] = await db.update(qtoneUtilityOrdersTable).set({
    cashbackNextCheckAt: new Date(Date.now() + 120000),
    cashbackCheckAttempts: sql`${qtoneUtilityOrdersTable.cashbackCheckAttempts} + 1`,
    lastProviderCheckAt: new Date(),
  }).where(and(eq(qtoneUtilityOrdersTable.id, orderId),
    or(isNull(qtoneUtilityOrdersTable.cashbackNextCheckAt), lt(qtoneUtilityOrdersTable.cashbackNextCheckAt, new Date())),
  )).returning();
  if (!claimed) {
    if (requireCheck) throw new Error("An original-payment check is already running or scheduled.");
    return original;
  }
  let row = claimed;
  try {
    const evidence: PlayPawaCombinedEvidence | null = row.playpawaEvidenceCipher
      ? JSON.parse(decrypt(row.playpawaEvidenceCipher)) : null;
    const frozenTransfers = row.amount && row.payerPhoneCipher
      ? utilityPaymentCreditsFromSnapshot(row.companyPolicyCipher, row.amount, decrypt(row.payerPhoneCipher), row.id)
        ?.filter(credit => credit.amount > 0) : null;
    const missingTransferIds = !!evidence && (evidence.expectedTransfers?.length ?? frozenTransfers?.length ?? 1) >
      evidence.transfers.filter(transfer => transfer.id).length;
    if (row.providerPaymentTransactionId && (row.paymentStatus !== "succeeded" || missingTransferIds)) {
      row = await reconcilePlayPawaOrder(row, true);
    }
    if (row.paymentStatus === "succeeded") row = await refreshMonetixCashbackProof(row);
    if (isRraUtilityOrder(row)) {
      await db.transaction(tx => recordCompanyUtilitySale(tx, row, playPawaAirtimeProof(row)));
    }
    await observeCashbackOrder(row);
    return await updateOrder(row.id, { cashbackNextCheckAt: new Date(Date.now() + cashbackCheckDelay(row.cashbackCheckAttempts)) });
  } catch (error) {
    row = await updateOrder(row.id, {
      cashbackLastError: "Original provider lookup could not be completed. No new debit or credit was submitted.",
      cashbackNextCheckAt: new Date(Date.now() + cashbackCheckDelay(row.cashbackCheckAttempts)),
    });
    await observeCashbackOrder(row);
    throw error;
  }
}

export async function reconcileOrder(
  original: Order,
  options: { sendMonetixWhatsAppReceipt?: boolean } = {},
): Promise<Order> {
  let row = original;
  const sendWhatsAppReceipt = options.sendMonetixWhatsAppReceipt !== false;
  if (isRraUtilityOrder(row) && ["delivered", "delivery_failed"].includes(row.status)) {
    row = await reconcileRraPaymentOnly(row.id, row.market) ?? row;
    if (sendWhatsAppReceipt && row.status === "delivered") void startMonetixWhatsAppReceipt(row).catch(() => {});
    return row;
  }
  if (row.market === "monetix" && row.paymentStatus === "succeeded" && row.status === "delivery_failed") {
    return reconcileMonetixCashbackOnly(row.id);
  }
  if (row.status === "delivered") {
    row = await refreshMonetixCashbackProof(row).catch(() => row);
    if (row.cashbackEvidence?.rewardDestination === "ejoheza") await syncSavingsProof(row);
    if (sendWhatsAppReceipt) void startMonetixWhatsAppReceipt(row).catch(() => {});
    return row;
  }
  if (row.collectionProvider === "stripe" && row.status === "payment_pending") {
    row = await refreshMonetixUtilityCardOrder(row);
  }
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
            paymentConfirmedAt: row.paymentConfirmedAt ?? new Date(),
            collectedAmount: row.customerChargeAmount ?? row.amount, collectionProviderStatus: providerStatus,
          });
        } else if (row.status === "payment_pending" && (status === "failed" || status === "succeeded")) {
          row = await updateOrder(row.id, {
            paymentStatus: status, collectionProviderStatus: providerStatus,
            collectionConfirmed: status === "succeeded",
            ...(status === "succeeded" ? { paymentConfirmedAt: row.paymentConfirmedAt ?? new Date() } : {}),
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
  row = await syncUtilityCashbackEvidence(row);
  if (row.collectionConfirmed && row.paymentStatus === "succeeded" && row.companyPolicyCipher) {
    await db.transaction(tx => recordCompanyUtilitySale(tx, row, playPawaAirtimeProof(row)));
  }
  if (row.status !== "fulfilling" || row.paymentStatus !== "succeeded" || !row.amount) return row;
  if (!row.efasheExecutionStartedAt) {
    const bundleOptions = row.amountOptions.filter(option => option.bundleId);
    const selected = bundleOptions.filter(option => option.selected);
    const needsBundle = utilityRequiresBundleSelection(row.verticalId, row.serviceName);
    if ((needsBundle && !bundleOptions.length) || (bundleOptions.length &&
      (selected.length !== 1 || selected[0].amount !== row.amount ||
        (isStarTimesService(row.verticalId, row.serviceName)
          ? !isStarTimesBouquetOption(selected[0])
          : selected[0].extraInfoKey !== "bundle_id")))) {
      return updateOrder(row.id, { status: "delivery_failed", deliveryStatus: "failed" });
    }
    // Only one worker/request may submit the vend. The supplier trxId is its idempotency key.
    const [claimed] = await db.update(qtoneUtilityOrdersTable).set({
      efasheExecutionStartedAt: new Date(), updatedAt: new Date(),
    }).where(and(
      eq(qtoneUtilityOrdersTable.id, row.id),
      eq(qtoneUtilityOrdersTable.status, "fulfilling"),
      eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
      eq(qtoneUtilityOrdersTable.collectionConfirmed, true),
      isNull(qtoneUtilityOrdersTable.efasheExecutionStartedAt),
    )).returning();
    if (!claimed) return row;
    row = claimed;
    await observeCashbackOrder(row);
    try {
      const result = await executeEfasheVend({
        trxId: row.efasheTransactionId,
        verticalId: row.verticalId,
        customerAccountNumber: decrypt(row.serviceAccountCipher),
        amount: row.amount!,
        deliveryMethodId: row.deliveryMethodId,
        deliverTo: row.deliveryMethodId === "sms" && row.payerPhoneCipher ? decrypt(row.payerPhoneCipher) : "",
        ...(selected[0]?.bundleId && isSafeUtilityExtraInfoKey(selected[0].extraInfoKey)
          ? { extraInfo: { [selected[0].extraInfoKey]: selected[0].bundleId } } : {}),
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
        ...(row.market === "monetix" && result.ebmInvoice
          ? { ebmInvoice: result.ebmInvoice, ebmCheckedAt: new Date().toISOString() } : {}),
        accountName: result.customerAccountName || null,
        voucher: result.spVendInfo.voucher || null,
        receiptNumber: result.spVendInfo.receiptNo || null,
        units: result.spVendInfo.units || null,
        unitsWorth: result.spVendInfo.unitsWorth || null,
      };
      const [delivered] = await db.transaction(async (tx) => {
        const [updated] = await tx.update(qtoneUtilityOrdersTable).set({
          status: "delivered", deliveryStatus: "succeeded",
          deliveryCompletedAt: row.deliveryCompletedAt ?? new Date(),
          accessExpiresAt: row.market === "qtone" ? qtoneUtilityAccessExpiresAt() : null,
          deliveryReceiptCipher: encrypt(JSON.stringify(receipt)), updatedAt: new Date(),
        }).where(and(eq(qtoneUtilityOrdersTable.id, row.id), eq(qtoneUtilityOrdersTable.status, "fulfilling"))).returning();
        if (!updated || !updated.amount) return [updated];
        if (updated.market === "monetix") return [updated];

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
      if (delivered) {
        if (sendWhatsAppReceipt) void startMonetixWhatsAppReceipt(delivered).catch(() => {});
        return delivered;
      }
      const [current] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, row.id)).limit(1);
      return current ?? row;
    }
  } catch {
    // An uncertain status must remain pending, never be represented as delivery or trigger another charge.
  }
  if (sendWhatsAppReceipt) void startMonetixWhatsAppReceipt(row).catch(() => {});
  return row;
}

/** Recheck existing RRA payment/transfer references only; never starts collection, credit or utility delivery. */
export async function reconcileRraPaymentOnly(orderId: string, market: "qtone" | "monetix"): Promise<Order | null> {
  const [original] = await db.select().from(qtoneUtilityOrdersTable).where(eq(qtoneUtilityOrdersTable.id, orderId)).limit(1);
  if (!original || original.market !== market || !isRraUtilityOrder(original)) return null;
  let row = original;
  if (row.collectionProvider === "playpawa") {
    row = await reconcilePlayPawaOrder(row, true);
    if (row.paymentStatus === "succeeded") row = await refreshMonetixCashbackProof(row);
  } else if (row.collectionProvider === "besoft" && row.providerPaymentTransactionId && row.amount) {
    const evidence = await readBeSoftCollection(row.providerPaymentTransactionId, row.customerChargeAmount ?? row.amount);
    const providerStatus = evidence.debitStatus === "succeeded" && evidence.creditStatus === "failed"
      ? "credit_failed_review"
      : evidence.debitStatus === "succeeded" && evidence.creditStatus !== "succeeded"
        ? "credit_pending" : evidence.status ?? "pending";
    if (evidence.debitStatus === "succeeded") {
      row = await updateOrder(row.id, {
        status: row.status === "payment_pending" ? "fulfilling" : row.status,
        paymentStatus: "succeeded", collectionConfirmed: true,
        paymentConfirmedAt: row.paymentConfirmedAt ?? new Date(),
        collectedAmount: row.customerChargeAmount ?? row.amount,
        collectionProviderStatus: providerStatus,
      });
    } else if (evidence.debitStatus === "failed" && row.paymentStatus !== "succeeded") {
      row = await updateOrder(row.id, {
        status: "payment_failed", paymentStatus: "failed", collectionConfirmed: false,
        collectionProviderStatus: providerStatus, collectedAmount: null,
      });
    } else {
      row = await updateOrder(row.id, { collectionProviderStatus: providerStatus });
    }
  } else {
    return row;
  }

  if (row.paymentStatus === "succeeded" && row.collectionConfirmed && row.companyPolicyCipher) {
    let providerProof: UtilityCompanyTransferProof[] = playPawaAirtimeProof(row);
    if (row.collectionProvider === "besoft") {
      const [collection] = await db.select({
        creditReference: besoftCollectionsTable.creditReference,
        creditStatus: besoftCollectionsTable.creditStatus,
        checkedAt: besoftCollectionsTable.checkedAt,
      }).from(besoftCollectionsTable)
        .where(eq(besoftCollectionsTable.requestKey, `qtone-utility-${row.id}`)).limit(1);
      try {
        const parsed = JSON.parse(collection?.creditReference ?? "null") as unknown;
        providerProof = Array.isArray(parsed)
          ? parsed.flatMap((item: unknown) => {
            if (!item || typeof item !== "object") return [];
            const transfer = item as Record<string, unknown>;
            if (typeof transfer.beneficiary !== "string") return [];
            return [{
              beneficiary: transfer.beneficiary,
              reference: typeof transfer.reference === "string" ? transfer.reference : null,
              state: typeof transfer.status === "string" ? transfer.status : "pending",
              recordedAt: row.paymentStartedAt?.toISOString() ?? null,
              confirmedAt: transfer.status === "succeeded" ? collection?.checkedAt?.toISOString() ?? null : null,
            }];
          })
          : [{ beneficiary: "main", reference: collection?.creditReference ?? null,
            state: collection?.creditStatus ?? "pending",
            recordedAt: row.paymentStartedAt?.toISOString() ?? null,
            confirmedAt: collection?.creditStatus === "succeeded" ? collection?.checkedAt?.toISOString() ?? null : null }];
      } catch {
        providerProof = [{ beneficiary: "main", reference: collection?.creditReference ?? null,
          state: collection?.creditStatus ?? "pending",
          recordedAt: row.paymentStartedAt?.toISOString() ?? null,
          confirmedAt: collection?.creditStatus === "succeeded" ? collection?.checkedAt?.toISOString() ?? null : null }];
      }
    }
    await db.transaction(tx => recordCompanyUtilitySale(tx, row, providerProof));
  }
  return row;
}

router.get("/qtone/utilities/catalog", async (req, res): Promise<void> => {
  try {
    const services = await getEfasheActiveRwandaServices();
    const mobileMoney = await customerMobileMoneyProviders();
    const market = resolvePlatformMarket(req);
    const playpawaPayee = (market === "monetix" ? monetixCollectionPayee("RW") : await mainCollectionNumber()).replace(/^\+/, "");
    const besoftDestination = market === "monetix" ? monetixCollectionPayee("RW") : await mainCollectionNumber();
    res.setHeader("Cache-Control", "private, max-age=60");
    res.json(GetQtoneUtilityCatalogResponse.parse({
      playpawaAvailable: mobileMoney.mopay && playPawaConfigured() && /^2507\d{8}$/.test(playpawaPayee),
      besoftAvailable: mobileMoney.besoft && await beSoftCollectionAvailable("RW", besoftDestination.replace(/^\+/, "")),
      paypalAvailable: market === "qtone" && commercePaypalReady("qtone"),
      stripeCardAvailable: resolvePlatformMarket(req) === "monetix" && monetixStripeReady(),
      services: services.map(service => ({ verticalId: service.id, name: service.name })),
      checkedAt: new Date().toISOString(),
    }));
  } catch {
    res.status(503).json({ error: "The live service catalog is temporarily unavailable. No payment has been started." });
  }
});

router.post("/qtone/utilities/verify-payer", requireQtoneAuthOrMonetixUtilityChannel, async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  const parsed = VerifyQtoneUtilityPayerBody.safeParse(req.body);
  const payerPhone = parsed.success ? normalizePlayPawaMtnPhone(parsed.data.payerPhone) : null;
  if (!parsed.success || !payerPhone) {
    res.status(400).json({ error: "Enter a valid Rwanda MTN Mobile Money number to check its registered name." });
    return;
  }
  const verification = await verifyUtilityPayerName(payerPhone);
  res.json(VerifyQtoneUtilityPayerResponse.parse(verification));
});

router.post("/qtone/utilities/validate", requireQtoneAuthOrMonetixUtilityChannel, async (req, res): Promise<void> => {
  let requestedVerticalId: string | null = null;
  let providerValidationStarted = false;
  try {
    if (!allowed(req, res)) return;
    const parsed = ValidateQtoneUtilityBody.safeParse(req.body);
    if (!parsed.success || !/^[+A-Za-z0-9][A-Za-z0-9 ./_-]{2,79}$/.test(parsed.data.customerAccountNumber.trim())) {
      res.status(400).json({ error: "Choose a service and enter its valid phone, meter, decoder or account reference." });
      return;
    }
    requestedVerticalId = parsed.data.verticalId;
    const account = parsed.data.customerAccountNumber.trim();
    const service = (await getEfasheActiveRwandaServices()).find(item => item.id === parsed.data.verticalId);
    if (!service) {
      res.status(400).json({ error: "This service is not active in the supplier catalog." });
      return;
    }
    providerValidationStarted = true;
    const validation = await validateEfasheVend(service.id, account);
    const details = quoteDetails(validation);
    const isStarTimes = isStarTimesService(service.id, service.name, validation.pdtName, validation.svcProviderName);
    if (isStarTimes && (!details || !details.amountOptions.some(isStarTimesBouquetOption))) {
      res.status(409).json({
        error: "The supplier did not return a valid selectable StarTimes bouquet. No payment was started.",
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
      } catch (error) {
        const statusCode = error && typeof error === "object" && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : null;
        req.log.warn({ provider: "mobile_money", operation: "recipient_lookup", market: resolvePlatformMarket(req), statusCode }, "Utility recipient validation unavailable");
        res.status(503).json({
          error: "We could not verify this MTN number. Check the number or try again later; no payment has been started.",
          paymentStarted: false,
        });
        return;
      }
    }
    let verifiedAirtelRecipient: AirtelRecipient | null = null;
    if (isAirtelPhoneService(service.id, account)) {
      try {
        verifiedAirtelRecipient = await getAirtelRecipient(account);
        req.log.info({ provider: "airtel_rw", operation: "recipient_lookup", result: "verified" }, "Utility recipient name verified");
      } catch {
        // A missing owner name must not prevent buying airtime or a bundle.
        // Do not log KYC data, bearer tokens or provider response bodies.
        req.log.warn({ provider: "airtel_rw", operation: "recipient_lookup", result: "unavailable" }, "Utility recipient name unavailable");
      }
    }
    const recipientName = verifiedMtnRecipient?.registeredName || verifiedAirtelRecipient?.registeredName || validation.customerAccountName?.trim() || null;
    const id = randomUUID();
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(Date.now() + 10 * 60_000);
    await db.insert(qtoneUtilityOrdersTable).values({
      id, userId: await getQtoneUserId(req) ?? null,
      market: resolvePlatformMarket(req),
      receiptTokenHash: hash(`${id}:${token}`),
      verticalId: service.id, serviceName: service.name,
      providerName: validation.svcProviderName || validation.pdtName,
      productId: validation.pdtId, productName: validation.pdtName,
      deliveryMethodId: details.deliveryMethodId,
      pricingType: validation.vendUnitId, minAmount: resolvePlatformMarket(req) === "monetix" ? Math.max(50, details.minAmount) : details.minAmount,
      maxAmount: details.maxAmount, amountOptions: details.amountOptions,
      availableTrxBalance: Math.min(2_147_483_647, Math.max(0, Math.floor(validation.availTrxBalance))),
      serviceAccountCipher: encrypt(account), maskedServiceAccount: masked(account),
      recipientNameCipher: verifiedMtnRecipient
        ? recipientVerificationCipher(verifiedMtnRecipient.phoneNumber, verifiedMtnRecipient.registeredName)
        : verifiedAirtelRecipient ? encrypt(JSON.stringify({ source: AIRTEL_NAME_SOURCE, ...verifiedAirtelRecipient }))
        : recipientName ? encrypt(recipientName) : null,
      efasheTransactionId: validation.trxId, quoteExpiresAt: expires,
    });
    setReceipt(req, res, id, token);
    const response = ValidateQtoneUtilityResponse.parse({
      quoteId: id, serviceName: service.name,
      productName: validation.pdtName,
      providerName: validation.svcProviderName || validation.pdtName,
      recipientName,
      maskedServiceAccount: masked(account),
      mtnRecipientVerified: !!verifiedMtnRecipient,
      mtnRecipientPhone: verifiedMtnRecipient?.phoneNumber ?? null,
      airtelRecipientVerified: !!verifiedAirtelRecipient,
      airtelRecipientPhone: verifiedAirtelRecipient?.phoneNumber ?? null,
      pricingType: validation.vendUnitId, minAmount: resolvePlatformMarket(req) === "monetix" ? Math.max(50, details.minAmount) : details.minAmount,
      maxAmount: details.maxAmount, amountOptions: details.amountOptions,
      stockAvailable: true, currencyCode: "RWF", expiresAt: expires.toISOString(),
    });
    const channel = verifyMonetixUtilityChannelRequest(req);
    res.json(channel ? { ...response, receiptToken: token } : response);
  } catch (error) {
    req.log.warn({ provider: "efashe", operation: "validate", market: resolvePlatformMarket(req),
      statusCode: error instanceof EfasheUnavailableError ? error.statusCode : null }, "Utility supplier validation unavailable");
    if (providerValidationStarted && error instanceof EfasheUnavailableError && error.statusCode === 400) {
      const accountKind = requestedVerticalId === "electricity" ? "electricity meter number" : "service account number";
      res.status(400).json({
        error: `The supplier could not validate this ${accountKind}. Check it and try again. No payment was started.`,
        paymentStarted: false,
      });
      return;
    }
    res.status(503).json({ error: "The supplier could not validate this account. Check the reference and try again. You have not been charged." });
  }
});

router.get("/qtone/utilities/orders/:orderId/charge-quote", requireQtoneAuthOrMonetixUtilityChannel, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!allowed(req, res)) return;
  const amount = Number(req.query.amount);
  const orderId = Array.isArray(req.params.orderId) ? req.params.orderId[0] : req.params.orderId;
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 2_000_000_000 || !/^[a-f0-9-]{36}$/i.test(orderId)) {
    res.status(400).json({ error: "Choose a valid whole-RWF service amount." }); return;
  }
  const order = await receiptOrder(req, orderId);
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

router.post("/qtone/utilities/orders", requireQtoneAuthOrMonetixUtilityChannel, async (req, res): Promise<void> => {
  let debitAttempted = false;
  try {
    if (!allowed(req, res)) return;
    const parsed = StartQtoneUtilityOrderBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Choose a valid utility payment method and permitted amount." });
      return;
    }
    const requestedProvider = parsed.data.paymentProvider ?? "mobile_money";
    const paymentProvider: "playpawa" | "besoft" | "paypal" | "stripe" =
      requestedProvider === "paypal" ? "paypal" :
        requestedProvider === "besoft" ? "besoft" :
          requestedProvider === "stripe" ? "stripe" : "playpawa";
    const market = resolvePlatformMarket(req);
    const mobileMoney = await customerMobileMoneyProviders();
    if (market === "monetix" && parsed.data.detailsConfirmed !== true) {
      res.status(409).json({ error: "Review the supplier customer name and service details, then confirm OK before payment.", paymentStarted: false });
      return;
    }
    const saving = market === "monetix" && parsed.data.rewardDestination === "ejoheza";
    if (saving && !["playpawa", "besoft"].includes(paymentProvider)) {
      res.status(400).json({ error: "The Ejoheza savings choice requires Mobile Money.", paymentStarted: false }); return;
    }
    const savingsOptions = saving ? await ejohezaOptions() : null;
    if (savingsOptions && parsed.data.savingsSettingsVersion !== savingsOptions.version) {
      res.status(409).json({ error: "The savings receiving number changed. Review it and confirm again. No payment was started.", paymentStarted: false }); return;
    }
    const normalizedPhone = parsed.data.payerPhone ? normalizeRwandaPhone(parsed.data.payerPhone) : null;
    if (paymentProvider !== "stripe" && !normalizedPhone) {
      res.status(400).json({ error: "Enter a valid Rwanda MTN Mobile Money number." });
      return;
    }
    const phone = normalizedPhone ?? "";
    if (market === "monetix" && !["playpawa", "besoft", "stripe"].includes(paymentProvider)) {
      res.status(400).json({ error: "Monetix utilities support Mobile Money or bank card checkout.", paymentStarted: false });
      return;
    }
    if (market !== "monetix" && paymentProvider === "stripe") {
      res.status(400).json({ error: "Bank-card utility checkout is available only on Monetix.", paymentStarted: false });
      return;
    }
    if (paymentProvider === "stripe" && !monetixStripeReady()) {
      res.status(503).json({ error: "Bank-card checkout is temporarily unavailable. No payment was started.", paymentStarted: false });
      return;
    }
    let playpawaPayee = "";
    if (paymentProvider === "playpawa") {
      const configuredPayee = (resolvePlatformMarket(req) === "monetix" ? monetixCollectionPayee("RW") : await mainCollectionNumber()).replace(/^\+/, "");
      if (mobileMoney.mopay && playPawaConfigured() && /^2507\d{8}$/.test(configuredPayee)) {
        playpawaPayee = configuredPayee;
      } else {
        res.status(503).json({ error: "Mobile Money is temporarily unavailable. No payment was started.", paymentStarted: false });
        return;
      }
    }
    let row = await receiptOrder(req, parsed.data.quoteId);
    if (!row) {
      res.status(404).json({ error: "This quote is not available in this browser. Validate the service again." });
      return;
    }
    // Guest and USSD/WhatsApp quotes are stored with a null owner; a missing
    // signed-in user is undefined, so normalise both before comparing.
    if ((row.userId ?? null) !== ((await getQtoneUserId(req)) ?? null)) {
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
      if (row.collectionProvider === "stripe" && row.status === "payment_pending") {
        row = await refreshMonetixUtilityCardOrder(row);
      }
      res.status(202).json(await responseWithPayment(row));
      return;
    }
    const isRra = isRraUtilityOrder(row);
    if (row.quoteExpiresAt.getTime() < Date.now() || !utilityAmountAllowed(row, parsed.data.amount)) {
      res.status(409).json({ error: "The quote expired or the amount is not permitted. Validate the service again." });
      return;
    }
    if (isRra && !["playpawa", "besoft"].includes(paymentProvider)) {
      res.status(409).json({
        error: "RRA cashback and revenue shares require Mobile Money transfers. No payment was started.",
        paymentStarted: false,
      });
      return;
    }
    if (paymentProvider === "stripe" && parsed.data.amount < MONETIX_UTILITY_CARD_MIN_RWF) {
      res.status(400).json({
        error: `Bank-card utility payments start at ${MONETIX_UTILITY_CARD_MIN_RWF.toLocaleString()} RWF. Choose Mobile Money for smaller amounts.`,
        paymentStarted: false,
      });
      return;
    }
    let quotedBundle = utilitySelectedBundle(row.amountOptions, parsed.data.bundleId, parsed.data.amount);
    const isStarTimes = isStarTimesService(row.verticalId, row.serviceName);
    if (isStarTimes && !isStarTimesBouquetOption(quotedBundle)) quotedBundle = null;
    if (utilityRequiresBundleSelection(row.verticalId, row.serviceName) && !quotedBundle) {
      res.status(409).json({ error: isStarTimes
        ? "Choose a StarTimes bouquet and validate the decoder again. No payment was started."
        : "Choose an available bundle and validate the number again. No payment was started." });
      return;
    }
    if (paymentProvider === "besoft" &&
        (!mobileMoney.besoft || !await beSoftCollectionAvailable("RW",
          (market === "monetix" ? monetixCollectionPayee("RW") : await mainCollectionNumber()).replace(/^\+/, "")))) {
      res.status(503).json({ error: "Mobile Money is temporarily unavailable. No payment was started.", paymentStarted: false });
      return;
    }
    const serviceAccount = decrypt(row.serviceAccountCipher);
    const savedAirtelRecipient = storedAirtelRecipient(row.recipientNameCipher);
    if (savedAirtelRecipient && (
      savedAirtelRecipient.phoneNumber !== normalizeAirtelRwandaPhone(serviceAccount) ||
      parsed.data.recipientConfirmed !== true
    )) {
      res.status(409).json({ error: "Confirm the Airtel recipient name and number before paying. No payment was started.", paymentStarted: false });
      return;
    }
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
    const supplierValidationStartedAt = Date.now();
    const validation = await validateEfasheVend(row.verticalId, serviceAccount);
    if (market === "monetix") req.log.info({
      stage: "precharge_supplier_validation",
      durationMs: Date.now() - supplierValidationStartedAt,
      provider: paymentProvider,
    }, "Monetix utility checkout stage completed");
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
    } else if (!savedAirtelRecipient && ["airtime", "ers"].includes(row.verticalId) &&
        utilityRecipientNameChanged(row.recipientNameCipher ? decrypt(row.recipientNameCipher) : null, validation.customerAccountName)) {
      res.status(409).json({ error: "The recipient name has changed since your quote. Validate the number again and review the updated details. No payment was started." });
      return;
    }
    const details = quoteDetails(validation);
    const currentBundle = details && utilitySelectedBundle(details.amountOptions, parsed.data.bundleId, parsed.data.amount);
    if (!details || validation.verticalId !== row.verticalId || validation.pdtId !== row.productId ||
      (utilityRequiresBundleSelection(row.verticalId, row.serviceName) &&
        (!currentBundle || (isStarTimes
          ? !isStarTimesBouquetOption(currentBundle)
          : currentBundle.extraInfoKey !== "bundle_id"))) ||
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
      row, parsed.data.amount, paymentProvider === "paypal" ? "paypal" : paymentProvider === "stripe" ? "card" : "mobile_money",
    );
    if (savingsOptions && companyCharge.snapshotCipher) {
      const snapshot = openFinance<Record<string, unknown>>(companyCharge.snapshotCipher);
      if (snapshot.rra && snapshot.market === "monetix") {
        const rraSnapshot = snapshot as unknown as RraOrderSnapshot;
        companyCharge.snapshotCipher = sealFinance({
          ...rraSnapshot,
          rra: { ...rraSnapshot.rra, rewardDestination: "ejoheza",
            rewardReceiver: savingsOptions.receiverPhone, savingsSettingsVersion: savingsOptions.version },
        } satisfies RraOrderSnapshot);
      } else {
        const monetixSnapshot = snapshot as unknown as MonetixUtilitySnapshot;
        companyCharge.snapshotCipher = sealFinance({
          ...monetixSnapshot, rewardDestination: "ejoheza", rewardReceiver: savingsOptions.receiverPhone,
          savingsSettingsVersion: savingsOptions.version,
        });
      }
    }
    const directSplitRequired = !!companyCharge.snapshotCipher &&
      (["electricity", "startimes", "rra"].includes(companyCharge.quote.category));
    if (paymentProvider === "paypal" && directSplitRequired) {
      res.status(409).json({ error: "This payment's cashback and revenue shares require Mobile Money. No payment was started.", paymentStarted: false });
      return;
    }
    const configuredUtilityCredits = utilityPaymentCreditsFromSnapshot(companyCharge.snapshotCipher, parsed.data.amount, phone, row.id);
    if (row.market === "monetix" && !isRra && paymentProvider === "playpawa" && companyCharge.snapshotCipher) {
      const frozen = openFinance<MonetixUtilitySnapshot>(companyCharge.snapshotCipher);
      if ((parsed.data.cashbackPolicyVersion ?? 0) !== (frozen.cashbackPolicyVersion ?? 0)) {
        res.status(409).json({ error: "Cashback percentages changed. Review the current reward and confirm again. No payment was started.", paymentStarted: false });
        return;
      }
    }
    const utilityCredits = paymentProvider === "paypal" || paymentProvider === "stripe" ? null : configuredUtilityCredits;
    if (paymentProvider !== "stripe" && ["airtime", "ers"].includes(row.verticalId) && !utilityCredits) {
      res.status(503).json({ error: "Mobile Money cashback is temporarily unavailable. No payment was taken; please try again later.", paymentStarted: false });
      return;
    }
    if (directSplitRequired && !utilityCredits) {
      res.status(503).json({ error: "Utility cashback and fund credits are temporarily unavailable. No payment was taken; please try again later.", paymentStarted: false });
      return;
    }
    const expectedTransferBeneficiaries = paymentProvider === "playpawa"
      ? utilityCredits?.filter(credit => credit.amount > 0).map(credit => credit.beneficiary) ?? ["main"]
      : [];
    const expectedTransfers: PlayPawaTransferRequest[] = paymentProvider === "playpawa"
      ? (utilityCredits?.filter(credit => credit.amount > 0).map(credit => ({
          phoneNumber: credit.phone, typeId: credit.typeId, amount: credit.amount, message: credit.message,
        })) ?? [{
          phoneNumber: playpawaPayee, typeId: 1, amount: companyCharge.quote.totalAmount,
          message: `QTONE ${row.id}`,
        }])
      : [];
    const cashbackCredit = utilityCredits?.find(credit => credit.beneficiary === "cashback" && credit.amount > 0);
    const nonCashbackAmount = utilityCredits?.filter(credit => credit.beneficiary !== "cashback")
      .reduce((sum, credit) => sum + credit.amount, 0) ?? 0;
    if ((isRra || companyCharge.quote.policyVersion > 0) && parsed.data.policyVersion !== companyCharge.quote.policyVersion) {
      res.status(409).json({ error: "Payment rules changed. Review the updated total before approving. No payment has started.", paymentStarted: false }); return;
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
      ...(cashbackCredit ? { cashbackEvidence: {
        amount: cashbackCredit.amount,
        collectionAmount: nonCashbackAmount,
        state: "pending" as const, reference: null,
        rewardDestination: saving ? "ejoheza" as const : "cashback" as const,
        recordedAt: new Date().toISOString(), confirmedAt: null,
      } } : {}),
      payerPhoneCipher: phone ? encrypt(phone) : null, maskedPaymentPhone: phone ? masked(phone) : "Bank card",
      collectionProvider: paymentProvider,
      collectionProviderStatus: paymentProvider === "stripe" ? "stripe_checkout_preparing" : null,
      paymentStartedAt: new Date(),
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
    if (savingsOptions && (utilityCredits?.find(credit => credit.beneficiary === "cashback")?.amount ?? 0) > 0) {
      // Persist the election before requesting money. This unique order record also
      // freezes the receiving number when administrators change future settings.
      await recordSavingsElection({
        orderId: row.id, payer: phone, customerName: validation.customerAccountName?.trim() || null,
        receiver: savingsOptions.receiverPhone, settingsVersion: savingsOptions.version,
        amount: utilityCredits!.find(credit => credit.beneficiary === "cashback")!.amount,
      });
    }
    debitAttempted = paymentProvider !== "stripe";
    const collectionRequestStartedAt = Date.now();
    try {
      if (paypalQuote) {
        const checkout = await createPaypalUtilityCheckout(paypalQuote);
        row = await updateOrder(row.id, {
          providerPaymentTransactionId: `paypal:${checkout.id}`, collectionProviderStatus: "paypal_approval_pending",
        });
        res.status(202).json({ ...responseFor(row), checkoutUrl: checkout.approvalUrl, paypalPaymentId: checkout.id });
        return;
      } else if (paymentProvider === "stripe") {
        const checkout = await createMonetixUtilityCardCheckout(row);
        res.status(202).json({ ...responseFor(checkout.order), checkoutUrl: checkout.checkoutUrl });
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
          // was started; the member may explicitly retry Mobile Money later.
          row = await updateOrder(row.id, {
            status: "payment_failed", paymentStatus: "failed",
            collectionProviderStatus: "provider_rejected_no_collection",
            playpawaEvidenceCipher: null, cashbackEvidence: null,
          });
          res.status(202).json({
            ...responseFor(row),
            paymentStarted: false,
            error: "Mobile Money declined the request before starting a payment. No payment was taken; please try again later.",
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
      if (market === "monetix" && ["playpawa", "besoft"].includes(paymentProvider)) req.log.info({
        stage: "mobile_money_collection_request",
        durationMs: Date.now() - collectionRequestStartedAt,
        provider: paymentProvider,
      }, "Monetix utility checkout stage completed");
    } catch (error) {
      const statusCode = error && typeof error === "object" && "statusCode" in error &&
        typeof error.statusCode === "number" ? error.statusCode : null;
      const providerError = paymentProvider === "playpawa" && error instanceof PlayPawaRequestError ? error : null;
      const rejectedBeforeCharge = paymentProvider === "besoft" &&
        [400, 401, 403, 404, 422].includes(statusCode ?? -1);
      if (market === "monetix") req.log.warn({
        stage: "mobile_money_collection_request",
        durationMs: Date.now() - collectionRequestStartedAt,
        provider: paymentProvider,
        statusCode,
        outcome: rejectedBeforeCharge ? "rejected_before_charge" : "requires_reconciliation",
      }, "Monetix utility checkout stage did not confirm collection submission");
      if (providerError?.payeeAuthorizationBlocked) {
        req.log.warn({ provider: "playpawa", statusCode, failure: "payee_authorization_blocked" },
          "Mobile Money revenue-share payee requires provider authorization; collection remains under review");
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
            expectedAmount: row.customerChargeAmount ?? row.amount!,
            expectedTransfers: expectedTransfers.map(({ phoneNumber, amount, typeId }, index) => ({
              phone: phoneNumber, amount, typeId, beneficiary: expectedTransferBeneficiaries[index] ?? "main",
            })),
            transfers: bindPlayPawaTransferEvidence(providerError.transfers, expectedTransfers, expectedTransferBeneficiaries),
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
  const userId = await getQtoneUserId(req);
  if (!userId) { res.status(401).json({ error: "QTONE sign-in required." }); return; }
  try {
    const rows = await db.select().from(qtoneUtilityOrdersTable).where(and(
      eq(qtoneUtilityOrdersTable.userId, userId),
      eq(qtoneUtilityOrdersTable.market, resolvePlatformMarket(req)),
      inArray(qtoneUtilityOrdersTable.status, ["payment_pending", "payment_failed"]),
      inArray(qtoneUtilityOrdersTable.paymentStatus, ["pending", "failed", "review"]),
      eq(qtoneUtilityOrdersTable.collectionConfirmed, false),
    )).orderBy(desc(qtoneUtilityOrdersTable.updatedAt)).limit(20);
    res.json(GetQtoneUtilityPaymentChecksResponse.parse(rows.map(responseFor)));
  } catch {
    res.status(503).json({ error: "Saved payment checks are temporarily unavailable." });
  }
});

router.get("/qtone/utilities/orders/:orderId", (req, res, next) => {
  const channel = verifyMonetixUtilityChannelRequest(req);
  if (channel) res.locals.monetixUtilityChannel = channel;
  next();
}, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = GetQtoneUtilityOrderParams.safeParse(req.params);
  if (!parsed.success) { res.status(404).json({ error: "Purchase not found." }); return; }
  try {
    let row = await receiptOrder(req, parsed.data.orderId);
    if (!row || row.status === "quoted") { res.status(404).json({ error: "Purchase not found for this browser receipt." }); return; }
    const channel = verifyMonetixUtilityChannelRequest(req);
    if (!row.lastProviderCheckAt || row.lastProviderCheckAt.getTime() < Date.now() - 10_000) {
      await updateOrder(row.id, { lastProviderCheckAt: new Date() });
      row = await reconcileOrder(row, { sendMonetixWhatsAppReceipt: false });
    }
    if (row.status === "delivered" && row.accessExpiresAt && row.accessExpiresAt.getTime() > Date.now()) {
      setQtonePaidAccessCookie(req, res, row.id, row.accessExpiresAt);
    }
    if (channel !== "whatsapp") {
      await startMonetixWhatsAppReceipt(row).catch(() => {});
    }
    res.json(await responseWithPayment(row));
  } catch {
    res.status(503).json({ error: "Order status is temporarily unavailable. You may choose another payment option; the first request may still complete. Keep this order reference if you were charged." });
  }
});

router.post(
  "/qtone/utilities/orders/:orderId/receipt-link",
  requireQtoneAuthOrMonetixUtilityChannel,
  async (req, res): Promise<void> => {
    const channel = verifyMonetixUtilityChannelRequest(req);
    if (!channel) { res.status(403).json({ error: "This receipt link is available only through a verified Monetix sales channel." }); return; }
    if (!allowed(req, res)) return;
    const params = GetQtoneUtilityOrderParams.safeParse(req.params);
    const body = CreateMonetixUtilityReceiptLinkBody.safeParse(req.body);
    if (!body.success) { res.status(400).json({ error: "A valid secure receipt token is required." }); return; }
    let order = params.success ? await receiptOrder(req, params.data.orderId) : null;
    const token = body.data.receiptToken;
    if (!order || order.market !== "monetix" || !tokenMatchesReceipt(order, token)) {
      res.status(404).json({ error: "Receipt not found." }); return;
    }
    if (!utilityReceiptAvailable(order) || !order.amount || !order.deliveryReceiptCipher) {
      res.status(409).json({ error: "The PDF receipt is available after payment and service delivery are confirmed." }); return;
    }
    const proof = await refreshUtilityReceiptCreditProof(order);
    order = proof.order;
    if (!proof.confirmed) {
      res.status(409).json({ error: "The receipt will be available after every customer and business credit is confirmed." });
      return;
    }
    if (body.data.receiptStatus) {
      if (channel !== "whatsapp") { res.status(403).json({ error: "Only the verified WhatsApp flow can record receipt delivery." }); return; }
      await finishMonetixWhatsAppReceipt(order, body.data.receiptStatus);
      res.json(CreateMonetixUtilityReceiptLinkResponse.parse({ receiptUrl: null }));
      return;
    }
    const claimed = await claimMonetixWhatsAppReceipt(order, proof.confirmed);
    if (!claimed) {
      res.json(CreateMonetixUtilityReceiptLinkResponse.parse({ receiptUrl: null }));
      return;
    }
    const origin = monetixReceiptOrigin(req);
    if (!origin) {
      await finishMonetixWhatsAppReceipt(claimed, "failed_pdf");
      res.status(503).json({ error: "A secure Monetix receipt reference is not available in this environment." }); return;
    }
    try {
      const link = buildCompactQtoneReceiptLink({
        origin, appPath: "/qtone/utilities", orderId: claimed.id, token,
      });
      if (!link) {
        await finishMonetixWhatsAppReceipt(claimed, "failed_pdf");
        res.status(503).json({ error: "A secure Monetix receipt reference could not be created." }); return;
      }
      res.json(CreateMonetixUtilityReceiptLinkResponse.parse({ receiptUrl: link }));
    } catch {
      await finishMonetixWhatsAppReceipt(claimed, "failed_pdf").catch(() => {});
      res.status(503).json({ error: "The secure receipt could not be prepared. Your delivered service is unchanged." });
    }
  },
);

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
               cashbackEvidence: null,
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
    let [row] = await db.select().from(qtoneUtilityOrdersTable)
      .where(eq(qtoneUtilityOrdersTable.id, parsed.data.orderId)).limit(1);
    if (!row) { res.status(404).json({ error: "Receipt not found or access could not be verified." }); return; }
    const owner = row.userId && await getQtoneUserId(req) === row.userId;
    const authorized = !!owner || !!receiptCookieToken(req, row) || tokenMatchesReceipt(row, body.data.receiptToken);
    if (!authorized) { res.status(404).json({ error: "Receipt not found or access could not be verified." }); return; }
    const proof = await refreshUtilityReceiptCreditProof(row);
    row = proof.order;
    const prepared = await buildUtilityReceiptPdf(row, proof.confirmed);
    if (!prepared) {
      res.status(409).json({ error: "The receipt is available after service delivery and a separate provider check confirms every expected transfer." });
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (prepared.receiptNumber) res.setHeader("X-Business-Receipt-Number", prepared.receiptNumber);
    res.setHeader("Content-Disposition", `attachment; filename="${prepared.filename}"`);
    res.status(200).type("application/pdf").send(prepared.pdf);
  } catch {
    res.status(503).json({ error: "The receipt could not be generated. Please try again." });
  }
});

router.get("/qtone/utilities/purchases", requireQtoneAuth, async (req, res) => {
  const userId = (await getQtoneUserId(req))!;
  const rows = await db.select().from(qtoneUtilityOrdersTable).where(and(
    eq(qtoneUtilityOrdersTable.userId, userId), eq(qtoneUtilityOrdersTable.market, resolvePlatformMarket(req)), ne(qtoneUtilityOrdersTable.status, "quoted"),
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
      if (verifyMonetixUtilityChannelRequest(req) !== "whatsapp") {
        await startMonetixWhatsAppReceipt(row).catch(() => {});
      }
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
    if (claimed) row = await reconcileOrder(claimed, { sendMonetixWhatsAppReceipt: false });
    else row = await receiptOrder(req, row.id) ?? row;
    if (row.status === "delivered" && row.accessExpiresAt && row.accessExpiresAt.getTime() > Date.now()) {
      setQtonePaidAccessCookie(req, res, row.id, row.accessExpiresAt);
    }
    if (verifyMonetixUtilityChannelRequest(req) !== "whatsapp") {
      await startMonetixWhatsAppReceipt(row).catch(() => {});
    }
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
    let row = await receiptOrder(req, parsed.data.orderId);
    if (!row) { res.status(404).json({ error: "Receipt not found for this customer." }); return; }
    if (!utilityReceiptAvailable(row) || !row.amount || !row.deliveryReceiptCipher) {
      res.status(409).json({ error: "A receipt is available only after the service is confirmed delivered." }); return;
    }
    const proof = await refreshUtilityReceiptCreditProof(row);
    row = proof.order;
    if (!proof.confirmed) {
      res.status(409).json({ error: "The receipt is available after every customer and business credit is confirmed." });
      return;
    }
    if (!row.amount || !row.deliveryReceiptCipher) {
      res.status(409).json({ error: "A receipt is available only after the service is confirmed delivered." });
      return;
    }
    const receipt = JSON.parse(decrypt(row.deliveryReceiptCipher)) as QtoneUtilityReceipt;
    const text = utilityReceiptMessage({
      brand: row.market === "monetix" ? "MONETIX" : "QTONE",
      orderId: row.id, verticalId: row.verticalId, serviceName: row.productName || row.serviceName,
      amount: row.amount, totalAmount: row.customerChargeAmount ?? row.amount, createdAt: row.createdAt, receipt,
    });
    if (row.market === "monetix") await startMonetixWhatsAppReceipt(row).catch(() => {});
    res.json(GetQtoneUtilityReceiptMessageResponse.parse({ fullMessage: text.fullMessage }));
  } catch {
    res.status(503).json({ error: "The receipt could not be loaded. Please try again." });
  }
});

router.post("/qtone/utilities/orders/:orderId/receipt-sms", async (req, res): Promise<void> => {
  if (!allowed(req, res)) return;
  res.status(410).json({ error: "Utility receipt SMS is disabled. Customer receipts use PDF on WhatsApp; SMS is reserved for OTP codes." });
});

function monetixFinancialEntries(row: Order) {
  if (row.market !== "monetix") return [];
  const entries: Array<{
    direction: "debit" | "credit"; amount: number; currencyCode: "RWF";
    beneficiary: string; status: string; reference: string | null;
    providerReference: string | null; transferId: string | null; occurredAt: string | null;
  }> = [];
  const paid = row.collectionConfirmed && ["succeeded", "review"].includes(row.paymentStatus);
  const collected = Math.max(0, row.collectedAmount ?? row.customerChargeAmount ?? row.amount ?? 0);
  const when = row.paymentConfirmedAt?.toISOString() ?? null;
  let collectionReference: string | null = null;
  if (row.playpawaEvidenceCipher) {
    try {
      collectionReference = (JSON.parse(decrypt(row.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence)
        .collectionReference ?? null;
    } catch { collectionReference = null; }
  }
  if (row.paymentStartedAt) entries.push({
    direction: "debit", amount: collected, currencyCode: "RWF", beneficiary: "Customer payment",
    status: paid ? row.paymentStatus : row.paymentStatus === "failed" ? "failed" : "pending",
    reference: row.providerPaymentTransactionId, providerReference: collectionReference,
    transferId: null, occurredAt: when,
  });
  if (row.collectionProvider === "stripe") {
    if (paid) entries.push({
      direction: "credit", amount: Math.max(0, row.providerNetAmount ?? collected),
      currencyCode: "RWF", beneficiary: row.providerNetAmount === null ? "Monetix card collection before fees" : "Monetix card collection after fees",
      status: row.providerNetAmount === null ? "confirmed_fee_pending" : "succeeded",
      reference: row.providerPaymentTransactionId, providerReference: null, transferId: null, occurredAt: when,
    });
    if ((row.providerFeeAmount ?? 0) > 0) entries.push({
      direction: "debit", amount: row.providerFeeAmount!, currencyCode: "RWF",
      beneficiary: "Stripe processing fee", status: paid ? "succeeded" : "pending",
      reference: row.providerPaymentTransactionId, providerReference: null, transferId: null, occurredAt: when,
    });
    return entries;
  }
  if (row.collectionProvider === "playpawa") {
    for (const transfer of playPawaAirtimeProof(row)) {
      const cashback = transfer.beneficiary === "cashback";
      const cashbackProven = cashback && transfer.state === "succeeded" &&
        !!transfer.networkReference && transfer.recipientConfirmed === true;
      entries.push({
        direction: "credit", amount: transfer.amount ?? 0, currencyCode: "RWF",
        beneficiary: cashback ? "Customer Mobile Money cashback"
          : transfer.beneficiary === "ejoheza" ? "Ejoheza savings" : transfer.beneficiary,
        status: cashback && transfer.state === "succeeded" && !cashbackProven
          ? "review" : transfer.state,
        reference: transfer.state === "succeeded" && (!cashback || cashbackProven)
          ? transfer.networkReference : null,
        providerReference: transfer.providerReference ?? (cashback ? transfer.networkReference : null),
        transferId: transfer.id,
        occurredAt: transfer.state === "succeeded" && (cashbackProven || !cashback)
          ? transfer.confirmedAt ?? transfer.recordedAt : null,
      });
    }
    return entries;
  }
  if (paid && collected > 0) entries.push({
    direction: "credit", amount: collected, currencyCode: "RWF",
    beneficiary: "Monetix collection account", status: "succeeded",
    reference: row.providerPaymentTransactionId, providerReference: null, transferId: null, occurredAt: when,
  });
  return entries;
}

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
    const market = resolvePlatformMarket(req);
    const baseFilters = [ne(qtoneUtilityOrdersTable.status, "quoted"), eq(qtoneUtilityOrdersTable.market, market)];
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
    const [totals, paid, delivered, failed, pending, review, confirmedCollected, financialTotals, rowCount] = await Promise.all([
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
      market === "monetix" ? db.select({
        credit: sql<number>`coalesce(sum(case
          when ${qtoneUtilityOrdersTable.collectionProvider} = 'stripe'
            then coalesce(${qtoneUtilityOrdersTable.providerNetAmount}, ${qtoneUtilityOrdersTable.collectedAmount}, ${qtoneUtilityOrdersTable.amount})
          when ${qtoneUtilityOrdersTable.collectionProvider} = 'playpawa'
            then coalesce((${qtoneUtilityOrdersTable.cashbackEvidence}->>'collectionAmount')::int, ${qtoneUtilityOrdersTable.collectedAmount}, ${qtoneUtilityOrdersTable.amount})
          else coalesce(${qtoneUtilityOrdersTable.collectedAmount}, ${qtoneUtilityOrdersTable.amount})
        end), 0)::int`,
        debit: sql<number>`coalesce(sum(case
          when ${qtoneUtilityOrdersTable.collectionProvider} = 'stripe'
            then coalesce(${qtoneUtilityOrdersTable.providerFeeAmount}, 0)
          when ${qtoneUtilityOrdersTable.collectionProvider} = 'playpawa'
            and ${qtoneUtilityOrdersTable.cashbackEvidence}->>'state' = 'paid'
            and ${qtoneUtilityOrdersTable.cashbackEvidence}->>'recipientWalletConfirmed' = 'true'
            and nullif(${qtoneUtilityOrdersTable.cashbackEvidence}->>'mobileMoneyTransactionId', '') is not null
            then coalesce((${qtoneUtilityOrdersTable.cashbackEvidence}->>'amount')::int, 0)
          else 0
        end), 0)::int`,
      }).from(qtoneUtilityOrdersTable).where(and(
        ...baseFilters,
        eq(qtoneUtilityOrdersTable.collectionConfirmed, true),
        inArray(qtoneUtilityOrdersTable.paymentStatus, ["succeeded", "review"]),
      )) : Promise.resolve([{ credit: 0, debit: 0 }]),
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
      debitTotalRwf: market === "monetix" ? Number(financialTotals[0]?.debit ?? 0) : 0,
      creditTotalRwf: market === "monetix" ? Number(financialTotals[0]?.credit ?? 0) : 0,
      page: currentPage, pageSize, totalRows, totalPages,
      orders: orders.map(row => ({
        collectionTransactionReference: row.playpawaEvidenceCipher
          ? (JSON.parse(decrypt(row.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence).collectionReference ?? null
          : null,
          transfers: row.playpawaEvidenceCipher
          ? (JSON.parse(decrypt(row.playpawaEvidenceCipher)) as PlayPawaCombinedEvidence).transfers.map(transfer => {
            const isCashback = transfer.expectedBeneficiary === "cashback";
            const mobileMoneyTransactionId = row.cashbackEvidence?.mobileMoneyTransactionId ?? null;
            return {
              id: transfer.id,
              // A Mobile Money ID is shown only once the provider reports the credit succeeded.
              transactionId: transfer.state === "succeeded" ? transfer.mobileMoneyTransactionId ?? null : null,
              providerReference: transfer.transactionId ?? null,
              state: isCashback && !mobileMoneyTransactionId ? "review" as const : transfer.state,
              amount: transfer.expectedAmount ?? null,
              beneficiary: transfer.expectedBeneficiary ?? null,
              recordedAt: transfer.recordedAt ?? row.paymentStartedAt?.toISOString() ?? null,
              confirmedAt: isCashback && !mobileMoneyTransactionId ? null : transfer.confirmedAt ?? null,
            };
          })
          : [],
        financialEntries: monetixFinancialEntries(row),
        debitAmount: row.market === "monetix"
          ? monetixFinancialEntries(row).filter(entry => entry.direction === "debit" && entry.status === "succeeded").reduce((sum, entry) => sum + entry.amount, 0)
          : null,
        creditAmount: row.market === "monetix"
          ? monetixFinancialEntries(row).filter(entry => entry.direction === "credit" && entry.status === "succeeded").reduce((sum, entry) => sum + entry.amount, 0)
          : null,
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
        paymentStartedAt: row.paymentStartedAt?.toISOString() ?? null,
        paymentConfirmedAt: row.paymentConfirmedAt?.toISOString() ?? null,
        deliveryCompletedAt: row.deliveryCompletedAt?.toISOString() ?? null,
        durationSeconds: row.paymentStartedAt && row.deliveryCompletedAt
          ? Math.max(0, Math.floor((row.deliveryCompletedAt.getTime() - row.paymentStartedAt.getTime()) / 1000)) : null,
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
    eq(qtoneUtilityOrdersTable.market, "qtone"),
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
        eq(qtoneUtilityOrdersTable.market, "qtone"),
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
// New payment/delivery checks are fast, then back off. A database compare-and-set
// prevents duplicate polling across autoscale instances; the vend itself is also
// protected by its once-only claim above.
let reconciliationRunning = false;
const recentUtilityReconciliationDue = or(
  isNull(qtoneUtilityOrdersTable.lastProviderCheckAt),
  lt(qtoneUtilityOrdersTable.lastProviderCheckAt, sql`now() - interval '30 seconds'`),
  and(
    eq(qtoneUtilityOrdersTable.market, "monetix"),
    or(
      sql`${qtoneUtilityOrdersTable.paymentStartedAt} > now() - interval '2 minutes'`,
      sql`${qtoneUtilityOrdersTable.paymentConfirmedAt} > now() - interval '2 minutes'`,
    ),
    lt(qtoneUtilityOrdersTable.lastProviderCheckAt, sql`now() - interval '10 seconds'`),
  ),
);
let lastReconciliationBatchErrorAt = 0;
const reconciliationTimer = setInterval(() => {
  if (reconciliationRunning) return;
  reconciliationRunning = true;
  void (async () => {
    const rows = await db.select().from(qtoneUtilityOrdersTable).where(or(
      and(eq(qtoneUtilityOrdersTable.status, "payment_pending"),
        isNotNull(qtoneUtilityOrdersTable.providerPaymentTransactionId), recentUtilityReconciliationDue),
      and(eq(qtoneUtilityOrdersTable.status, "fulfilling"), recentUtilityReconciliationDue),
      and(inArray(qtoneUtilityOrdersTable.verticalId, ["rra", "tax", "taxes"]),
        inArray(qtoneUtilityOrdersTable.status, ["delivered", "delivery_failed"]),
        inArray(qtoneUtilityOrdersTable.collectionProviderStatus, [
          "transfer_pending", "transfer_review", "credit_pending", "credit_failed_review",
        ]),
        or(isNull(qtoneUtilityOrdersTable.lastProviderCheckAt),
          sql`${qtoneUtilityOrdersTable.lastProviderCheckAt} < now() - interval '60 seconds'`)),
      and(eq(qtoneUtilityOrdersTable.market, "monetix"),
        eq(qtoneUtilityOrdersTable.status, "delivered"),
        inArray(qtoneUtilityOrdersTable.collectionProviderStatus, ["transfer_pending", "transfer_review"])),
       and(eq(qtoneUtilityOrdersTable.market, "monetix"),
         eq(qtoneUtilityOrdersTable.status, "delivered"),
         eq(qtoneUtilityOrdersTable.collectionProvider, "besoft"),
         or(inArray(qtoneUtilityOrdersTable.collectionProviderStatus, ["credit_pending", "credit_failed_review"]),
           sql`${qtoneUtilityOrdersTable.deliveryCompletedAt} > now() - interval '10 minutes'`),
         or(isNull(qtoneUtilityOrdersTable.lastProviderCheckAt),
           sql`${qtoneUtilityOrdersTable.lastProviderCheckAt} < now() - interval '60 seconds'`)),
      // Delivered Mobile Money orders whose cashback still lacks the financial reference.
      and(eq(qtoneUtilityOrdersTable.market, "monetix"),
        eq(qtoneUtilityOrdersTable.status, "delivered"),
        eq(qtoneUtilityOrdersTable.collectionProvider, "playpawa"),
        or(
          and(isNotNull(qtoneUtilityOrdersTable.cashbackEvidence),
            sql`nullif(${qtoneUtilityOrdersTable.cashbackEvidence}->>'mobileMoneyTransactionId', '') is null`,
            sql`${qtoneUtilityOrdersTable.createdAt} > now() - interval '14 days'`),
          // Recently delivered: make sure the WhatsApp PDF goes out once cashback proof is in.
          sql`${qtoneUtilityOrdersTable.deliveryCompletedAt} > now() - interval '10 minutes'`,
          sql`exists (select 1 from monetix_ejoheza_ledger savings
            where savings.order_id = ${qtoneUtilityOrdersTable.id}
              and savings.mobile_money_reference is null
              and nullif(${qtoneUtilityOrdersTable.cashbackEvidence}->>'mobileMoneyTransactionId', '') is not null)`,
        ),
        or(isNull(qtoneUtilityOrdersTable.lastProviderCheckAt),
          sql`${qtoneUtilityOrdersTable.lastProviderCheckAt} < now() - interval '60 seconds'`)),
    )).orderBy(qtoneUtilityOrdersTable.updatedAt).limit(20);
    const pending = [...rows];
    const workerCount = Math.min(4, pending.length);
    await Promise.all(Array.from({ length: workerCount }, async () => {
      while (pending.length) {
        const row = pending.shift();
        if (!row) return;
        const previousCheck = row.lastProviderCheckAt
          ? eq(qtoneUtilityOrdersTable.lastProviderCheckAt, row.lastProviderCheckAt)
          : isNull(qtoneUtilityOrdersTable.lastProviderCheckAt);
        const [claimed] = await db.update(qtoneUtilityOrdersTable).set({
          lastProviderCheckAt: new Date(),
        }).where(and(
          eq(qtoneUtilityOrdersTable.id, row.id),
          eq(qtoneUtilityOrdersTable.status, row.status),
          previousCheck,
        )).returning();
        if (!claimed) continue;
        const startedAt = Date.now();
        try {
          const updated = await reconcileOrder(claimed);
          logger.info({
            orderRef: row.id.slice(0, 8),
            provider: row.collectionProvider,
            fromStatus: row.status,
            toStatus: updated.status,
            paymentStatus: updated.paymentStatus,
            durationMs: Date.now() - startedAt,
          }, "Utility order reconciliation completed");
        } catch (error) {
          logger.warn({
            orderRef: row.id.slice(0, 8),
            provider: row.collectionProvider,
            fromStatus: row.status,
            durationMs: Date.now() - startedAt,
            errorName: error instanceof Error ? error.name : "unknown",
          }, "Utility order reconciliation failed");
        }
      }
    }));
  })().catch(error => {
    if (Date.now() - lastReconciliationBatchErrorAt >= 60_000) {
      lastReconciliationBatchErrorAt = Date.now();
      logger.error({
        errorName: error instanceof Error ? error.name : "unknown",
      }, "Utility reconciliation batch could not load work");
    }
  })
    .finally(() => { reconciliationRunning = false; });
}, 5_000);
reconciliationTimer.unref();

// Cashback recovery is independent of supplier delivery and has no historical age cutoff.
// Polling stops after a separate GET confirms the transfer; only GETs are made.
let cashbackRecoveryRunning = false;
const cashbackRecoveryTimer = setInterval(() => {
  if (cashbackRecoveryRunning) return;
  cashbackRecoveryRunning = true;
  void (async () => {
    const rows = await db.select({ id: qtoneUtilityOrdersTable.id }).from(qtoneUtilityOrdersTable).where(and(
      eq(qtoneUtilityOrdersTable.market, "monetix"),
      eq(qtoneUtilityOrdersTable.collectionProvider, "playpawa"),
      isNotNull(qtoneUtilityOrdersTable.paymentStartedAt),
      or(
        and(eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
          sql`coalesce((${qtoneUtilityOrdersTable.cashbackEvidence}->>'amount')::integer, 0) > 0`,
          or(and(sql`nullif(${qtoneUtilityOrdersTable.cashbackEvidence}->>'mobileMoneyTransactionId','') is null`,
            sql`not (${qtoneUtilityOrdersTable.cashbackEvidence}->>'providerDisbursementConfirmed'='true'
              and nullif(${qtoneUtilityOrdersTable.cashbackEvidence}->>'providerTransferReference','') is not null)`),
            and(sql`${qtoneUtilityOrdersTable.cashbackEvidence}->>'recipientWalletConfirmed'='true'`,
              sql`not exists (select 1 from monetix_cashback_credits reward where reward.order_id=${qtoneUtilityOrdersTable.id})`))),
        and(eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
          isNull(qtoneUtilityOrdersTable.cashbackEvidence),
          isNotNull(qtoneUtilityOrdersTable.companyPolicyCipher)),
        and(eq(qtoneUtilityOrdersTable.paymentStatus, "succeeded"),
          inArray(qtoneUtilityOrdersTable.collectionProviderStatus, ["transfer_pending", "transfer_review"])),
        and(inArray(qtoneUtilityOrdersTable.paymentStatus, ["pending", "review"]),
          isNotNull(qtoneUtilityOrdersTable.providerPaymentTransactionId)),
      ),
      or(isNull(qtoneUtilityOrdersTable.cashbackNextCheckAt), lt(qtoneUtilityOrdersTable.cashbackNextCheckAt, new Date())),
    )).orderBy(qtoneUtilityOrdersTable.cashbackNextCheckAt, qtoneUtilityOrdersTable.createdAt).limit(10);
    for (const row of rows) {
      try { await reconcileMonetixCashbackOnly(row.id); }
      catch { /* Error and next check are persisted per order, so one failure cannot block the rest. */ }
    }
  })().catch(() => { /* A later tick retries database unavailability without submitting money. */ })
    .finally(() => { cashbackRecoveryRunning = false; });
}, 30_000);
cashbackRecoveryTimer.unref();

export default router;
