import { canonicalWhatsAppPhone, type ProviderPhone } from "./whatsapp-provider-state";

export function assignmentBlockReason(requestStatus: string, requestedPhone: string, phone: ProviderPhone | undefined): string | null {
  if (!["approved", "registration_in_progress", "awaiting_verification", "pending_meta_approval"].includes(requestStatus)) {
    return "Approve this request before assigning a number.";
  }
  if (!phone) return "The selected number is not present in the central Meta account.";
  if (!phone.assignable) return phone.unavailableReason ?? "Meta has not confirmed this number as eligible.";
  const requested = canonicalWhatsAppPhone(requestedPhone);
  const actual = canonicalWhatsAppPhone(phone.displayPhoneNumber);
  if (!requested || !actual || requested !== actual) return "The Meta number does not match the number requested by this creator.";
  return null;
}

export function numberStatusBlockReason(current: string, next: string): string | null {
  if (current === "disconnected") return "Disconnected assignments cannot be reopened or reassigned through a status update.";
  if (!["active", "suspended", "disconnected"].includes(next)) return "Choose a valid number access status.";
  return null;
}
