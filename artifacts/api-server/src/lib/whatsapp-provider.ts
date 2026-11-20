import { ReplitConnectors } from "@replit/connectors-sdk";
import { WHATSAPP_SENDER_PHONE_ID, WHATSAPP_WABA_ID } from "./qtone-whatsapp-config";
import { OTP_TEMPLATE_NAME, otpTemplateApproved, providerFailureReason, providerPhone } from "./whatsapp-provider-state";
import type { MonetixWhatsAppProviderState } from "@workspace/api-zod";

const version = "/v26.0";
type GraphResult = { ok: boolean; status: number; body: Record<string, any> };
let cache: { expiresAt: number; value: MonetixWhatsAppProviderState } | undefined;
let pending: Promise<MonetixWhatsAppProviderState> | undefined;

async function read(path: string): Promise<GraphResult> {
  try {
    const response = await new ReplitConnectors().proxy("whatsapp-business", `${version}${path}`, { method: "GET" });
    return { ok: response.ok, status: response.status, body: await response.json() as Record<string, any> };
  } catch {
    return { ok: false, status: 503, body: {} };
  }
}

async function inventory(): Promise<GraphResult> {
  let after: string | undefined;
  const data: Record<string, unknown>[] = [];
  for (let page = 0; page < 20; page++) {
    const response = await read(`/${WHATSAPP_WABA_ID}/phone_numbers?fields=id,display_phone_number,verified_name,name_status,status,code_verification_status,quality_rating&limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`);
    if (!response.ok || !Array.isArray(response.body.data)) return { ...response, ok: false };
    data.push(...response.body.data);
    if (!response.body.paging?.next) return { ok: true, status: 200, body: { data } };
    const next = response.body.paging?.cursors?.after;
    if (typeof next !== "string" || next === after) break;
    after = next;
  }
  return { ok: false, status: 503, body: {} };
}

async function check(): Promise<MonetixWhatsAppProviderState> {
  const [numbers, sender, templates] = await Promise.all([
    inventory(),
    read(`/${WHATSAPP_SENDER_PHONE_ID}?fields=id,status`),
    read(`/${WHATSAPP_WABA_ID}/message_templates?name=${OTP_TEMPLATE_NAME}&fields=name,status,category,language`),
  ]);
  const failures = [numbers, sender, templates].filter(result => !result.ok);
  const authFailure = failures.find(result => result.status === 401 || result.status === 403 || result.body.error?.code === 190);
  const firstFailure = authFailure ?? failures[0];
  const senderConnected = sender.ok && sender.body.status === "CONNECTED";
  const otpAvailable = senderConnected && templates.ok && otpTemplateApproved(templates.body.data);
  const errorCode = typeof firstFailure?.body.error?.code === "number" ? firstFailure.body.error.code : null;
  const reason = firstFailure ? providerFailureReason(firstFailure.status, errorCode ?? undefined)
    : !senderConnected ? "The platform OTP sender is not connected in Meta."
    : !otpAvailable ? "The approved authentication template is unavailable in the configured language."
    : null;
  return {
    checkedAt: new Date(),
    available: numbers.ok,
    authorizationReady: !authFailure && failures.length === 0,
    otpAvailable,
    senderConnected,
    inventoryComplete: numbers.ok,
    reason,
    errorCode,
    phoneNumbers: numbers.ok ? numbers.body.data.map((item: Record<string, unknown>) => providerPhone(item, WHATSAPP_SENDER_PHONE_ID)) : [],
  };
}

export async function readWhatsAppProvider(force = false): Promise<MonetixWhatsAppProviderState> {
  if (!force && cache && cache.expiresAt > Date.now()) return cache.value;
  if (!pending) {
    pending = check().then(value => {
      cache = { value, expiresAt: Date.now() + 30_000 };
      return value;
    }).finally(() => { pending = undefined; });
  }
  return pending;
}
