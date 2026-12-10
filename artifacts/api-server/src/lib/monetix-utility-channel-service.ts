import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, lt, or, sql } from "drizzle-orm";
import {
  db,
  monetixUtilityChannelLocksTable,
  monetixUtilityChannelMessagesTable,
  monetixUtilityChannelSessionsTable,
  monetixUtilityChannelSupportTable,
  type MonetixUtilityInteraction,
} from "@workspace/db";
import { makeMonetixUtilityChannelHeaders } from "./monetix-utility-channel-security";
import { notifyMonetixAdmin } from "./email-notifications";
import { monetixWhatsAppAssets, sendMonetixWhatsAppPdf, sendMonetixWhatsAppText } from "./monetix-whatsapp-cloud";
import { canonicalWhatsAppPhone } from "./whatsapp-provider-state";
import { logger } from "./logger";
import { ejohezaOptions, ejohezaReport, savingsHash } from "./monetix-ejoheza";
import { cashbackRate } from "./monetix-cashback-settings";
import { refreshMonetixUtilityChatCopy } from "./monetix-utility-chat-copy";
import {
  NO_WORDS, SUPPORT_WORDS, YES_WORDS, defaultChannelLocale, isLanguageMenuCommand, isTerminalChannelMessage,
  languageCommand, tr, type ChannelLocale,
  type MessageKey,
} from "./monetix-utility-channel-i18n";
import {
  MONETIX_WHATSAPP_MAX_ATTEMPTS,
  MONETIX_WHATSAPP_PROCESSING_LEASE_MS,
  MONETIX_WHATSAPP_QUEUE_CONCURRENCY,
  MONETIX_WHATSAPP_QUEUE_RETRY_MS,
} from "./monetix-whatsapp-queue-policy";

type Channel = "ussd" | "whatsapp";
type Service = { verticalId: string; name: string };
type AmountOption = { amount: number; label?: string; bundleId?: string };
type Quote = {
  quoteId: string;
  receiptToken?: string;
  serviceName: string;
  productName: string;
  pricingType: "fixed" | "flexible";
  minAmount: number;
  maxAmount: number;
  amountOptions: AmountOption[];
  mtnRecipientVerified?: boolean;
  airtelRecipientVerified?: boolean;
  recipientName?: string | null;
  maskedServiceAccount?: string;
  providerName?: string;
};
export type MonetixUtilityConversationState = {
  step: "menu" | "account" | "details" | "reward" | "amount" | "payment_method" | "payer_phone" | "confirm" | "pending" | "support";
  services?: Service[];
  servicePage?: number;
  selectedService?: Service;
  quote?: Quote;
  serviceAccountNumber?: string;
  amount?: number;
  bundleId?: string;
  payerPhone?: string;
  payerName?: string | null;
  payerNameVerified?: boolean;
  payerNameReason?: string | null;
  paymentProvider?: "mobile_money" | "playpawa" | "besoft" | "stripe";
  paymentOptions?: { playpawa: boolean; besoft: boolean; stripeCard: boolean };
  orderId?: string;
  receiptToken?: string;
  policyVersion?: number;
  totalAmount?: number;
  recipientConfirmed?: boolean;
  locale?: ChannelLocale;
  detailsConfirmed?: boolean;
  rewardDestination?: "cashback" | "ejoheza";
  rewardChoiceAuthorizesPayment?: boolean;
  savingsSettingsVersion?: number;
  cashbackPolicyVersion?: number;
  cashbackBps?: number;
  rraDistribution?: { sharedAmount: number; customerCashback: number; besoftShare: number; adminShare: number; collectionRemainder: number };
  serviceCharge?: number;
};
type FlowState = MonetixUtilityConversationState;
type UtilityResponse = {
  error?: string;
  quoteId?: string;
  quote?: Quote;
  services?: Service[];
  status?: string;
  paymentStatus?: string;
  deliveryStatus?: string;
  amount?: number;
  totalAmount?: number;
  orderId?: string;
  id?: string;
  policyVersion?: number;
  serviceCharge?: number;
  rraDistribution?: FlowState["rraDistribution"];
  paymentStarted?: boolean;
  network?: "MTN";
  verified?: boolean;
  registeredName?: string | null;
  reason?: string | null;
  cashback?: {
    amount: number;
    state: "pending" | "paid" | "review";
    reference?: string | null;
    providerReference?: string | null;
    providerDisbursementConfirmed?: boolean;
    recipientWalletConfirmed?: boolean;
    rewardDestination?: "cashback" | "ejoheza";
  } | null;
  checkoutUrl?: string | null;
  collectionProvider?: string;
  stripeCardAvailable?: boolean;
  playpawaAvailable?: boolean;
  besoftAvailable?: boolean;
  receiptUrl?: string;
  receipt?: { voucher?: string | null; units?: string | null } | null;
};

const SESSION_TIMEOUT_MS = 5 * 60_000;

async function acquireConversationLock(lockKey: string): Promise<boolean> {
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + 120_000);
  const [lock] = await db.insert(monetixUtilityChannelLocksTable)
    .values({ lockKey, leaseExpiresAt })
    .onConflictDoUpdate({
      target: monetixUtilityChannelLocksTable.lockKey,
      set: { leaseExpiresAt },
      setWhere: lt(monetixUtilityChannelLocksTable.leaseExpiresAt, now),
    })
    .returning({ lockKey: monetixUtilityChannelLocksTable.lockKey });
  return Boolean(lock);
}

async function withConversationLock<T>(lockKey: string, operation: () => Promise<T>): Promise<T | null> {
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (await acquireConversationLock(lockKey)) {
      try {
        return await operation();
      } finally {
        await db.delete(monetixUtilityChannelLocksTable)
          .where(eq(monetixUtilityChannelLocksTable.lockKey, lockKey));
      }
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  return null;
}

export function monetixUtilitySessionBilling(channel: Channel, status: string, now = new Date()) {
  return channel === "ussd" && status === "completed"
    ? { billingStatus: "billable" as const, billingAmount: 10, billedAt: now }
    : { billingStatus: "non_billable" as const, billingAmount: 0, billedAt: null };
}

export function monetixUtilityChannelReadiness(env: Record<string, string | undefined> = process.env) {
  const assets = monetixWhatsAppAssets(env);
  return {
    motariAuthConfigured: Boolean(env.MOTARI_USSD_SHARED_SECRET && env.MOTARI_USSD_SHARED_SECRET.trim().length >= 32),
    motariEndActionConfigured: Boolean(env.MOTARI_USSD_END_ACTION && /^[A-Z_]{2,12}$/.test(env.MOTARI_USSD_END_ACTION.trim())),
    whatsappWebhookConfigured: Boolean(
      env.MONETIX_WHATSAPP_APP_SECRET?.trim().length &&
      (env.MONETIX_WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim().length || env.MONETIX_WHATSAPP_APP_SECRET.trim().length) &&
      /^\d{5,40}$/.test(assets.wabaId) &&
      /^\d{5,40}$/.test(assets.senderId),
    ),
    whatsappSenderConfigured: Boolean(
      env.MONETIX_WHATSAPP_ACCESS_TOKEN?.trim().length &&
      /^\d{5,40}$/.test(assets.wabaId) &&
      /^\d{5,40}$/.test(assets.senderId),
    ),
    assistantMode: "scripted" as const,
  };
}

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("Utility channel storage is unavailable.");
  return value;
}

function key(purpose: string): Buffer {
  return createHash("sha256").update(`monetix-utility-channel:${purpose}:${secret()}`).digest();
}

function encrypt(value: string, purpose: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(purpose), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(part => part.toString("base64url")).join(".");
}

