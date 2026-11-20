import { monetixWhatsAppAssets, readMonetixWhatsAppProvider, submitMonetixWhatsAppOtp } from "./monetix-whatsapp-cloud";

export const QTONE_WHATSAPP_OTP_TEMPLATE = monetixWhatsAppAssets().templateName;

export async function checkWhatsappOtpTemplate() {
  const health = await readMonetixWhatsAppProvider(true);
  if (!health.otpAvailable) throw new Error(health.reason ?? "The approved WhatsApp OTP template is unavailable. Use SMS.");
  return { status: "APPROVED", name: monetixWhatsAppAssets().templateName };
}

export async function whatsappOtpHealth(): Promise<{ available: boolean; reason: string | null }> {
  const health = await readMonetixWhatsAppProvider();
  return { available: health.otpAvailable, reason: health.otpAvailable ? null : health.reason };
}

export async function submitWhatsappOtp(phone: string, code: string) {
  if (!/^\+?[1-9]\d{7,14}$/.test(phone) || !/^\d{6}$/.test(code)) return false;
  if (!(await whatsappOtpHealth()).available) return false;
  try {
    // Acceptance is not delivery. The challenge remains unverified until the user enters their code.
    return (await submitMonetixWhatsAppOtp(phone, code)).accepted;
  } catch {
    return false;
  }
}
