export const OTP_TEMPLATE_NAME = "bbk_login_code";
export const OTP_TEMPLATE_LANGUAGE = "en";

export type ProviderPhone = {
  id: string;
  displayPhoneNumber: string;
  verifiedName: string | null;
  providerStatus: string;
  verificationStatus: string;
  qualityRating: string | null;
  assignable: boolean;
  unavailableReason: string | null;
};

export function canonicalWhatsAppPhone(value: string): string | null {
  const digits = value.replace(/[+\s().-]/g, "");
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

export function providerPhone(value: Record<string, unknown>, centralSenderId: string): ProviderPhone {
  const id = typeof value.id === "string" ? value.id : "";
  const displayPhoneNumber = typeof value.display_phone_number === "string" ? value.display_phone_number : "";
  const verifiedName = typeof value.verified_name === "string" ? value.verified_name : null;
  const providerStatus = typeof value.status === "string" ? value.status : "UNKNOWN";
  const verificationStatus = typeof value.code_verification_status === "string" ? value.code_verification_status : "UNKNOWN";
  const qualityRating = typeof value.quality_rating === "string" ? value.quality_rating : null;
  const unavailableReason = id === centralSenderId ? "Reserved for platform authentication; cannot be assigned to a creator."
    : !/^\d{5,40}$/.test(id) || !canonicalWhatsAppPhone(displayPhoneNumber) ? "Meta returned incomplete number details."
    : providerStatus !== "CONNECTED" ? "Meta has not connected this number."
    : verificationStatus !== "VERIFIED" ? "Meta has not verified ownership of this number."
    : !verifiedName?.trim() || value.name_status !== "APPROVED" ? "Meta display-name approval has not been confirmed."
    : null;
  return { id, displayPhoneNumber, verifiedName, providerStatus, verificationStatus, qualityRating, assignable: !unavailableReason, unavailableReason };
}

export function otpTemplateApproved(data: unknown): boolean {
  if (!Array.isArray(data)) return false;
  return data.some(item => item && typeof item === "object"
    && item.name === OTP_TEMPLATE_NAME && item.status === "APPROVED"
    && item.category === "AUTHENTICATION" && item.language === OTP_TEMPLATE_LANGUAGE);
}

export function providerFailureReason(status: number, code?: number): string {
  if (code === 190 || status === 401) return "The WhatsApp Business credential has expired or is invalid. An administrator must update it in Replit Integrations.";
  if (status === 403 || code === 10 || code === 200) return "Meta has not granted the required WhatsApp account permissions.";
  if (status === 429 || code === 130429) return "Meta is rate limiting this account. Retry later.";
  return "Meta could not confirm the WhatsApp account. Check account access and provider availability.";
}