function decrypt(value: string, purpose: string): string {
  const [iv, tag, data] = value.split(".");
  if (!iv || !tag || !data) throw new Error("Protected channel data is unavailable.");
  const decipher = createDecipheriv("aes-256-gcm", key(purpose), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function normalizeMonetixChannelPhone(input: string): string | null {
  if (!/^[+()\d\s.-]{9,24}$/.test(input)) return null;
  let digits = input.replace(/\D/g, "");
  if (/^07[89]\d{7}$/.test(digits)) digits = `250${digits.slice(1)}`;
  if (/^7[89]\d{7}$/.test(digits)) digits = `250${digits}`;
  return /^2507[89]\d{7}$/.test(digits) ? digits : null;
}

export function monetixWhatsAppReceiptRecipient(
  whatsappPhone: string | null | undefined,
  payerPhone: string | null | undefined,
): string | null {
  return canonicalWhatsAppPhone(whatsappPhone ?? "") ?? canonicalWhatsAppPhone(payerPhone ?? "") ?? null;
}

export async function findMonetixWhatsAppLocaleForOrder(orderId: string, fallbackPhone: string | null): Promise<ChannelLocale> {
  const [session] = await db.select({
    stateCipher: monetixUtilityChannelSessionsTable.stateCipher,
    phoneCipher: monetixUtilityChannelSessionsTable.phoneCipher,
  }).from(monetixUtilityChannelSessionsTable).where(and(
    eq(monetixUtilityChannelSessionsTable.channel, "whatsapp"),
    eq(monetixUtilityChannelSessionsTable.utilityOrderId, orderId),
  )).orderBy(desc(monetixUtilityChannelSessionsTable.lastInteractionAt)).limit(1);
  if (session) {
    const locale = stateFor(session as typeof monetixUtilityChannelSessionsTable.$inferSelect).locale;
    if (locale) return locale;
  }
  return defaultChannelLocale(fallbackPhone);
}

// WhatsApp caption sent together with the PDF receipt. Electricity tokens are repeated in
// the message so the customer can load the meter without opening the PDF.
export function monetixWhatsAppReceiptCaption(input: {
  locale: ChannelLocale;
  reference?: string | null;
  voucher?: string | null;
  units?: string | null;
  cashback?: UtilityResponse["cashback"];
  receiptNumber?: string | null;
}): string {
  const lines = [tr(input.locale, "receiptCaption")];
  if (input.voucher?.trim()) lines.push(tr(input.locale, "electricityToken", { token: input.voucher.trim() }));
  if (input.voucher?.trim() && input.units?.trim()) lines.push(tr(input.locale, "units", { units: input.units.trim() }));
  if (input.reference) lines.push(tr(input.locale, "delivered", { reference: input.reference }) + cashbackCustomerLine(input.cashback, input.locale));
  if (input.receiptNumber) lines.push(tr(input.locale, "receiptNumber", { number: input.receiptNumber }));
  return lines.join("\n").slice(0, 1000);
}

export async function findMonetixWhatsAppPhoneForOrder(orderId: string): Promise<string | null> {
  const [session] = await db.select({
    phoneCipher: monetixUtilityChannelSessionsTable.phoneCipher,
  }).from(monetixUtilityChannelSessionsTable).where(and(
    eq(monetixUtilityChannelSessionsTable.channel, "whatsapp"),
    eq(monetixUtilityChannelSessionsTable.utilityOrderId, orderId),
  )).orderBy(desc(monetixUtilityChannelSessionsTable.lastInteractionAt)).limit(1);
  if (!session?.phoneCipher) return null;
  try {
    return canonicalWhatsAppPhone(decrypt(session.phoneCipher, "phone"));
  } catch {
    return null;
  }
}

function hash(value: string, purpose: string): string {
  return createHmac("sha256", secret()).update(`${purpose}:${value}`).digest("hex");
}

function masked(phone: string): string {
  return `${"*".repeat(Math.max(4, phone.length - 4))}${phone.slice(-4)}`;
}

function safeText(input: string): string {
  return input.trim().replace(/\s+/g, " ").slice(0, 240);
}

function normalizeConversationPhone(channel: Channel, input: string): string | null {
  if (channel === "ussd") return normalizeMonetixChannelPhone(input);
  return canonicalWhatsAppPhone(input)?.slice(1) ?? null;
}

function stateFor(row: typeof monetixUtilityChannelSessionsTable.$inferSelect): FlowState {
  if (!row.stateCipher) return { step: "menu" };
  try {
    const parsed = JSON.parse(decrypt(row.stateCipher, "state")) as FlowState;
    return ["menu", "account", "details", "reward", "amount", "payment_method", "payer_phone", "confirm", "pending", "support"].includes(parsed.step)
      ? parsed : { step: "menu" };
  } catch {
    return { step: "menu" };
  }
}

function saveState(state: FlowState): string {
  return encrypt(JSON.stringify(customerConversationState(state)), "state");
}
function customerConversationState(state: FlowState): FlowState {
  const { savingsReceiver: _privateReceiver, ...customerState } = state as FlowState & { savingsReceiver?: string };
  return customerState;
}

function interactionHistory(row: typeof monetixUtilityChannelSessionsTable.$inferSelect, action: string, status?: string): MonetixUtilityInteraction[] {
  const history = Array.isArray(row.interactionHistory) ? row.interactionHistory : [];
  return [...history, { at: new Date().toISOString(), action: action.slice(0, 100), ...(status ? { status: status.slice(0, 50) } : {}) }].slice(-100);
}

async function getOrCreateSession(input: {
  channel: Channel; externalSessionId: string; phone: string; countryCode?: string | null; networkCode?: string | null;
}) {
  const phoneHash = hash(input.phone, "phone");
  const existing = await db.select().from(monetixUtilityChannelSessionsTable).where(and(
    eq(monetixUtilityChannelSessionsTable.channel, input.channel),
    eq(monetixUtilityChannelSessionsTable.externalSessionId, input.externalSessionId),
  )).limit(1);
  if (existing[0]) {
    const stale = input.channel === "ussd" && existing[0].status === "active" &&
      Date.now() - existing[0].lastInteractionAt.getTime() > SESSION_TIMEOUT_MS;
    if (stale) {
      await db.update(monetixUtilityChannelSessionsTable).set({
        status: "timed_out", billingStatus: "non_billable", billingAmount: 0,
        endedAt: existing[0].lastInteractionAt, updatedAt: new Date(),
      }).where(eq(monetixUtilityChannelSessionsTable.id, existing[0].id));
      return null;
    }
    return existing[0];
  }
  const now = new Date();
  const [created] = await db.insert(monetixUtilityChannelSessionsTable).values({
    channel: input.channel,
    externalSessionId: input.externalSessionId,
    phoneHash,
    phoneCipher: encrypt(input.phone, "phone"),
    maskedPhone: masked(input.phone),
    countryCode: input.countryCode?.slice(0, 8) || null,
    networkCode: input.networkCode?.slice(0, 40) || null,
    status: "active",
    step: "menu",
    stateCipher: saveState({ step: "menu" }),
    interactionHistory: [{ at: now.toISOString(), action: "session_started" }],
    startedAt: now,
    lastInteractionAt: now,
  }).onConflictDoNothing().returning();
  if (created) return created;
  const [raced] = await db.select().from(monetixUtilityChannelSessionsTable).where(and(
    eq(monetixUtilityChannelSessionsTable.channel, input.channel),
    eq(monetixUtilityChannelSessionsTable.externalSessionId, input.externalSessionId),
  )).limit(1);
  return raced ?? null;
}

async function saveSession(
  row: typeof monetixUtilityChannelSessionsTable.$inferSelect,
  state: FlowState,
  patch: Partial<typeof monetixUtilityChannelSessionsTable.$inferInsert> = {},
  action = "interaction",
  actionStatus?: string,
) {
  const now = new Date();
  const [updated] = await db.update(monetixUtilityChannelSessionsTable).set({
    ...patch,
    step: state.step,
    stateCipher: saveState(state),
    interactionHistory: interactionHistory(row, action, actionStatus),
    lastInteractionAt: now,
    updatedAt: now,
  }).where(eq(monetixUtilityChannelSessionsTable.id, row.id)).returning();
  return updated ?? row;
}

function internalBase(): string {
  const port = Number(process.env.PORT);
  if (!Number.isSafeInteger(port) || port <= 0 || port > 65535) {
    throw new Error("The utility checkout service is unavailable.");
  }
  return `http://127.0.0.1:${port}`;
}

async function utilityApi(channel: Channel, path: string, method: "GET" | "POST" = "GET", body?: unknown): Promise<UtilityResponse> {
  if (!path.startsWith("/api/qtone/utilities/") || path.includes("\n")) {
    throw new Error("The shared utility checkout path is invalid.");
  }
  const headers: Record<string, string> = {
    ...makeMonetixUtilityChannelHeaders(channel, method, path, body),
    host: "monetix.it",
    "x-forwarded-host": "monetix.it",
    "x-forwarded-proto": "https",
    accept: "application/json",
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${internalBase()}${path}`, {
    method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: "error", signal: AbortSignal.timeout(25_000),
  });
  const result = await response.json().catch(() => ({})) as UtilityResponse;
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "The shared utility checkout is temporarily unavailable.");
  return result;
}

export function receiptReferenceFromLink(value: string): { orderId: string; token: string } | null {
  try {
    const url = new URL(value);
    if (!["monetix.it", "www.monetix.it"].includes(url.hostname.toLowerCase()) ||
      !/^\/qtone\/r\/[A-Za-z0-9_-]{20,24}$/.test(url.pathname)) return null;
    const encodedId = url.pathname.split("/").at(-1)!;
    const idBytes = Buffer.from(encodedId, "base64url");
    if (idBytes.length !== 16) return null;
    const hex = idBytes.toString("hex");
    const orderId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    const token = url.hash.slice(1);
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
    return { orderId, token };
  } catch {
    return null;
  }
}

async function utilityReceiptPdf(orderId: string, token: string): Promise<{ pdf: Buffer; receiptNumber: string }> {
  const path = `/api/qtone/utilities/orders/${encodeURIComponent(orderId)}/receipt.pdf`;
  const body = { receiptToken: token };
  const headers: Record<string, string> = {
    ...makeMonetixUtilityChannelHeaders("whatsapp", "POST", path, body),
    host: "monetix.it",
    "x-forwarded-host": "monetix.it",
    "x-forwarded-proto": "https",
    accept: "application/pdf",
    "content-type": "application/json",
  };
  const response = await fetch(`${internalBase()}${path}`, {
    method: "POST", headers, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok || !response.headers.get("content-type")?.toLowerCase().includes("application/pdf")) {
    throw new Error("The receipt PDF is not ready.");
  }
  const pdf = Buffer.from(await response.arrayBuffer());
  const receiptNumber = response.headers.get("x-business-receipt-number") ?? "";
  if (pdf.byteLength < 8 || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-")) || !/^\d{5}$/.test(receiptNumber)) {
    throw new Error("The receipt PDF could not be verified.");
  }
  return { pdf, receiptNumber };
}

type UtilityApiCall = typeof utilityApi;

async function verifyPayer(
  channel: Channel,
  payerPhone: string,
  locale: ChannelLocale,
  api: UtilityApiCall,
): Promise<Pick<FlowState, "payerName" | "payerNameVerified" | "payerNameReason">> {
  try {
    const result = await api(channel, "/api/qtone/utilities/verify-payer", "POST", { payerPhone });
    return {
      payerName: result.registeredName ?? null,
      payerNameVerified: result.verified === true,
      payerNameReason: result.verified ? null : tr(locale, "payerNameUnavailable"),
    };
  } catch {
    return {
      payerName: null,
      payerNameVerified: false,
      payerNameReason: tr(locale, "payerNameUnavailable"),
    };
  }
}

async function loadServices(channel: Channel, api: UtilityApiCall = utilityApi): Promise<Service[]> {
  const response = await api(channel, "/api/qtone/utilities/catalog");
  if (!Array.isArray(response.services)) throw new Error("The utility catalogue is temporarily unavailable.");
  return response.services.filter(service => service && typeof service.verticalId === "string" && typeof service.name === "string")
}

async function loadPaymentOptions(
  channel: Channel,
  api: UtilityApiCall,
  amount: number,
  rra: boolean,
): Promise<NonNullable<FlowState["paymentOptions"]>> {
  const catalog = await api(channel, "/api/qtone/utilities/catalog");
  return {
    playpawa: catalog.playpawaAvailable === true,
    besoft: catalog.besoftAvailable === true,
    stripeCard: !rra && amount >= 1_000 && catalog.stripeCardAvailable === true,
  };
}

type PaymentChoice = { provider: "playpawa" | "besoft" | "stripe"; labelKey: MessageKey };
function paymentChoices(state: FlowState): PaymentChoice[] {
  const options = state.paymentOptions;
  if (!options) return [];
  return [
    ...(options.playpawa ? [{ provider: "playpawa" as const, labelKey: "mopayOption" as const }] : []),
    ...(options.besoft ? [{ provider: "besoft" as const, labelKey: "besoftOption" as const }] : []),
    ...(options.stripeCard && !state.rraDistribution
      ? [{ provider: "stripe" as const, labelKey: "cardOption" as const }] : []),
  ];
}

function isMobileMoneyProvider(provider: FlowState["paymentProvider"]): boolean {
  return provider === "mobile_money" || provider === "playpawa" || provider === "besoft";
}

function paymentProviderLabel(provider: FlowState["paymentProvider"], locale: ChannelLocale): string {
  return provider === "besoft" ? "B Mobile Money"
    : provider === "playpawa" || provider === "mobile_money" ? "M Mobile Money"
      : tr(locale, "cardOption");
}

function mainMenu(services: Service[], channel: Channel, requestedPage = 0, locale: ChannelLocale = "rw"): string {
  const pageSize = channel === "ussd" ? 6 : 9;
  const pageCount = Math.max(1, Math.ceil(services.length / pageSize));
  const page = Math.min(Math.max(0, Math.floor(requestedPage)), pageCount - 1);
  const entries = services.slice(page * pageSize, (page + 1) * pageSize)
    .map((service, index) => `${index + 1}. ${service.name}`).join("\n");
  const title = pageCount > 1 ? `${tr(locale, "title")} (${page + 1}/${pageCount})` : tr(locale, "title");
  const navigation = channel === "whatsapp" && pageCount > 1
    ? `${page > 0 ? `\n${tr(locale, "navBack")}` : ""}${page < pageCount - 1 ? `\n${tr(locale, "navNext")}` : ""}`
    : "";
  const language = channel === "whatsapp" ? `\n${tr(locale, "languageHint")}\n${tr(locale, "savingsReportHint")}` : "";
  const savings = channel === "whatsapp" ? `\n${tr(locale, "welcomeSavings")}` : "";
  return `BEPAY POCHI\nMONETISE\n${tr(locale, "welcome")}${savings}\n\n${title}\n${entries || tr(locale, "noServices")}${navigation}\n${tr(locale, "help")}${language}`;
}

function accountPrompt(service: Service | undefined, locale: ChannelLocale = "rw"): string {
  const identity = `${service?.verticalId ?? ""} ${service?.name ?? ""}`.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  if (/\b(?:airtime|mtn|airtel|voice|data|bundle|internet|recharge)\b/.test(identity)) return tr(locale, "promptAirtime");
  if (/\belectricity\b|meter/.test(identity)) return tr(locale, "promptElectricity");
  if (/\b(?:tv|television|decoder|startimes|dstv|canal)\b/.test(identity)) return tr(locale, "promptTv");
  if (/\brra\b|revenue authority|tax payment/.test(identity)) return tr(locale, "promptRra");
  return tr(locale, "promptAccount");
}

function menuText(state: FlowState, channel: Channel, prompt: string): string {
  const locale = state.locale ?? "rw";
  if (state.step === "menu") return mainMenu(state.services ?? [], channel, state.servicePage ?? 0, locale);
  if (state.step === "account") return `${state.selectedService?.name ?? "Utility"}\n${accountPrompt(state.selectedService, locale)}`;
  if (state.step === "details") return tr(locale, "detailsReview", {
    name: state.quote?.recipientName || tr(locale, "supplierNameMissing"),
    service: state.quote?.serviceName ?? "-", product: state.quote?.productName ?? "-",
    provider: state.quote?.providerName ?? "-", account: state.quote?.maskedServiceAccount ?? "-",
  });
  if (state.step === "payer_phone") return tr(locale, "payerPhone");
  if (state.step === "payment_method") {
    const choices = paymentChoices(state);
    const methods = choices.map((choice, index) =>
      `${index + 1}. ${tr(locale, choice.labelKey)}`).join("\n");
    return tr(locale, "choosePayment", {
      amount: state.amount?.toLocaleString() ?? "",
      methods: methods || tr(locale, "paymentOptionsUnavailable"),
    });
  }
  if (state.step === "amount") {
    const accountNumber = safeText(state.serviceAccountNumber ?? state.quote?.maskedServiceAccount ?? "");
    const recipientName = state.quote?.recipientName ? safeText(state.quote.recipientName).slice(0, 80) : null;
    const recipientStatus = recipientName
      ? state.quote?.airtelRecipientVerified ? `${recipientName} (${tr(locale, "networkNameVerified", { network: "Airtel" })})`
        : state.quote?.mtnRecipientVerified ? `${recipientName} (${tr(locale, "networkNameVerified", { network: "MTN" })})`
          : `${recipientName} (${tr(locale, "nameFromProvider")})`
      : tr(locale, "recipientNameUnavailable");
    const recipientLine = `Recipient: ${accountNumber} · ${recipientStatus}\n`;
    const options = state.quote?.amountOptions ?? [];
    if (options.length) {
      return `${state.quote?.productName ?? tr(locale, "chooseOption")}\n${recipientLine}${tr(locale, "amountListIntro")}\n${options.slice(0, channel === "ussd" ? 7 : 12)
        .map((option, index) => `${index + 1}. ${option.label ?? `${option.amount.toLocaleString()} RWF`}`).join("\n")}\n${tr(locale, "cancelOption")}`;
    }
    return `${state.quote?.productName ?? tr(locale, "enterAmount")}\n${recipientLine}${tr(locale, "amountEntryTitle")}\n${tr(locale, "amountRange", {
      min: state.quote?.minAmount ?? 50, max: state.quote?.maxAmount ?? 250000,
    })}\n${tr(locale, "cancelOption")}`;
  }
  if (state.step === "confirm" || state.step === "reward") {
    const mobileMoney = isMobileMoneyProvider(state.paymentProvider);
    const cashback = mobileMoney ? channelRewardAmount(state) : 0;
    const total = state.totalAmount ?? state.amount ?? 0;
    const recipient = state.quote?.recipientName
      ? ` · ${safeText(state.quote.recipientName).slice(0, 80)}${state.quote.airtelRecipientVerified ? " (Airtel verified)" : state.quote.mtnRecipientVerified ? " (MTN verified)" : " (service name)"}`
      : " · name not returned; check the account";
    const accountNumber = state.serviceAccountNumber ?? state.quote?.maskedServiceAccount;
    const account = accountNumber ? `${safeText(accountNumber).slice(0, 48)}${recipient}` : tr(locale, "notProvided");
    const service = [state.quote?.providerName, state.quote?.serviceName, state.quote?.productName]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .map(part => safeText(part).slice(0, 48)).join(" · ") || "utility";
    const payerName = state.payerNameVerified && state.payerName
      ? ` · ${safeText(state.payerName).slice(0, 80)} (${tr(locale, "payerNameChecked")})`
      : state.payerNameReason ? ` · ${safeText(state.payerNameReason).slice(0, 100)}` : ` · ${tr(locale, "payerNameUnavailable")}`;
    const payer = state.payerPhone ? `+${state.payerPhone}${payerName}`
      : state.paymentProvider === "stripe" ? tr(locale, "payerNotRequiredCard") : tr(locale, "notProvided");
    const method = state.paymentProvider === "stripe"
      ? tr(locale, "bankCardMethod") : paymentProviderLabel(state.paymentProvider, locale);
    const rewardExtra = mobileMoney && state.rewardDestination === "ejoheza"
      ? tr(locale, "savingsChosen", { amount: cashback.toLocaleString() })
      : mobileMoney && cashback > 0 && state.rewardDestination === "cashback"
      ? tr(locale, "confirmCashback", { amount: cashback.toLocaleString() })
      : state.paymentProvider === "stripe" ? tr(locale, "confirmNoCard") : "";
    const extra = (state.rraDistribution ? tr(locale, "rraBreakdown", {
      service: (state.amount ?? 0).toLocaleString(), charge: (state.serviceCharge ?? 0).toLocaleString(),
      cashback: cashback.toLocaleString(), besoft: state.rraDistribution.besoftShare.toLocaleString(),
      admin: state.rraDistribution.adminShare.toLocaleString(),
      collection: state.rraDistribution.collectionRemainder.toLocaleString(),
    }) : "") + rewardExtra;
    if (state.step === "reward" && channel === "ussd") {
      return tr(locale, "ussdRewardReview", {
        service: safeText(state.quote?.serviceName ?? "Utility").slice(0, 30),
        account: safeText(state.serviceAccountNumber ?? state.quote?.maskedServiceAccount ?? "-").slice(0, 40),
        payer, method,
        amount: (state.amount ?? 0).toLocaleString(),
        charge: (state.serviceCharge ?? 0).toLocaleString(),
        total: total.toLocaleString(), reward: cashback.toLocaleString(),
      });
    }
    const review = tr(locale, state.step === "reward" ? "paymentRewardReview" : "paymentReview", {
      service, account, payer, method,
      amount: (state.amount ?? 0).toLocaleString(),
      charge: (state.serviceCharge ?? 0).toLocaleString(),
      total: total.toLocaleString(), extra,
    });
    return state.step === "reward"
      ? `${review}\n${tr(locale, "rewardDestinationChoice", { amount: cashback.toLocaleString() })}\n${tr(locale, "rewardAuthorizesPayment")}`
      : review;
  }
  if (state.step === "pending") {
    return tr(locale, "pending", { reference: state.orderId?.slice(0, 8).toUpperCase() ?? "-", prompt });
  }
  if (state.step === "support") return tr(locale, "supportPrompt");
  return prompt;
}

function amountOptionFor(input: string, options: AmountOption[]): AmountOption | null {
  const selected = Number(input);
  if (!Number.isSafeInteger(selected) || selected < 1 || selected > options.length) return null;
  return options[selected - 1] ?? null;
}

async function confirmQuote(channel: Channel, state: FlowState, api: UtilityApiCall = utilityApi): Promise<FlowState> {
  if (!state.quote || !state.amount) throw new Error("Choose a valid service amount.");
  const quote = await api(channel,
    `/api/qtone/utilities/orders/${encodeURIComponent(state.quote.quoteId)}/charge-quote?amount=${state.amount}`);
  return {
    ...state,
    step: "confirm",
    policyVersion: Number.isSafeInteger(quote.policyVersion) ? quote.policyVersion : 0,
    totalAmount: Number.isSafeInteger(quote.totalAmount) ? quote.totalAmount : state.amount,
    serviceCharge: quote.serviceCharge,
    rraDistribution: quote.rraDistribution,
  };
}

function channelRewardAmount(state: FlowState) {
  return state.rraDistribution?.customerCashback ??
    Math.floor((state.amount ?? 0) * (state.cashbackBps ?? 200) / 10000);
}

async function checkOrder(channel: Channel, orderId: string, api: UtilityApiCall = utilityApi): Promise<UtilityResponse> {
  return api(channel, `/api/qtone/utilities/orders/${encodeURIComponent(orderId)}`);
}

async function requestReceiptLink(
  channel: Channel,
  orderId: string,
  receiptToken: string | undefined,
  api: UtilityApiCall,
): Promise<Pick<UtilityResponse, "receiptUrl"> | undefined> {
  if (!receiptToken) return undefined;
  const result = await api(channel,
    `/api/qtone/utilities/orders/${encodeURIComponent(orderId)}/receipt-link`,
    "POST",
    { receiptToken },
  );
  return {
    ...(typeof result.receiptUrl === "string" ? { receiptUrl: result.receiptUrl } : {}),
  };
}

async function recordWhatsAppReceiptResult(
  orderId: string,
  receiptToken: string,
  receiptStatus: "accepted" | "failed" | "failed_pdf" | "unknown",
): Promise<void> {
  const path = `/api/qtone/utilities/orders/${encodeURIComponent(orderId)}/receipt-link`;
  await utilityApi("whatsapp", path, "POST", { receiptToken, receiptStatus });
}

export function cashbackCustomerLine(
  cashback: UtilityResponse["cashback"],
  locale: ChannelLocale,
): string {
  if (!cashback || !Number.isSafeInteger(cashback.amount) || cashback.amount <= 0) return "";
  const amount = cashback.amount.toLocaleString();
  const mobileMoneyReference = cashback.state === "paid" ? cashback.reference?.trim() || null : null;
  const providerReference = cashback.providerDisbursementConfirmed === true
    ? cashback.providerReference?.trim() || null : null;
  if (mobileMoneyReference) return tr(locale,
    cashback.rewardDestination === "ejoheza" ? "savingsPaid" : "cashbackPaid",
    { amount, id: mobileMoneyReference });
  if (providerReference) return tr(locale,
    cashback.rewardDestination === "ejoheza" ? "savingsProviderConfirmed" : "cashbackProviderConfirmed",
    { amount, id: providerReference });
  if (cashback.state === "review") return tr(locale,
    cashback.rewardDestination === "ejoheza" ? "savingsReview" : "cashbackReview");
  return tr(locale, cashback.rewardDestination === "ejoheza" ? "savingsSending" : "cashbackSending", { amount });
}

function orderSummary(order: UtilityResponse, channel: Channel, locale: ChannelLocale = "rw"): string {
  const status = order.status ?? "unknown";
  const reference = order.id?.slice(0, 8).toUpperCase() ?? "-";
  const cashbackMessage = cashbackCustomerLine(order.cashback, locale);
  if (status === "delivered") {
    const receipt = order.receiptUrl
      ? channel === "whatsapp" ? `\n[[BEPAY_RECEIPT_PDF:${order.receiptUrl}]]` : ""
      : "";
    return `${tr(locale, "delivered", { reference })}${cashbackMessage}${receipt}`;
  }
  if (status === "payment_failed") return tr(locale, "paymentFailed");
  if (status === "delivery_failed") return tr(locale, "deliveryFailed", { reference });
  if (status === "fulfilling") return `${tr(locale, "fulfilling")}${cashbackMessage}`;
  if (order.collectionProvider === "stripe" && order.checkoutUrl) {
    return tr(locale, "cardReady", { url: order.checkoutUrl, amount: Number(order.totalAmount ?? order.amount ?? 0).toLocaleString() });
  }
  return tr(locale, "confirming");
}

async function openSupportTicket(row: typeof monetixUtilityChannelSessionsTable.$inferSelect, message: string) {
  const [ticket] = await db.insert(monetixUtilityChannelSupportTable).values({
    channel: row.channel,
    sessionId: row.id,
    phoneCipher: row.phoneCipher,
    maskedPhone: row.maskedPhone,
    messageCipher: encrypt(message.slice(0, 1500), "support"),
  }).returning({ id: monetixUtilityChannelSupportTable.id });
  if (ticket) {
    void notifyMonetixAdmin("New Monetix utilities support request",
      `A customer requested help through ${row.channel.toUpperCase()}.\nMasked number: ${row.maskedPhone}\nTicket: ${ticket.id}`).catch(() => {});
  }
  return ticket?.id ?? null;
}

type HandledInput = {
  state: FlowState; text: string; patch?: Partial<typeof monetixUtilityChannelSessionsTable.$inferInsert>;
  action: string; actionStatus?: string;
};

function sessionLocale(row: typeof monetixUtilityChannelSessionsTable.$inferSelect, state: FlowState): ChannelLocale {
  if (state.locale) return state.locale;
  if (row.channel === "ussd") return "rw";
  try {
    return defaultChannelLocale(row.phoneCipher ? decrypt(row.phoneCipher, "phone") : null);
  } catch {
    return "rw";
  }
}

async function handleInput(
  row: typeof monetixUtilityChannelSessionsTable.$inferSelect,
  rawInput: string,
  api: UtilityApiCall = utilityApi,
): Promise<HandledInput> {
  const state = stateFor(row);
  const locale = sessionLocale(row, state);
  const result = await handleLocalizedInput(row, { ...state, locale }, rawInput, api);
  // Language choice survives every menu reset and payment step.
  return { ...result, state: { ...result.state, locale: result.state.locale ?? locale } };
}

async function handleLocalizedInput(
  row: typeof monetixUtilityChannelSessionsTable.$inferSelect,
  initialState: FlowState,
  rawInput: string,
  api: UtilityApiCall,
): Promise<HandledInput> {
  const input = safeText(rawInput);
  const channel = row.channel;
  // Discard the private receiver carried by sessions created by older builds.
  // The order snapshot, not customer conversation state, owns payout routing.
  let state = customerConversationState(initialState);
  let locale: ChannelLocale = initialState.locale ?? "rw";
  let command = input.toLowerCase().replace(/^\*+|\*+$/g, "").trim();
  const chosenLocale = languageCommand(command);
  if (channel === "whatsapp" && ["ejoheza", "savings", "report", "raporo", "akiba", "épargne"].includes(command)) {
    const phone = row.phoneCipher ? decrypt(row.phoneCipher, "phone") : "";
    // Verified webhook sender only: never accept a different phone in the command.
    const report = await ejohezaReport(savingsHash(phone.replace(/^\+/, "")));
    const rows = report.items.slice(0, 10).map(item => `${new Date(item.createdAt).toLocaleString("en-GB", { timeZone: "Africa/Kigali" })} | ${item.amount} RWF | ${item.status} | ${item.orderId.slice(0,8).toUpperCase()}`).join("\n");
    return { state, text: tr(locale, "savingsReport", {
      collected: report.collectedAmount, pending: report.pendingAmount, count: report.transactionCount, rows,
    }), action: "savings_report_requested" };
  }
  if (chosenLocale) {
    locale = chosenLocale;
    state = { ...state, locale };
    if (state.step === "menu") {
      const services = state.services?.length ? state.services : await loadServices(channel, api);
      state = { ...state, services };
    }
    return { state, text: `${tr(locale, "languageSet")}\n\n${menuText(state, channel, tr(locale, "continueMenu"))}`,
      action: `language_selected:${locale}` };
  }
  if (isLanguageMenuCommand(command)) {
    return { state, text: tr(locale, "languageMenu"), action: "language_menu_opened" };
  }

  if (command === "__unsupported_message__") {
    return {
      state,
      text: `${tr(locale, "unsupported")}\n\n${menuText(state, channel, tr(locale, "replyText"))}`,
      action: "unsupported_message_type",
    };
  }

  if (["help", "hi", "hello", "start", "menu", "0", "00"].includes(command)) {
    const services = state.services?.length ? state.services : await loadServices(channel, api);
    state = { step: "menu", services, servicePage: 0, locale, ...(state.orderId ? { orderId: state.orderId } : {}) };
    return { state, text: mainMenu(services, channel, 0, locale), patch: { status: "active", selectedService: null }, action: "catalog_opened" };
  }
  if (channel === "whatsapp" && state.step === "payment_method" &&
      (!state.paymentOptions || !state.paymentOptions.playpawa && !state.paymentOptions.besoft && !state.paymentOptions.stripeCard)) {
    try {
      state = { ...state, paymentOptions: await loadPaymentOptions(channel, api, state.amount ?? 0, !!state.rraDistribution) };
    } catch {
      return { state, text: tr(locale, "paymentOptionsUnavailable"), action: "payment_options_unavailable" };
    }
    return { state, text: menuText(state, channel, ""), action: "payment_options_refreshed" };
  }
  if (["status", "check"].includes(command)) {
    if (!state.orderId) return { state, text: tr(locale, "statusNotFound"), action: "status_not_found" };
    const order = await checkOrder(channel, state.orderId, api);
    const receipt = channel === "whatsapp" && order.status === "delivered"
      ? await requestReceiptLink(channel, state.orderId, state.receiptToken, api).catch(() => undefined)
      : undefined;
    const orderStatus = order.status ?? "unknown";
    const status = orderStatus === "delivered" ? "completed"
      : orderStatus === "payment_failed" || orderStatus === "delivery_failed" ? "failed"
        : orderStatus === "cancelled" ? "cancelled" : "payment_pending";
    const billing = monetixUtilitySessionBilling(channel, status);
    return {
      state: { ...state, step: status === "completed" || status === "failed" ? "pending" : "pending" },
      text: orderSummary({ ...order, ...receipt }, channel, locale),
      patch: {
        status,
        endedAt: status === "completed" || status === "failed" || status === "cancelled" ? new Date() : null,
        ...billing,
        utilityOrderId: state.orderId,
      },
      action: "order_status_checked",
    };
  }
  if (SUPPORT_WORDS.includes(command)) {
    state = { ...state, step: "support" };
    return { state, text: menuText(state, channel, ""), patch: { status: "support" }, action: "support_requested" };
  }
  if (NO_WORDS.includes(command) && state.step !== "confirm") {
    state = { step: "menu", services: state.services ?? await loadServices(channel, api), servicePage: 0, locale };
    return { state, text: `${tr(locale, "cancelled")}\n\n${mainMenu(state.services ?? [], channel, 0, locale)}`,
      patch: { status: "cancelled", billingStatus: "non_billable", billingAmount: 0, endedAt: new Date() }, action: "purchase_cancelled" };
  }
  if (state.step === "support") {
    const ticket = await openSupportTicket(row, input || "Customer requested human assistance.");
    state = { ...state, step: "menu" };
    return { state, text: ticket ? tr(locale, "supportSaved", { reference: ticket.slice(0, 8).toUpperCase() }) : tr(locale, "supportUnavailable"),
      patch: { status: "support" }, action: "support_message_saved" };
  }
  if (state.step === "menu") {
    const services = state.services?.length ? state.services : await loadServices(channel, api);
    const pageSize = channel === "ussd" ? 6 : 9;
    const pageCount = Math.max(1, Math.ceil(services.length / pageSize));
    const currentPage = Math.min(Math.max(0, Math.floor(state.servicePage ?? 0)), pageCount - 1);
    if (channel === "whatsapp" && ["next", "more", "back", "previous"].includes(command)) {
      const nextPage = command === "next" || command === "more" ? currentPage + 1 : currentPage - 1;
      if (nextPage < 0 || nextPage >= pageCount) {
        state = { ...state, step: "menu", services, servicePage: currentPage };
        return { state, text: mainMenu(services, channel, currentPage, locale), action: "service_page_boundary" };
      }
      state = { ...state, step: "menu", services, servicePage: nextPage };
      return { state, text: mainMenu(services, channel, nextPage, locale), action: "service_page_changed" };
    }
    const selected = Number(input);
    const selectedIndex = (channel === "whatsapp" ? currentPage * pageSize : 0) + selected - 1;
    const service = Number.isSafeInteger(selected) ? services[selectedIndex] : services.find(item =>
      item.name.toLowerCase() === command || item.verticalId.toLowerCase() === command);
    if (!service) {
      state = { step: "menu", services, locale };
      return { state, text: `${tr(locale, "chooseService")}\n\n${mainMenu(services, channel, 0, locale)}`, action: "invalid_service_selection" };
    }
    state = { ...state, step: "account", services, selectedService: service };
    return { state, text: menuText(state, channel, ""), patch: { selectedService: service.verticalId, status: "active" }, action: `service_selected:${service.verticalId}` };
  }
  if (state.step === "account") {
    if (!state.selectedService || input.length < 3 || input.length > 80) {
      return { state, text: `${tr(locale, "invalidAccount")}\n${menuText(state, channel, "")}`, action: "invalid_account" };
    }
    let result: UtilityResponse & Quote;
    try {
      result = await api(channel, "/api/qtone/utilities/validate", "POST", {
        verticalId: state.selectedService.verticalId,
        customerAccountNumber: input,
      }) as UtilityResponse & Quote;
    } catch (error) {
      const safeMessage = error instanceof Error ? error.message : "";
      if (safeMessage.startsWith("The supplier could not validate this ") &&
        safeMessage.endsWith(". No payment was started.")) {
        return { state, text: safeMessage, action: "account_validation_failed" };
      }
      throw error;
    }
    if (!result.quoteId || !result.pricingType) {
      return { state, text: typeof result.error === "string" ? result.error : tr(locale, "accountNotValidated"), action: "account_validation_failed" };
    }
    const quote: Quote = {
      quoteId: result.quoteId,
      ...(typeof result.receiptToken === "string" ? { receiptToken: result.receiptToken } : {}),
      serviceName: result.serviceName,
      productName: result.productName,
      pricingType: result.pricingType,
      minAmount: result.minAmount,
      maxAmount: result.maxAmount,
      amountOptions: Array.isArray(result.amountOptions) ? result.amountOptions : [],
      mtnRecipientVerified: result.mtnRecipientVerified === true,
      airtelRecipientVerified: result.airtelRecipientVerified === true,
      recipientName: result.recipientName ?? null,
      providerName: result.providerName,
      maskedServiceAccount: typeof result.maskedServiceAccount === "string" ? result.maskedServiceAccount : undefined,
    };
    state = { ...state, step: "amount", quote, serviceAccountNumber: input,
      recipientConfirmed: false, detailsConfirmed: false };
    return { state, text: menuText(state, channel, ""), action: "account_validated" };
  }
  if (state.step === "details") {
    state = { ...state, step: "amount", detailsConfirmed: true, recipientConfirmed: state.quote?.mtnRecipientVerified || state.quote?.airtelRecipientVerified };
    return { state, text: menuText(state, channel, ""), action: "details_added_to_final_review" };
  }
  if (state.step === "amount") {
    if (!state.quote) return { state: { step: "menu", locale }, text: tr(locale, "startAgain"), action: "quote_missing" };
    let option: AmountOption | null = null;
    let amount = Number(input);
    if (state.quote.amountOptions.length) {
      const availableOptions = state.quote.amountOptions.slice(0, channel === "ussd" ? 7 : 12);
      option = amountOptionFor(input, availableOptions) ?? availableOptions.find(candidate =>
        candidate.label?.trim().toLowerCase() === command
        || String(candidate.amount) === input
        || candidate.bundleId?.toLowerCase() === command) ?? null;
      if (!option) return { state, text: `${tr(locale, "chooseListed")}\n${menuText(state, channel, "")}`, action: "invalid_amount_selection" };
      amount = option.amount;
    }
    if (!Number.isSafeInteger(amount) || amount < Math.max(50, state.quote.minAmount) || amount > state.quote.maxAmount) {
      return { state, text: `${tr(locale, "invalidAmount")}\n${menuText(state, channel, "")}`, action: "invalid_amount" };
    }
    state = { ...state, amount, ...(option?.bundleId ? { bundleId: option.bundleId } : {}) };
    state = await confirmQuote(channel, state, api);
    let paymentOptions: NonNullable<FlowState["paymentOptions"]>;
    try {
      paymentOptions = await loadPaymentOptions(channel, api, state.amount ?? 0, !!state.rraDistribution);
    } catch {
      return { state: { ...state, step: "amount" }, text: tr(locale, "paymentOptionsUnavailable"),
        action: "payment_options_unavailable" };
    }
    if (channel === "whatsapp") {
      state = { ...state, step: "payment_method", paymentOptions, payerPhone: undefined, paymentProvider: undefined };
      return { state, text: menuText(state, channel, ""), action: "payment_method_requested" };
    }
    const ussdProvider = paymentOptions.playpawa ? "playpawa" : paymentOptions.besoft ? "besoft" : null;
    if (!ussdProvider) {
      return { state: { ...state, step: "amount" }, text: tr(locale, "paymentOptionsUnavailable"),
        action: "payment_options_unavailable" };
    }
    const options = await ejohezaOptions();
    const rate = state.rraDistribution ? { bps: 0, version: 0 } : await cashbackRate(state.selectedService?.verticalId ?? "");
    const payerPhone = row.phoneCipher ? decrypt(row.phoneCipher, "phone") : undefined;
    const payerDetails = payerPhone ? await verifyPayer(channel, payerPhone, locale, api) : {};
    state = { ...state, step: "reward", paymentProvider: ussdProvider, paymentOptions,
      payerPhone, ...payerDetails,
      rewardChoiceAuthorizesPayment: true,
      cashbackBps: rate.bps, cashbackPolicyVersion: rate.version,
      savingsSettingsVersion: options.version, rewardDestination: undefined };
    return { state, text: menuText(state, channel, ""), action: "amount_selected" };
  }
  if (state.step === "payment_method") {
    if (command === "0" || NO_WORDS.includes(command)) {
      state = { step: "menu", services: state.services ?? [], locale };
      return { state, text: tr(locale, "purchaseCancelled"), patch: {
        status: "cancelled", billingStatus: "non_billable", billingAmount: 0, endedAt: new Date(),
      }, action: "payment_selection_cancelled" };
    }
    const choices = paymentChoices(state);
    const choiceIndex = Number(command) - 1;
    let choice = Number.isSafeInteger(choiceIndex) ? choices[choiceIndex] : undefined;
    if (!choice && ["m", "m mobile money", "mopay", "playpawa"].includes(command)) {
      choice = choices.find(option => option.provider === "playpawa");
    } else if (!choice && ["b", "b mobile money", "besoft"].includes(command)) {
      choice = choices.find(option => option.provider === "besoft");
    } else if (!choice && ["card", "bank card", "bankcard"].includes(command)) {
      choice = choices.find(option => option.provider === "stripe");
    } else if (!choice && ["mobile money", "mobile_money"].includes(command)) {
      const mobileChoices = choices.filter(option => option.provider !== "stripe");
      if (mobileChoices.length === 1) choice = mobileChoices[0];
    }
    if (!choice) {
      return { state, text: menuText(state, channel, ""), action: "invalid_payment_method" };
    }
    if (choice.provider === "stripe") {
      state = { ...state, step: "confirm", paymentProvider: "stripe", payerPhone: undefined };
      return { state, text: menuText(state, channel, ""), action: "bank_card_selected" };
    }
    state = { ...state, step: "payer_phone", paymentProvider: choice.provider,
      payerName: undefined, payerNameVerified: undefined, payerNameReason: undefined };
    return { state, text: `${tr(locale, choice.labelKey)}\n${menuText(state, channel, "")}`,
      action: `${choice.provider}_selected` };
  }
  if (state.step === "payer_phone") {
    const payerPhone = normalizeMonetixChannelPhone(input);
    if (!payerPhone) {
      return {
        state,
        text: tr(locale, "invalidPayerPhone"),
        action: "invalid_payer_phone",
      };
    }
    const options = await ejohezaOptions();
    const rate = state.rraDistribution ? { bps: 0, version: 0 } : await cashbackRate(state.selectedService?.verticalId ?? "");
    const payerDetails = await verifyPayer(channel, payerPhone, locale, api);
    state = { ...state, step: "reward", payerPhone, ...payerDetails, rewardChoiceAuthorizesPayment: true,
      cashbackBps: rate.bps, cashbackPolicyVersion: rate.version,
      savingsSettingsVersion: options.version, rewardDestination: undefined };
    return { state, text: menuText(state, channel, ""), action: "payer_phone_entered" };
  }
  if (state.step === "reward") {
    if (!["1", "2"].includes(command)) return { state, text: menuText(state, channel, ""), action: "reward_choice_required" };
    const authorizedByChoice = state.rewardChoiceAuthorizesPayment === true;
    state = { ...state, step: "confirm", rewardDestination: command === "2" &&
      channelRewardAmount(state) > 0 ? "ejoheza" : "cashback" };
    // Sessions already showing the old non-payment menu retain their final OK.
    // Newly rendered choices explicitly authorize this exact reviewed payment.
    if (!authorizedByChoice) return { state, text: menuText(state, channel, ""), action: "reward_destination_selected" };
    command = "ok";
  }
  if (state.step === "confirm") {
    if (!YES_WORDS.includes(command)) {
      state = { ...state, step: "menu" };
      return { state, text: tr(locale, "purchaseCancelled"), patch: {
        status: "cancelled", billingStatus: "non_billable", billingAmount: 0, endedAt: new Date(),
      }, action: "payment_declined" };
    }
    if (!state.quote || !state.amount) {
      state = { step: "menu", services: state.services ?? [], locale };
      return { state, text: tr(locale, "quoteExpired"), action: "quote_expired" };
    }
    const quote = state.quote;
    const amount = state.amount;
    let paymentProvider = state.paymentProvider ?? "mobile_money";
    if (paymentProvider === "mobile_money" && channel === "whatsapp") {
      let options: NonNullable<FlowState["paymentOptions"]>;
      try {
        options = state.paymentOptions ??
          await loadPaymentOptions(channel, api, state.amount ?? 0, !!state.rraDistribution);
      } catch {
        return { state, text: tr(locale, "paymentOptionsUnavailable"), action: "payment_options_unavailable" };
      }
      state = { ...state, step: "payment_method", paymentOptions: options, paymentProvider: undefined };
      return { state, text: menuText(state, channel, ""), action: "payment_selection_required" };
    }
    if (paymentProvider === "mobile_money") {
      const options = state.paymentOptions ?? await loadPaymentOptions(channel, api, state.amount ?? 0, !!state.rraDistribution);
      paymentProvider = options.playpawa ? "playpawa" : options.besoft ? "besoft" : "mobile_money";
      if (!isMobileMoneyProvider(paymentProvider)) {
        return { state: { ...state, step: "amount" }, text: tr(locale, "paymentOptionsUnavailable"),
          action: "payment_options_unavailable" };
      }
      state = { ...state, paymentProvider, paymentOptions: options };
    }
    if (isMobileMoneyProvider(paymentProvider) && !state.rraDistribution) {
      const rate = await cashbackRate(state.selectedService?.verticalId ?? "");
      if (rate.version !== (state.cashbackPolicyVersion ?? 0)) {
        state = { ...state, step: "confirm", cashbackPolicyVersion: rate.version, cashbackBps: rate.bps };
        return { state, text: menuText(state, channel, ""), action: "cashback_rate_updated_review" };
      }
    }
    if (state.rewardDestination === "ejoheza") {
      const options = await ejohezaOptions();
      if (options.version !== state.savingsSettingsVersion) {
        state = { ...state, savingsSettingsVersion: options.version };
      }
    }
    const payerPhone = paymentProvider === "stripe" ? null : channel === "whatsapp"
      ? normalizeMonetixChannelPhone(state.payerPhone ?? "")
      : row.phoneCipher ? decrypt(row.phoneCipher, "phone") : null;
    if (isMobileMoneyProvider(paymentProvider) && !payerPhone) {
      state = { ...state, step: "payer_phone", payerPhone: undefined };
      return { state, text: menuText(state, channel, ""), action: "payer_phone_required" };
    }
    const order = await api(channel, "/api/qtone/utilities/orders", "POST", {
      quoteId: quote.quoteId,
      amount,
      ...(payerPhone ? { payerPhone } : {}),
      paymentProvider,
      ...(isMobileMoneyProvider(paymentProvider) && !state.rraDistribution ? { cashbackPolicyVersion: state.cashbackPolicyVersion ?? 0 } : {}),
      detailsConfirmed: true,
      ...(state.rewardDestination ? { rewardDestination: state.rewardDestination } : {}),
      ...(state.rewardDestination === "ejoheza" ? { savingsSettingsVersion: state.savingsSettingsVersion } : {}),
      ...(state.bundleId ? { bundleId: state.bundleId } : {}),
      ...(state.policyVersion !== undefined ? { policyVersion: state.policyVersion } : {}),
      ...(quote.mtnRecipientVerified || quote.airtelRecipientVerified ? { recipientConfirmed: true } : {}),
    });
    const orderId = order.id ?? order.orderId;
    if (!orderId) throw new Error(order.error ?? "The payment request could not be created.");
    state = { ...state, step: "pending", orderId, receiptToken: quote.receiptToken };
    const prompt = paymentProvider === "stripe"
      ? order.checkoutUrl
        ? tr(locale, "cardCheckout", { url: order.checkoutUrl })
        : tr(locale, "cardPreparing")
      : tr(locale, "mobileMoneyRequested", {
        amount: Number(order.totalAmount ?? state.totalAmount ?? state.amount).toLocaleString(),
        provider: paymentProviderLabel(paymentProvider, locale),
      });
    const receiptNotice = tr(locale, "receiptNotice");
    const promptAdvice = isMobileMoneyProvider(paymentProvider) ? `\n${tr(locale, "noPromptAdvice")}` : "";
    return { state, text: `${prompt}${promptAdvice}\n${tr(locale, "reference", { reference: orderId.slice(0, 8).toUpperCase() })}\n${receiptNotice}`, patch: {
      status: "payment_pending", utilityOrderId: orderId, endedAt: null,
      billingStatus: "non_billable", billingAmount: 0, billedAt: null,
    }, action: paymentProvider === "stripe" ? "card_checkout_created" : "payment_request_created",
    actionStatus: order.paymentStatus ?? "pending" };
  }
  return { state, text: menuText(state, channel, tr(locale, "continueMenu")), action: "unhandled_input" };
}

export async function advanceMonetixUtilityConversation(input: {
  channel: Channel;
  state: MonetixUtilityConversationState;
  phone: string;
  text: string;
}, api: UtilityApiCall = utilityApi) {
  const phone = normalizeConversationPhone(input.channel, input.phone);
  if (!phone) throw new Error(input.channel === "ussd"
    ? "A supported Rwanda Mobile Money number is required."
    : "A valid WhatsApp phone number is required.");
  const row = {
    channel: input.channel,
    stateCipher: saveState(input.state),
    phoneCipher: encrypt(phone, "phone"),
    interactionHistory: [],
  } as unknown as typeof monetixUtilityChannelSessionsTable.$inferSelect;
  return handleInput(row, input.text, api);
}

export async function processMonetixUtilityChannelMessage(input: {
  channel: Channel;
  externalSessionId: string;
  phone: string;
  text: string;
  countryCode?: string | null;
  networkCode?: string | null;
}, api: UtilityApiCall = utilityApi): Promise<string> {
  await refreshMonetixUtilityChatCopy();
  const phone = normalizeConversationPhone(input.channel, input.phone);
  if (!phone) return input.channel === "ussd"
    ? "A supported Rwanda Mobile Money number is required."
    : "Enter a valid WhatsApp number to continue.";
  const externalSessionId = input.externalSessionId.trim().slice(0, 200);
  if (!externalSessionId) throw new Error("A channel session reference is required.");
  const result = await withConversationLock(`${input.channel}:${hash(externalSessionId, "session")}`, async () => {
    return await processMonetixUtilityChannelMessageLocked({ ...input, externalSessionId, phone }, api);
  });
  return result ?? "This conversation is processing another request. Please retry in a moment.";
}

async function processMonetixUtilityChannelMessageLocked(input: {
  channel: Channel;
  externalSessionId: string;
  phone: string;
  text: string;
  countryCode?: string | null;
  networkCode?: string | null;
}, api: UtilityApiCall): Promise<string> {
  const { phone, externalSessionId } = input;
  let row = await getOrCreateSession({
    channel: input.channel, externalSessionId, phone,
    countryCode: input.countryCode, networkCode: input.networkCode,
  });
  const fallbackLocale: ChannelLocale = input.channel === "ussd" ? "rw" : defaultChannelLocale(phone);
  if (!row) return tr(fallbackLocale, input.channel === "ussd" ? "ussdTimedOut" : "whatsappTimedOut");
  const message = safeText(input.text);
  const requestStatus = ["status", "check"].includes(message.toLowerCase());
  let priorBillableSession: typeof row | null = null;
  if (input.channel === "ussd" && requestStatus && !stateFor(row).orderId) {
    const [prior] = await db.select().from(monetixUtilityChannelSessionsTable).where(and(
      eq(monetixUtilityChannelSessionsTable.channel, "ussd"),
      eq(monetixUtilityChannelSessionsTable.phoneHash, row.phoneHash),
      sql`${monetixUtilityChannelSessionsTable.utilityOrderId} is not null`,
      sql`${monetixUtilityChannelSessionsTable.id} <> ${row.id}`,
    )).orderBy(sql`${monetixUtilityChannelSessionsTable.lastInteractionAt} desc`).limit(1);
    if (prior?.utilityOrderId) {
      priorBillableSession = prior;
      row = { ...row, stateCipher: saveState({ ...stateFor(row), step: "pending", orderId: prior.utilityOrderId }) };
    }
  }
  try {
    const result = await handleInput(row, message, api);
    const patch = { ...result.patch };
    // A session fee is a single accounting record, not a second Mobile Money debit.
    // Only a provider-confirmed delivered utility in USSD is billable.
    Object.assign(patch, monetixUtilitySessionBilling(input.channel, String(patch.status ?? "")));
    if (priorBillableSession) {
      patch.billingStatus = "non_billable";
      patch.billingAmount = 0;
      patch.billedAt = null;
      if (patch.status === "completed" || patch.status === "failed" || patch.status === "cancelled") {
        await db.update(monetixUtilityChannelSessionsTable).set({
          status: patch.status,
          endedAt: patch.status === "completed" || patch.status === "failed" || patch.status === "cancelled" ? new Date() : null,
          ...monetixUtilitySessionBilling("ussd", String(patch.status)),
          updatedAt: new Date(),
        }).where(eq(monetixUtilityChannelSessionsTable.id, priorBillableSession.id));
      }
    }
    row = await saveSession(row, result.state, patch, result.action, result.actionStatus);
    return result.text.slice(0, input.channel === "ussd" ? 480 : 3500);
  } catch {
    await db.update(monetixUtilityChannelSessionsTable).set({
      interactionHistory: interactionHistory(row, "processing_error"),
      lastInteractionAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(monetixUtilityChannelSessionsTable.id, row.id));
    return tr(stateFor(row).locale ?? fallbackLocale, "unavailable");
  }
}

export type MotariUssdInput = {
  Country: string;
  input: string;
  language: string;
  msisdn: string;
  networkCode: string;
  newRequest: string;
  sessionId: string;
};

export function parseMotariUssdInput(value: Record<string, unknown>): MotariUssdInput | null {
  const fields = ["Country", "input", "language", "msisdn", "networkCode", "newRequest", "sessionId"] as const;
  const result: Record<string, string> = {};
  for (const field of fields) {
    const item = value[field];
    if (typeof item !== "string" || item.length > (field === "input" ? 240 : 200)) return null;
    result[field] = item.trim();
  }
  if (!result.sessionId || !/^[A-Za-z0-9_.:-]{4,200}$/.test(result.sessionId) ||
      !normalizeMonetixChannelPhone(result.msisdn) ||
      !["RW", "RWA", "RWANDA"].includes(result.Country.toUpperCase())) return null;
  return result as MotariUssdInput;
}

export function motariUssdResponse(message: string, terminal = false, env: Record<string, string | undefined> = process.env) {
  const configuredEndAction = env.MOTARI_USSD_END_ACTION?.trim();
  const action = terminal && configuredEndAction && /^[A-Z_]{2,12}$/.test(configuredEndAction)
    ? configuredEndAction : "FC";
  return { action, message: message.slice(0, 480) };
}

export function isTerminalMotariMessage(message: string): boolean {
  return /\b(?:timed out|service delivered|payment failed|(?:purchase\s+)?cancel(?:led|ed))\b/i.test(message) ||
    isTerminalChannelMessage(message);
}

export function motariUssdAuthorized(
  authorization: string | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const expected = env.MOTARI_USSD_SHARED_SECRET?.trim();
  const match = authorization?.match(/^Bearer ([A-Za-z0-9._~+/-]{32,256})$/);
  if (!expected || expected.length < 32 || !match) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(match[1]);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handleMotariUssd(input: MotariUssdInput): Promise<{ action: string; message: string }> {
  const phone = normalizeMonetixChannelPhone(input.msisdn);
  if (!phone) return motariUssdResponse(tr("rw", "invalidPhone"), true);
  const first = ["true", "1", "yes"].includes(input.newRequest.toLowerCase());
  const incoming = first ? "menu" : input.input;
  const text = await processMonetixUtilityChannelMessage({
    channel: "ussd",
    externalSessionId: input.sessionId,
    phone,
    text: incoming,
    countryCode: "RW",
    networkCode: input.networkCode,
  });
  return motariUssdResponse(text, isTerminalMotariMessage(text));
}

export function parseMonetixWhatsAppMessages(rawBody: Buffer, wabaId: string, senderId: string) {
  let payload: unknown;
  try { payload = JSON.parse(rawBody.toString("utf8")); } catch { return null; }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const root = payload as { object?: unknown; entry?: unknown };
  if (root.object !== "whatsapp_business_account" || !Array.isArray(root.entry) || root.entry.length > 20) return null;
  const result = {
    messages: [] as Array<{ id: string; phone: string; text: string }>,
    observedMessages: 0,
    ignoredSenderMessages: 0,
    unsupportedTypes: 0,
    invalidRecipientMessages: 0,
  };
  for (const entryValue of root.entry) {
    if (!entryValue || typeof entryValue !== "object" || Array.isArray(entryValue)) return null;
    const entry = entryValue as { id?: unknown; changes?: unknown };
    if (entry.id !== wabaId || !Array.isArray(entry.changes) || entry.changes.length > 50) return null;
    for (const changeValue of entry.changes) {
      if (!changeValue || typeof changeValue !== "object" || Array.isArray(changeValue)) return null;
      const change = changeValue as { field?: unknown; value?: unknown };
      if (change.field !== "messages" || !change.value || typeof change.value !== "object" || Array.isArray(change.value)) continue;
      const value = change.value as { metadata?: { phone_number_id?: unknown }; messages?: unknown };
      if (!Array.isArray(value.messages) || value.messages.length > 50) continue;
      if (value.metadata?.phone_number_id !== senderId) {
        result.ignoredSenderMessages += value.messages.length;
        continue;
      }
      for (const messageValue of value.messages) {
        if (!messageValue || typeof messageValue !== "object" || Array.isArray(messageValue)) continue;
        const message = messageValue as {
          id?: unknown; from?: unknown; type?: unknown; text?: { body?: unknown };
          interactive?: { button_reply?: { title?: unknown; id?: unknown }; list_reply?: { title?: unknown; id?: unknown } };
          button?: { text?: unknown; payload?: unknown };
        };
        result.observedMessages += 1;
        const id = typeof message.id === "string" && /^[A-Za-z0-9_.=-]{5,200}$/.test(message.id) ? message.id : null;
        // A WhatsApp sender can have a valid international E.164 number even
        // when utility checkout itself only supports Rwanda Mobile Money.
        const phone = typeof message.from === "string"
          ? canonicalWhatsAppPhone(message.from)?.slice(1) ?? null
          : null;
        if (!id) continue;
        if (!phone) {
          result.invalidRecipientMessages += 1;
          continue;
        }
        let text: string | null = null;
        if (message.type === "text" && typeof message.text?.body === "string") {
          text = message.text.body;
        } else if (message.type === "interactive") {
          const reply = message.interactive?.button_reply ?? message.interactive?.list_reply;
          if (reply) {
            text = typeof reply.title === "string" ? reply.title : typeof reply.id === "string" ? reply.id : null;
          }
        } else if (message.type === "button") {
          text = typeof message.button?.text === "string" ? message.button.text
            : typeof message.button?.payload === "string" ? message.button.payload : null;
        }
        if (text === null) {
          result.unsupportedTypes += 1;
          text = "__unsupported_message__";
        }
        result.messages.push({ id, phone, text: safeText(text) || "__unsupported_message__" });
      }
    }
  }
  return { ...result, messages: result.messages.slice(0, 100) };
}

export async function enqueueMonetixWhatsAppMessages(messages: Array<{ id: string; phone: string; text: string }>) {
  if (messages.length) {
    const values = messages.map(message => {
      const phoneHash = hash(message.phone, "phone");
      return {
        providerMessageId: message.id,
        phoneHash,
        phoneCipher: encrypt(message.phone, "phone"),
        messageCipher: encrypt(message.text, "message"),
      };
    });
    await db.insert(monetixUtilityChannelMessagesTable).values(values).onConflictDoNothing();
    wakeMonetixUtilityChannelWorker();
  }
}

export function monetixWhatsAppBrandCopy(text: string): string {
  return text.replace(/https?:\/\/[^\s]+|\bmonetix\b/gi, match => {
    if (/^https?:\/\//i.test(match)) return match;
    return match === match.toUpperCase() ? "MONETISE" : "Monetise";
  });
}

async function processWhatsAppQueueItem(id: string): Promise<void> {
  const [item] = await db.select().from(monetixUtilityChannelMessagesTable)
    .where(eq(monetixUtilityChannelMessagesTable.providerMessageId, id)).limit(1);
  if (!item) return;
  const processingStartedAt = Date.now();
  const queueDelayMs = Math.max(0, processingStartedAt - item.receivedAt.getTime());
  const phone = decrypt(item.phoneCipher, "phone");
  let response: string;
  if (item.responseCipher) {
    response = decrypt(item.responseCipher, "response");
  } else {
    try {
      response = await processMonetixUtilityChannelMessage({
        channel: "whatsapp",
        externalSessionId: `wa:${item.phoneHash}`,
        phone,
        text: decrypt(item.messageCipher, "message"),
        countryCode: null,
      });
    } catch {
      response = tr(defaultChannelLocale(phone), "unavailable");
    }
    await db.update(monetixUtilityChannelMessagesTable).set({
      responseCipher: encrypt(response, "response"),
      updatedAt: new Date(),
    }).where(eq(monetixUtilityChannelMessagesTable.providerMessageId, id));
  }
  let sent: Awaited<ReturnType<typeof sendMonetixWhatsAppText>>;
  const receiptMarker = response.match(/\[\[BEPAY_RECEIPT_PDF:(https:\/\/[^\]\s]+)\]\]/);
  if (receiptMarker) {
    const reference = receiptReferenceFromLink(receiptMarker[1]);
    if (reference) {
      let sendStarted = false;
      try {
        const receipt = await utilityReceiptPdf(reference.orderId, reference.token);
        const order = await checkOrder("whatsapp", reference.orderId);
        const locale = await findMonetixWhatsAppLocaleForOrder(reference.orderId, phone);
        sendStarted = true;
        const result = await sendMonetixWhatsAppPdf(
          phone,
          receipt.pdf,
          `BEPAY-POCHI-${receipt.receiptNumber}.pdf`,
          monetixWhatsAppReceiptCaption({
            locale,
            reference: reference.orderId.slice(0, 8).toUpperCase(),
            voucher: order.receipt?.voucher,
            units: order.receipt?.units,
            cashback: order.cashback,
            receiptNumber: receipt.receiptNumber,
          }),
        );
        const receiptStatus = result.accepted ? "accepted"
          : result.status === null || result.status >= 500 ? "unknown" : "failed";
        await recordWhatsAppReceiptResult(reference.orderId, reference.token, receiptStatus).catch(() => {});
        sent = result;
      } catch {
        await recordWhatsAppReceiptResult(
          reference.orderId, reference.token, sendStarted ? "unknown" : "failed_pdf",
        ).catch(() => {});
        // Do not replace the PDF with a link or a second status message.
        sent = { accepted: true, status: 200 };
      }
    } else {
      // The marker is private server data. Never send it or an unverified URL.
      sent = { accepted: true, status: 200 };
    }
  } else {
    sent = await sendMonetixWhatsAppText(phone, monetixWhatsAppBrandCopy(response));
  }
  if (!sent.accepted) {
    logger.warn({
      providerStatus: sent.status,
      providerErrorCode: sent.errorCode ?? null,
      attempt: item.attempts,
    }, "Monetix utility WhatsApp reply was not accepted");
  }
  const now = new Date();
  await db.update(monetixUtilityChannelMessagesTable).set({
    status: sent.accepted ? "processed" : item.attempts >= MONETIX_WHATSAPP_MAX_ATTEMPTS ? "failed" : "pending",
    attempts: item.attempts,
    failureCode: sent.accepted ? null : `provider_${sent.status ?? "unavailable"}${sent.errorCode ? `_${sent.errorCode}` : ""}`,
    processedAt: sent.accepted ? now : null,
    receivedAt: sent.accepted ? item.receivedAt : now,
    updatedAt: now,
  }).where(eq(monetixUtilityChannelMessagesTable.providerMessageId, id));
  logger.info({
    queueDelayMs,
    processingMs: Date.now() - processingStartedAt,
    replyAccepted: sent.accepted,
    providerStatus: sent.status,
    attempt: item.attempts,
  }, "Processed Monetix WhatsApp utility message");
}

let queueBusy = false;
let workerStarted = false;

async function claimWhatsAppQueueItem(now: Date) {
  const retryBefore = new Date(now.getTime() - MONETIX_WHATSAPP_QUEUE_RETRY_MS);
  const processingBefore = new Date(now.getTime() - MONETIX_WHATSAPP_PROCESSING_LEASE_MS);
  const [next] = await db.select({
    id: monetixUtilityChannelMessagesTable.providerMessageId,
    attempts: monetixUtilityChannelMessagesTable.attempts,
  }).from(monetixUtilityChannelMessagesTable)
    .where(and(
      or(
        and(
          eq(monetixUtilityChannelMessagesTable.status, "pending"),
          eq(monetixUtilityChannelMessagesTable.attempts, 0),
        ),
        and(
          eq(monetixUtilityChannelMessagesTable.status, "pending"),
          lt(monetixUtilityChannelMessagesTable.receivedAt, retryBefore),
        ),
        and(
          eq(monetixUtilityChannelMessagesTable.status, "processing"),
          lt(monetixUtilityChannelMessagesTable.updatedAt, processingBefore),
        ),
      ),
      lt(monetixUtilityChannelMessagesTable.attempts, MONETIX_WHATSAPP_MAX_ATTEMPTS),
    ))
    .orderBy(asc(monetixUtilityChannelMessagesTable.receivedAt)).limit(1);
  if (!next) return null;

  const [claimed] = await db.update(monetixUtilityChannelMessagesTable).set({
    status: "processing",
    attempts: sql`${monetixUtilityChannelMessagesTable.attempts} + 1`,
    updatedAt: now,
  }).where(and(
    eq(monetixUtilityChannelMessagesTable.providerMessageId, next.id),
    eq(monetixUtilityChannelMessagesTable.attempts, next.attempts),
    or(
      and(
        eq(monetixUtilityChannelMessagesTable.status, "pending"),
        or(
          eq(monetixUtilityChannelMessagesTable.attempts, 0),
          lt(monetixUtilityChannelMessagesTable.receivedAt, retryBefore),
        ),
      ),
      and(
        eq(monetixUtilityChannelMessagesTable.status, "processing"),
        lt(monetixUtilityChannelMessagesTable.updatedAt, processingBefore),
      ),
    ),
  )).returning({ id: monetixUtilityChannelMessagesTable.providerMessageId });
  return claimed?.id ?? null;
}

async function runMonetixUtilityChannelWorker(): Promise<void> {
  if (queueBusy) return;
  queueBusy = true;
  try {
    const now = new Date();
    await db.delete(monetixUtilityChannelLocksTable)
      .where(lt(monetixUtilityChannelLocksTable.leaseExpiresAt, now));
    await db.update(monetixUtilityChannelSessionsTable).set({
      status: "timed_out", billingStatus: "non_billable", billingAmount: 0,
      endedAt: now, updatedAt: now,
    }).where(and(
      eq(monetixUtilityChannelSessionsTable.channel, "ussd"),
      eq(monetixUtilityChannelSessionsTable.status, "active"),
      lt(monetixUtilityChannelSessionsTable.lastInteractionAt, new Date(Date.now() - SESSION_TIMEOUT_MS)),
    ));
    await db.update(monetixUtilityChannelMessagesTable).set({
      status: "failed", failureCode: "retry_limit", updatedAt: now,
    }).where(and(
      eq(monetixUtilityChannelMessagesTable.status, "processing"),
      lt(monetixUtilityChannelMessagesTable.updatedAt, new Date(Date.now() - MONETIX_WHATSAPP_PROCESSING_LEASE_MS)),
      sql`${monetixUtilityChannelMessagesTable.attempts} >= ${MONETIX_WHATSAPP_MAX_ATTEMPTS}`,
    ));

    // Process a backlog in parallel so one slow provider response cannot hold
    // every customer's conversation behind it.
    while (true) {
      const claimed: string[] = [];
      for (let index = 0; index < MONETIX_WHATSAPP_QUEUE_CONCURRENCY; index++) {
        const id = await claimWhatsAppQueueItem(new Date());
        if (!id) break;
        claimed.push(id);
      }
      if (!claimed.length) break;
      await Promise.all(claimed.map(id => processWhatsAppQueueItem(id)));
    }
  } catch {
    // The next bounded polling tick will retry; no incoming message payload is logged.
  } finally {
    queueBusy = false;
  }
}

export function wakeMonetixUtilityChannelWorker(): void {
  if (!workerStarted || queueBusy) return;
  setImmediate(() => { void runMonetixUtilityChannelWorker(); });
}

export function startMonetixUtilityChannelWorker(): void {
  if (workerStarted) return;
  workerStarted = true;
  const timer = setInterval(() => { void runMonetixUtilityChannelWorker(); }, 1_000);
  timer.unref();
}

export async function monetixUtilityChannelReport(input: {
  from: Date; to: Date; channel?: Channel; status?: string; search?: string; period: "day" | "week" | "month";
}) {
  const filters = [
    sql`${monetixUtilityChannelSessionsTable.startedAt} >= ${input.from}`,
    sql`${monetixUtilityChannelSessionsTable.startedAt} < ${input.to}`,
  ];
  if (input.channel) filters.push(eq(monetixUtilityChannelSessionsTable.channel, input.channel));
  if (input.status && input.status !== "all") filters.push(eq(monetixUtilityChannelSessionsTable.status, input.status as never));
  if (input.search) {
    const term = `%${input.search.replace(/[%_]/g, "\\$&").slice(0, 80)}%`;
    const phoneSearch = normalizeMonetixChannelPhone(input.search);
    filters.push(or(
      ...(phoneSearch ? [eq(monetixUtilityChannelSessionsTable.phoneHash, hash(phoneSearch, "phone"))] : []),
      sql`${monetixUtilityChannelSessionsTable.externalSessionId} ILIKE ${term}`,
      sql`${monetixUtilityChannelSessionsTable.maskedPhone} ILIKE ${term}`,
      sql`${monetixUtilityChannelSessionsTable.networkCode} ILIKE ${term}`,
      sql`${monetixUtilityChannelSessionsTable.utilityOrderId} ILIKE ${term}`,
    )!);
  }
  const where = and(...filters);
  const [summary] = await db.select({
    totalSessions: sql<number>`count(*)::int`,
    completedSessions: sql<number>`count(*) filter (where ${monetixUtilityChannelSessionsTable.status} = 'completed')::int`,
    failedSessions: sql<number>`count(*) filter (where ${monetixUtilityChannelSessionsTable.status} = 'failed')::int`,
    cancelledSessions: sql<number>`count(*) filter (where ${monetixUtilityChannelSessionsTable.status} = 'cancelled')::int`,
    timedOutSessions: sql<number>`count(*) filter (where ${monetixUtilityChannelSessionsTable.status} = 'timed_out')::int`,
    billableSessions: sql<number>`count(*) filter (where ${monetixUtilityChannelSessionsTable.billingStatus} = 'billable')::int`,
    revenueRwf: sql<number>`coalesce(sum(${monetixUtilityChannelSessionsTable.billingAmount}), 0)::int`,
  }).from(monetixUtilityChannelSessionsTable).where(where);
  const rows = await db.select().from(monetixUtilityChannelSessionsTable).where(where)
    .orderBy(sql`${monetixUtilityChannelSessionsTable.startedAt} desc`).limit(100);
  const support = await db.select().from(monetixUtilityChannelSupportTable)
    .where(eq(monetixUtilityChannelSupportTable.status, "open"))
    .orderBy(sql`${monetixUtilityChannelSupportTable.createdAt} desc`).limit(50);
  const periodLabel = input.period === "day" ? "day" : input.period;
  const series = await db.select({
    bucket: sql<string>`date_trunc(${periodLabel}, ${monetixUtilityChannelSessionsTable.startedAt})::text`,
    totalSessions: sql<number>`count(*)::int`,
    billableSessions: sql<number>`count(*) filter (where ${monetixUtilityChannelSessionsTable.billingStatus} = 'billable')::int`,
    revenueRwf: sql<number>`coalesce(sum(${monetixUtilityChannelSessionsTable.billingAmount}), 0)::int`,
  }).from(monetixUtilityChannelSessionsTable).where(where)
    .groupBy(sql`date_trunc(${periodLabel}, ${monetixUtilityChannelSessionsTable.startedAt})`)
    .orderBy(sql`date_trunc(${periodLabel}, ${monetixUtilityChannelSessionsTable.startedAt}) desc`).limit(100);
  return {
    readiness: monetixUtilityChannelReadiness(),
    summary: Object.fromEntries(Object.entries(summary ?? {}).map(([key, value]) => [key, Number(value ?? 0)])),
    sessions: rows.map(row => ({
      id: row.id, channel: row.channel, sessionId: row.externalSessionId, maskedPhone: row.maskedPhone,
      countryCode: row.countryCode, networkCode: row.networkCode, status: row.status,
      selectedService: row.selectedService, orderId: row.utilityOrderId, billingStatus: row.billingStatus,
      billingAmount: row.billingAmount, startedAt: row.startedAt.toISOString(),
      endedAt: row.endedAt?.toISOString() ?? null,
      durationSeconds: Math.max(0, Math.round(((row.endedAt ?? row.lastInteractionAt).getTime() - row.startedAt.getTime()) / 1000)),
      interactionHistory: row.interactionHistory,
    })),
    support: support.map(row => ({
      id: row.id, channel: row.channel, sessionId: row.sessionId,
      maskedPhone: row.maskedPhone, message: decrypt(row.messageCipher, "support"),
      createdAt: row.createdAt.toISOString(), status: row.status,
    })),
    series: series.map(row => ({
      bucket: row.bucket, totalSessions: Number(row.totalSessions),
      billableSessions: Number(row.billableSessions), revenueRwf: Number(row.revenueRwf),
    })),
  };
}

export async function transitionMonetixSupport(id: string, status: "open" | "resolved") {
  const [row] = await db.update(monetixUtilityChannelSupportTable)
    .set({ status, updatedAt: new Date() })
    .where(eq(monetixUtilityChannelSupportTable.id, id)).returning({ id: monetixUtilityChannelSupportTable.id });
  return row ?? null;
}
