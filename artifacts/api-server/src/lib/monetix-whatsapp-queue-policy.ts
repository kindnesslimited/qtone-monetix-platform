export const MONETIX_WHATSAPP_QUEUE_RETRY_MS = 15_000;
export const MONETIX_WHATSAPP_MAX_ATTEMPTS = 5;
export const MONETIX_WHATSAPP_QUEUE_CONCURRENCY = 4;
export const MONETIX_WHATSAPP_PROCESSING_LEASE_MS = 60_000;

export function monetixWhatsAppQueueItemReady(
  item: { status: "pending" | "processing" | "processed" | "failed"; attempts: number; receivedAt: Date; updatedAt: Date },
  now = Date.now(),
): boolean {
  if (item.attempts >= MONETIX_WHATSAPP_MAX_ATTEMPTS) return false;
  if (item.status === "pending") {
    return item.attempts === 0 || item.receivedAt.getTime() <= now - MONETIX_WHATSAPP_QUEUE_RETRY_MS;
  }
  return item.status === "processing"
    && item.updatedAt.getTime() <= now - MONETIX_WHATSAPP_PROCESSING_LEASE_MS;
}
