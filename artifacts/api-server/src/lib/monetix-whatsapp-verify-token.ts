import { createHmac } from "node:crypto";

export function monetixWebhookVerifyToken(env: Record<string, string | undefined> = process.env): string {
  const explicit = env.MONETIX_WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
  if (explicit) return explicit;
  const secret = env.MONETIX_WHATSAPP_APP_SECRET?.trim();
  return secret ? createHmac("sha256", secret).update("monetix-whatsapp-webhook-verification:v1").digest("hex") : "";
}
