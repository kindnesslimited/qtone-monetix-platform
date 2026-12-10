import type { MonetixWhatsAppProviderState } from "@workspace/api-zod";
import { canonicalWhatsAppPhone, providerPhone } from "./whatsapp-provider-state";

type Env = Record<string, string | undefined>;
type GraphResult = { ok: boolean; status: number; body: Record<string, any> };

// Deliberately no fallback to QTONE/B&B IDs, secrets or the shared connector.
export function monetixWhatsAppAssets(env: Env = process.env) {
  return {
    wabaId: env.MONETIX_WHATSAPP_WABA_ID?.trim() ?? "",
    senderId: env.MONETIX_WHATSAPP_PHONE_NUMBER_ID?.trim() ?? "",
    templateName: env.MONETIX_WHATSAPP_OTP_TEMPLATE_NAME?.trim() || "monetix_login_code",
    templateLanguage: env.MONETIX_WHATSAPP_OTP_TEMPLATE_LANGUAGE?.trim() || "en_US",
  };
}

export function monetixOtpTemplateApproved(data: unknown, env: Env = process.env): boolean {
  const assets = monetixWhatsAppAssets(env);
  return Array.isArray(data) && data.some(item => item && typeof item === "object"
    && item.name === assets.templateName && item.language === assets.templateLanguage
    && item.category === "AUTHENTICATION" && item.status === "APPROVED");
}

export function monetixOtpSenderBlockReason(sender: unknown): string | null {
  if (!sender || typeof sender !== "object") return "The configured Monetix OTP phone was not found in this account.";
  const phone = sender as Record<string, unknown>;
  if (phone.status !== "CONNECTED" || phone.code_verification_status !== "VERIFIED") {
    return "The configured Monetix OTP phone is not connected and verified in this account.";
  }
  const number = typeof phone.display_phone_number === "string" ? canonicalWhatsAppPhone(phone.display_phone_number) : null;
  if (!number) return "Meta did not return a valid sender number. Refresh the provider check before sending.";
  // Meta-issued +1 555 numbers require display-name approval even when their
  // registration is CONNECTED and ownership is automatically VERIFIED.
  // https://developers.facebook.com/docs/whatsapp/embedded-signup#555-business-phone-numbers
  if (number.startsWith("+1555") && phone.name_status !== "APPROVED") {
    return "This Meta-provided 555 sender requires an approved display name before it can send OTPs. Wait for Meta approval or register a dedicated business number.";
  }
  return null;
}

async function graph(path: string, payload?: unknown): Promise<GraphResult> {
  const token = process.env.MONETIX_WHATSAPP_ACCESS_TOKEN?.trim();
  if (!token) return { ok: false, status: 503, body: {} };
  try {
    const response = await fetch(`https://graph.facebook.com/v26.0/${path}`, {
      method: payload === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      signal: AbortSignal.timeout(15_000),
    });
    return { ok: response.ok, status: response.status, body: await response.json() as Record<string, any> };
  } catch {
    // Never log fetch errors, request headers, payloads, OTPs or provider bodies.
    return { ok: false, status: 503, body: {} };
  }
}

async function inventory(wabaId: string): Promise<GraphResult> {
  const data: Record<string, unknown>[] = [];
  let after = "";
  for (let page = 0; page < 20; page++) {
    const response = await graph(`${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,name_status,status,code_verification_status,quality_rating&limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`);
    if (!response.ok || !Array.isArray(response.body.data)) return { ...response, ok: false };
    data.push(...response.body.data);
    if (!response.body.paging?.next) return { ok: true, status: 200, body: { data } };
    const next = response.body.paging?.cursors?.after;
    if (typeof next !== "string" || !next || next === after) break;
    after = next;
  }
  return { ok: false, status: 503, body: {} };
}

let cache: { expiresAt: number; value: MonetixWhatsAppProviderState } | undefined;
let pending: Promise<MonetixWhatsAppProviderState> | undefined;

