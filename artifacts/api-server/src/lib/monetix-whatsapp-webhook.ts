import type { RequestHandler } from "express";
import { createHmac } from "node:crypto";
import { monetixWhatsAppAssets } from "./monetix-whatsapp-cloud";
import { verifyInstagramHubToken, verifyInstagramWebhookSignature } from "./qtone-instagram-webhook";
import { parseWhatsAppWebhookSummary } from "./qtone-whatsapp-webhook";

export function monetixWebhookVerifyToken(env: Record<string, string | undefined> = process.env): string {
  const explicit = env.MONETIX_WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
  if (explicit) return explicit;
  const secret = env.MONETIX_WHATSAPP_APP_SECRET?.trim();
  // A domain-separated derived token lets the setup script configure Meta
  // server-to-server, without exposing/copying credentials in chat or source.
  return secret ? createHmac("sha256", secret).update("monetix-whatsapp-webhook-verification:v1").digest("hex") : "";
}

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

export const receiveMonetixWhatsAppWebhook: RequestHandler = (req, res): void => {
  res.setHeader("Cache-Control", "no-store");
  const rawBody = Buffer.isBuffer(req.body) ? req.body : null;
  const secret = process.env.MONETIX_WHATSAPP_APP_SECRET?.trim();
  if (!rawBody) { res.status(400).json({ error: "Expected a raw JSON body." }); return; }
  if (!secret) { res.status(503).json({ error: "Monetix signature verification is not configured." }); return; }
  if (!verifyInstagramWebhookSignature(rawBody, req.get("x-hub-signature-256"), secret)) {
    res.status(401).json({ error: "Invalid webhook signature." }); return;
  }
  const assets = monetixWhatsAppAssets();
  const summary = parseMonetixWhatsAppSummary(rawBody, assets.wabaId, assets.senderId);
  if (!summary) { res.status(400).json({ error: "Unexpected Monetix WhatsApp event." }); return; }
  req.log.info(summary, "Accepted verified Monetix WhatsApp event");
  res.status(200).json({ received: true });
};
