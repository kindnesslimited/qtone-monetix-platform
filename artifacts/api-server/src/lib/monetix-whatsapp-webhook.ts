import type { RequestHandler } from "express";
import { monetixWhatsAppAssets } from "./monetix-whatsapp-cloud";
import { monetixWebhookVerifyToken } from "./monetix-whatsapp-verify-token";
export { monetixWebhookVerifyToken } from "./monetix-whatsapp-verify-token";
import { verifyInstagramHubToken, verifyInstagramWebhookSignature } from "./qtone-instagram-webhook";
import { parseWhatsAppWebhookSummary } from "./qtone-whatsapp-webhook";
import {
  enqueueMonetixWhatsAppMessages,
  parseMonetixWhatsAppMessages,
} from "./monetix-utility-channel-service";

export function parseMonetixWhatsAppSummary(rawBody: Buffer, wabaId: string, senderId: string) {
  const summary = parseWhatsAppWebhookSummary(rawBody);
  if (!summary || !/^\d{5,40}$/.test(wabaId) || !/^\d{5,40}$/.test(senderId)) return null;
  const payload = JSON.parse(rawBody.toString("utf8")) as { entry: Array<{ id?: string; changes: Array<{ field?: string; value?: any }> }> };
  if (payload.entry.some(entry => entry.id !== wabaId)) return null;
  const deliveryStatuses: Record<string, number> = {};
  const deliveryErrorCodes: Record<string, number> = {};
  for (const entry of payload.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages" || change.value?.metadata?.phone_number_id !== senderId) continue;
      const statuses = change.value?.statuses;
      if (!Array.isArray(statuses)) continue;
      if (statuses.length > 1000) return null;
      for (const status of statuses) {
        const name = ["sent", "delivered", "read", "failed", "deleted"].includes(status?.status) ? status.status : "other";
        deliveryStatuses[name] = (deliveryStatuses[name] ?? 0) + 1;
        if (!Array.isArray(status?.errors)) continue;
        for (const error of status.errors) {
          if (!Number.isSafeInteger(error?.code)) continue;
          const code = String(error.code);
          deliveryErrorCodes[code] = (deliveryErrorCodes[code] ?? 0) + 1;
        }
      }
    }
  }
  // No phone numbers, message IDs, message bodies or OTPs leave this parser.
  return { ...summary, deliveryStatuses, deliveryErrorCodes };
}

export type MonetixWebhookScope =
  | { kind: "malformed" }
  | { kind: "ignored"; reason: "not_whatsapp" | "other_account"; ignoredEntries: number }
  | { kind: "scoped"; body: Buffer; ignoredEntries: number };

// A Meta app can receive events for every WhatsApp account subscribed to it.
// Signed events for other accounts are acknowledged and dropped so Meta does not
// retry them; only this Monetix account's entries reach the purchase queue.
export function scopeMonetixWhatsAppPayload(rawBody: Buffer, wabaId: string): MonetixWebhookScope {
  let payload: unknown;
  try { payload = JSON.parse(rawBody.toString("utf8")); } catch { return { kind: "malformed" }; }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return { kind: "malformed" };
  const root = payload as { object?: unknown; entry?: unknown };
  if (root.object !== "whatsapp_business_account") return { kind: "ignored", reason: "not_whatsapp", ignoredEntries: 0 };
  if (!Array.isArray(root.entry)) return { kind: "malformed" };
  const own = root.entry.filter(entry => entry && typeof entry === "object" && (entry as { id?: unknown }).id === wabaId);
  const ignoredEntries = root.entry.length - own.length;
  if (own.length === 0) return { kind: "ignored", reason: "other_account", ignoredEntries };
  return { kind: "scoped", body: Buffer.from(JSON.stringify({ ...root, entry: own })), ignoredEntries };
}

export const verifyMonetixWhatsAppWebhook: RequestHandler = (req, res): void => {
  const token = monetixWebhookVerifyToken();
  const supplied = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  res.setHeader("Cache-Control", "no-store");
  if (token.length < 32) {
    res.status(503).type("text/plain").send("Monetix webhook verification is not configured."); return;
  }
  if (req.query["hub.mode"] !== "subscribe" || typeof supplied !== "string"
    || typeof challenge !== "string" || !challenge || challenge.length > 4096
    || !verifyInstagramHubToken(token, supplied)) {
    res.status(403).type("text/plain").send("Webhook verification failed."); return;
  }
  res.status(200).type("text/plain").send(challenge);
};

export const receiveMonetixWhatsAppWebhook: RequestHandler = async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const rawBody = Buffer.isBuffer(req.body) ? req.body : null;
  const secret = process.env.MONETIX_WHATSAPP_APP_SECRET?.trim();
  if (!rawBody) { res.status(400).json({ error: "Expected a raw JSON body." }); return; }
  if (!secret) { res.status(503).json({ error: "Monetix signature verification is not configured." }); return; }
  if (!verifyInstagramWebhookSignature(rawBody, req.get("x-hub-signature-256"), secret)) {
    res.status(401).json({ error: "Invalid webhook signature." }); return;
  }
  const assets = monetixWhatsAppAssets();
  const scope = scopeMonetixWhatsAppPayload(rawBody, assets.wabaId);
  if (scope.kind === "malformed") {
    req.log.warn({ rejection: "malformed_payload" }, "Rejected Monetix WhatsApp event");
    res.status(400).json({ error: "Unexpected Monetix WhatsApp event." }); return;
  }
  if (scope.kind === "ignored") {
    req.log.info({ ignored: scope.reason, ignoredEntries: scope.ignoredEntries }, "Ignored signed WhatsApp event for another account");
    res.status(200).json({ received: true, queuedMessages: 0 }); return;
  }
  const summary = parseMonetixWhatsAppSummary(scope.body, assets.wabaId, assets.senderId);
  if (!summary) {
    req.log.warn({ rejection: "unsupported_structure" }, "Rejected Monetix WhatsApp event");
    res.status(400).json({ error: "Unexpected Monetix WhatsApp event." }); return;
  }
  const inbound = parseMonetixWhatsAppMessages(scope.body, assets.wabaId, assets.senderId);
  if (!inbound) {
    req.log.warn({ rejection: "invalid_message_structure" }, "Rejected Monetix WhatsApp event");
    res.status(400).json({ error: "Invalid Monetix WhatsApp message event." }); return;
  }
  try {
    await enqueueMonetixWhatsAppMessages(inbound.messages);
  } catch (error) {
    req.log.error({ err: error }, "Unable to queue verified Monetix WhatsApp messages");
    res.status(503).json({ error: "WhatsApp messages could not be queued. Meta may retry this event." });
    return;
  }
  req.log.info({
    ...summary,
    queuedMessages: inbound.messages.length,
    observedMessages: inbound.observedMessages,
    ignoredSenderMessages: inbound.ignoredSenderMessages,
    unsupportedTypes: inbound.unsupportedTypes,
    invalidRecipientMessages: inbound.invalidRecipientMessages,
    ignoredEntries: scope.ignoredEntries,
  }, "Accepted verified Monetix WhatsApp event");
  res.status(200).json({ received: true, queuedMessages: inbound.messages.length });
};
