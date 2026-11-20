export const DEFAULT_QTONE_PHONE_OTP_TEMPLATE =
  "QTONE code: {{code}}. Expires in 10 minutes. Do not share this code.";
export const DEFAULT_QTONE_EMAIL_OTP_SUBJECT = "Your QTONE sign-in code";
export const DEFAULT_QTONE_EMAIL_OTP_TEMPLATE =
  "Your QTONE sign-in code is {{code}}. It expires in 10 minutes. Do not share it. If you did not request it, ignore this message.";

export function isValidQtonePhoneOtpTemplate(template: string): boolean {
  return (template.match(/\{\{code\}\}/g) ?? []).length === 1 &&
    template.replace("{{code}}", "000000").length <= 160 &&
    template.replace("{{code}}", "000000").length >= 20 &&
    /do not share/i.test(template);
}

export function renderQtonePhoneOtpMessage(template: string, code: string): string {
  if (!/^\d{6}$/.test(code) || !isValidQtonePhoneOtpTemplate(template)) {
    throw new Error("The QTONE phone OTP message template or code is invalid.");
  }
  return template.replace("{{code}}", code);
}

export function isValidQtoneEmailOtpCopy(subject: string, template: string): boolean {
  return subject.trim().length >= 5 && subject.trim().length <= 120 &&
    /qtone/i.test(subject) &&
    (template.match(/\{\{code\}\}/g) ?? []).length === 1 &&
    template.length >= 30 && template.length <= 1000 &&
    /do not share/i.test(template);
}

export function renderQtoneEmailOtpMessage(template: string, code: string): string {
  if (!/^\d{6}$/.test(code) || (template.match(/\{\{code\}\}/g) ?? []).length !== 1 ||
    template.length < 30 || template.length > 1000 || !/do not share/i.test(template)) {
    throw new Error("The QTONE email OTP message template or code is invalid.");
  }
  return template.replace("{{code}}", code);
}