async function check(): Promise<MonetixWhatsAppProviderState> {
  const assets = monetixWhatsAppAssets();
  const configured = /^\d{5,40}$/.test(assets.wabaId) && /^\d{5,40}$/.test(assets.senderId)
    && Boolean(process.env.MONETIX_WHATSAPP_ACCESS_TOKEN?.trim());
  const [numbers, templates] = configured ? await Promise.all([
    inventory(assets.wabaId),
    graph(`${assets.wabaId}/message_templates?name=${encodeURIComponent(assets.templateName)}&fields=name,status,category,language`),
  ]) : [
    { ok: false, status: 503, body: {} } as GraphResult,
    { ok: false, status: 503, body: {} } as GraphResult,
  ];
  const sender = numbers.ok ? numbers.body.data.find((item: Record<string, unknown>) => item.id === assets.senderId) : undefined;
  const senderConnected = sender?.status === "CONNECTED" && sender?.code_verification_status === "VERIFIED";
  const senderBlockReason = monetixOtpSenderBlockReason(sender);
  const templateApproved = templates.ok && monetixOtpTemplateApproved(templates.body.data);
  const otpAvailable = senderBlockReason === null && templateApproved;
  const failures = [numbers, templates].filter(result => !result.ok);
  const firstFailure = failures.find(result => result.status === 401 || result.status === 403 || result.body.error?.code === 190) ?? failures[0];
  const errorCode = typeof firstFailure?.body.error?.code === "number" ? firstFailure.body.error.code : null;
  const reason = !configured ? "The dedicated Monetix WhatsApp credentials and account IDs are not configured."
    : firstFailure ? errorCode === 190 || firstFailure.status === 401
      ? "The saved Monetix WhatsApp token is invalid or expired. Update the Monetix token in Secrets."
      : firstFailure.status === 403 || errorCode === 10 || errorCode === 200
        ? "The Monetix token does not have permission to manage this WhatsApp account."
        : "Meta could not verify the Monetix WhatsApp account. Retry the provider check."
    : senderBlockReason ? senderBlockReason
    : !templateApproved ? "The Monetix authentication template is not approved in the configured language."
    : sender?.name_status !== "APPROVED" ? "The sender is connected, but its display name is still awaiting Meta approval."
    : null;
  return {
    checkedAt: new Date(), available: numbers.ok,
    authorizationReady: configured && failures.length === 0,
    otpAvailable, senderConnected, inventoryComplete: numbers.ok, reason, errorCode,
    phoneNumbers: numbers.ok ? numbers.body.data.map((item: Record<string, unknown>) => providerPhone(item, assets.senderId)) : [],
  };
}

export async function readMonetixWhatsAppProvider(force = false): Promise<MonetixWhatsAppProviderState> {
  if (!force && cache && cache.expiresAt > Date.now()) return cache.value;
  if (!pending) {
    pending = check().then(value => {
      cache = { value, expiresAt: Date.now() + 30_000 };
      return value;
    }).finally(() => { pending = undefined; });
  }
  return pending;
}

export function monetixOtpPayload(phone: string, code: string, env: Env = process.env) {
  const canonical = canonicalWhatsAppPhone(phone);
  if (!canonical || !/^\d{6}$/.test(code)) throw new RangeError("A valid phone and six-digit code are required.");
  const assets = monetixWhatsAppAssets(env);
  return {
    messaging_product: "whatsapp", recipient_type: "individual", to: canonical.slice(1), type: "template",
    template: {
      name: assets.templateName, language: { code: assets.templateLanguage },
      // Meta converts a COPY_CODE authentication template button to URL on creation.
      // The same code must be supplied in both components when sending.
      components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
      ],
    },
  };
}

export async function submitMonetixWhatsAppOtp(phone: string, code: string) {
  const payload = monetixOtpPayload(phone, code);
  if (!(await readMonetixWhatsAppProvider()).otpAvailable) return { accepted: false, messageId: null };
  const response = await graph(`${monetixWhatsAppAssets().senderId}/messages`, payload);
  const messageId = response.ok && typeof response.body.messages?.[0]?.id === "string"
    ? response.body.messages[0].id as string : null;
  // A message ID is provider acceptance, never proof of recipient delivery.
  return { accepted: messageId !== null, messageId };
}

