import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_QTONE_PHONE_OTP_TEMPLATE,
  DEFAULT_QTONE_EMAIL_OTP_SUBJECT,
  DEFAULT_QTONE_EMAIL_OTP_TEMPLATE,
  isValidQtoneEmailOtpCopy,
  isValidQtonePhoneOtpTemplate,
  renderQtoneEmailOtpMessage,
  renderQtonePhoneOtpMessage,
} from "./qtone-otp-message.ts";

test("the default OTP text contains the real code and remains one SMS", () => {
  assert.equal(isValidQtonePhoneOtpTemplate(DEFAULT_QTONE_PHONE_OTP_TEMPLATE), true);
  const message = renderQtonePhoneOtpMessage(DEFAULT_QTONE_PHONE_OTP_TEMPLATE, "123456");
  assert.match(message, /123456/);
  assert.doesNotMatch(message, /\{\{code\}\}/);
  assert.ok(message.length <= 160);
});

test("OTP wording must have one code placeholder and keep the anti-sharing warning", () => {
  assert.equal(isValidQtonePhoneOtpTemplate("QTONE code: {{code}}. Do not share this code."), true);
  assert.equal(isValidQtonePhoneOtpTemplate("QTONE code. Do not share this code."), false);
  assert.equal(isValidQtonePhoneOtpTemplate("{{code}} and {{code}}. Do not share."), false);
  assert.equal(isValidQtonePhoneOtpTemplate(`QTONE {{code}} ${"x".repeat(150)} Do not share.`), false);
});

test("rendering rejects malformed templates and non-six-digit values", () => {
  assert.throws(() => renderQtonePhoneOtpMessage(DEFAULT_QTONE_PHONE_OTP_TEMPLATE, "12345"));
  assert.throws(() => renderQtonePhoneOtpMessage("No code. Do not share this code.", "123456"));
});

test("email OTP wording keeps the QTONE brand, one code placeholder, and safety warning", () => {
  assert.equal(isValidQtoneEmailOtpCopy(DEFAULT_QTONE_EMAIL_OTP_SUBJECT, DEFAULT_QTONE_EMAIL_OTP_TEMPLATE), true);
  assert.match(renderQtoneEmailOtpMessage(DEFAULT_QTONE_EMAIL_OTP_TEMPLATE, "654321"), /654321/);
  assert.equal(isValidQtoneEmailOtpCopy("Sign-in code", DEFAULT_QTONE_EMAIL_OTP_TEMPLATE), false);
  assert.equal(isValidQtoneEmailOtpCopy(DEFAULT_QTONE_EMAIL_OTP_SUBJECT, "Code: {{code}}"), false);
});
