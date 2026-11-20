import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import type { MonetixWhatsAppRequestStatus } from "@workspace/db";

export const MONETIX_WHATSAPP_REVIEW_STATUSES = [
  "pending_admin_review",
  "approved",
  "registration_in_progress",
  "awaiting_verification",
  "pending_meta_approval",
  "rejected",
] as const;

const transitions: Record<MonetixWhatsAppRequestStatus, readonly MonetixWhatsAppRequestStatus[]> = {
  request_submitted: ["pending_admin_review", "approved", "rejected"],
  pending_admin_review: ["approved", "rejected"],
  approved: ["registration_in_progress", "rejected"],
  registration_in_progress: ["awaiting_verification", "pending_meta_approval", "rejected"],
  awaiting_verification: ["registration_in_progress", "pending_meta_approval", "rejected"],
  pending_meta_approval: ["registration_in_progress", "rejected"],
  active: [],
  rejected: [],
  suspended: [],
  disconnected: [],
};

function configuredSecret(value = process.env.SESSION_SECRET) {
  if (!value || value.length < 32) throw new Error("Monetix WhatsApp request protection is unavailable.");
  return value;
}

export function normalizeMonetixWhatsAppPhone(value: string): string {
  const compact = value.trim().replace(/[()\s.-]/g, "");
  const normalized = compact.startsWith("00") ? `+${compact.slice(2)}` : compact;
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw new RangeError("Enter a valid international phone number, including its country code.");
  }
  return normalized;
}

function encryptionKey(secret: string) {
  return createHash("sha256").update(`monetix-whatsapp-number-encryption:v1:${secret}`).digest();
}

function digestKey(secret: string) {
  return createHash("sha256").update(`monetix-whatsapp-number-digest:v1:${secret}`).digest();
}

export function protectMonetixWhatsAppPhone(phone: string, secret?: string) {
  const configured = configuredSecret(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(configured), iv);
  const encrypted = Buffer.concat([cipher.update(phone, "utf8"), cipher.final()]);
  return {
    ciphertext: ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join("."),
    hash: createHmac("sha256", digestKey(configured)).update(phone).digest("hex"),
  };
}

export function revealMonetixWhatsAppPhone(ciphertext: string, secret?: string): string {
  const configured = configuredSecret(secret);
  const [version, ivPart, tagPart, encryptedPart] = ciphertext.split(".");
  if (version !== "v1" || !ivPart || !tagPart || !encryptedPart) {
    throw new Error("Stored Monetix WhatsApp number has an unsupported format.");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(configured), Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function canTransitionMonetixWhatsAppRequest(
  from: MonetixWhatsAppRequestStatus,
  to: MonetixWhatsAppRequestStatus,
): boolean {
  return from === to || transitions[from].includes(to);
}

export function canAdminSetMonetixWhatsAppStatus(status: MonetixWhatsAppRequestStatus): boolean {
  return (MONETIX_WHATSAPP_REVIEW_STATUSES as readonly MonetixWhatsAppRequestStatus[]).includes(status);
}