// Service replies only need a registered (CONNECTED) Cloud API sender. Ownership-code
// expiry and display-name review gate OTP templates, not replies inside a customer-opened
// conversation; Meta remains the authority and its rejection code is returned.
export function monetixReplySenderReady(state: Pick<MonetixWhatsAppProviderState, "authorizationReady" | "phoneNumbers">, senderId: string): boolean {
  return state.authorizationReady
    && state.phoneNumbers.some(phone => phone.id === senderId && phone.providerStatus === "CONNECTED");
}

export async function sendMonetixWhatsAppText(phone: string, text: string): Promise<{ accepted: boolean; status: number | null; errorCode?: number | null }> {
  const recipient = canonicalWhatsAppPhone(phone);
  const message = text.trim().slice(0, 3500);
  const assets = monetixWhatsAppAssets();
  const accessToken = process.env.MONETIX_WHATSAPP_ACCESS_TOKEN?.trim();
  if (!recipient || !message || !/^\d{5,40}$/.test(assets.senderId) || !accessToken) {
    return { accepted: false, status: null };
  }
  // A customer-service reply does not need the full sender inventory and OTP
  // template checks. Those checks can require several Meta requests and delay
  // every first reply after a cold start. Send once to the configured Monetix
  // sender and let Meta validate the live connection.
  const response = await graph(`${assets.senderId}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: recipient.slice(1),
    type: "text",
    text: { body: message, preview_url: false },
  });
  const messageId = response.body.messages?.[0]?.id;
  const errorCode = Number.isSafeInteger(response.body.error?.code) ? response.body.error.code as number : null;
  return { accepted: response.ok && typeof messageId === "string", status: response.ok ? 200 : response.status, errorCode };
}

export async function sendMonetixWhatsAppPdf(
  phone: string,
  pdf: Uint8Array,
  filename: string,
  caption: string,
): Promise<{ accepted: boolean; status: number | null; errorCode?: number | null; providerMessageId?: string }> {
  const recipient = canonicalWhatsAppPhone(phone);
  const assets = monetixWhatsAppAssets();
  const accessToken = process.env.MONETIX_WHATSAPP_ACCESS_TOKEN?.trim();
  if (!recipient || !/^\d{5,40}$/.test(assets.senderId) || !accessToken ||
    pdf.byteLength < 8 || pdf.byteLength > 20 * 1024 * 1024 ||
    !/^BEPAY-POCHI-[A-Za-z0-9_-]{1,80}\.pdf$/i.test(filename)) {
    return { accepted: false, status: null };
  }
  let media: Record<string, any>;
  try {
    const form = new FormData();
    form.set("messaging_product", "whatsapp");
    form.set("type", "application/pdf");
    form.set("file", new Blob([Uint8Array.from(pdf)], { type: "application/pdf" }), filename);
    const response = await fetch(`https://graph.facebook.com/v26.0/${assets.senderId}/media`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
      signal: AbortSignal.timeout(25_000),
    });
    media = await response.json() as Record<string, any>;
    if (!response.ok || typeof media.id !== "string") {
      return {
        accepted: false, status: response.status,
        errorCode: Number.isSafeInteger(media.error?.code) ? media.error.code as number : null,
      };
    }
  } catch {
    return { accepted: false, status: 503 };
  }
  const response = await graph(`${assets.senderId}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: recipient.slice(1),
    type: "document",
    document: { id: media.id, filename, caption: caption.trim().slice(0, 900) },
  });
  const messageId = response.body.messages?.[0]?.id;
  const errorCode = Number.isSafeInteger(response.body.error?.code) ? response.body.error.code as number : null;
  return {
    accepted: response.ok && typeof messageId === "string",
    status: response.ok ? 200 : response.status,
    errorCode,
    ...(typeof messageId === "string" ? { providerMessageId: messageId } : {}),
  };
}
