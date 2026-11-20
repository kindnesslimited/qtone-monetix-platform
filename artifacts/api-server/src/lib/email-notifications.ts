import { ReplitConnectors } from "@replit/connectors-sdk";
import type { PlatformMarket } from "./platform-market";
import { buildBrandedEmail, buildSignInCodeBody, emailBrand } from "./branded-email";

function firstAdminEmail(): string {
  const configured = process.env.MONETIX_ADMIN_EMAILS
    ?.split(",")
    .map((email) => email.trim())
    .find(Boolean);
  return configured || "bepayapp@gmail.com";
}

let senderCache: { address: string; expiresAt: number } | undefined;
async function connectedSender(): Promise<string> {
  if (senderCache && senderCache.expiresAt > Date.now()) return senderCache.address;
  const response = await new ReplitConnectors().proxy("google-mail", "/gmail/v1/users/me/profile", { method: "GET" });
  if (!response.ok) throw new Error("The connected email sender could not be verified.");
  const profile = await response.json() as { emailAddress?: string };
  if (!profile.emailAddress || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(profile.emailAddress)) {
    throw new Error("The connected email sender is invalid.");
  }
  senderCache = { address: profile.emailAddress, expiresAt: Date.now() + 5 * 60_000 };
  return profile.emailAddress;
}

async function sendEmail(market: PlatformMarket, recipient: string, subject: string, body: string): Promise<void> {
  const raw = buildBrandedEmail(market, await connectedSender(), recipient, subject, body);
  const response = await new ReplitConnectors().proxy(
    "google-mail",
    "/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      body: { raw },
    },
  );
  if (!response.ok) {
    throw new Error(`Gmail notification failed with status ${response.status}.`);
  }
}

export async function notifyMonetixAdmin(subject: string, body: string): Promise<void> {
  return sendEmail("monetix", firstAdminEmail(), subject, body);
}

export async function sendQtoneAdminAnnouncement(
  recipient: string,
  subject: string,
  body: string,
  market: PlatformMarket = "qtone",
): Promise<void> {
  return sendEmail(
    market,
    recipient,
    `${emailBrand(market)}: ${subject}`,
    `${body.trim()}\n\n— ${emailBrand(market)}`,
  );
}

export async function notifyQtoneAdminCashout(subject: string, body: string): Promise<void> {
  return sendEmail(
    "qtone",
    firstAdminEmail(),
    `QTONE: ${subject}`,
    `${body.trim()}\n\nReview and confirm creator cash-outs:\nhttps://qtone.info/admin?section=earnings#cashouts\n\nSign in as an administrator, select the requests and confirm the batch total. Opening this link does not send a payment. The commission account owner must approve the Mobile Money debit on their phone.\n\n— QTONE`,
  );
}

export async function notifyRadioOwner(
  recipient: string,
  stationName: string,
  status: "pending" | "approved" | "rejected" | "suspended",
  stationSlug: string | null,
): Promise<void> {
  const decision = status === "approved" ? "approved"
    : status === "rejected" ? "not approved at this time"
      : status === "suspended" ? "temporarily suspended"
        : "returned to review";
  const detail = status === "approved"
    ? stationSlug
      ? "Sign in with the same verified email address you used in your application. Your owner workspace will show reports for the linked station. Stream setup and live availability must be confirmed separately."
      : "Sign in with the same verified email address you used in your application. Monetix still needs to link your station profile before a collection report can appear. Stream setup is handled separately."
    : status === "rejected"
      ? "If you think this decision was made in error, reply to this email to contact Monetix."
      : status === "suspended"
        ? "Please contact Monetix if you need clarification or believe this is an error."
        : "Monetix will contact you again after the review is complete.";
  return sendEmail(
    "monetix",
    recipient,
    `Monetix application update: ${stationName}`,
    [
      `Your radio-owner application for ${stationName} has been ${decision}.`,
      "",
      detail,
      "",
      "Thank you,",
      "Monetix",
    ].join("\n"),
  );
}

export async function sendListenerAccessRecoveryCode(recipient: string, code: string): Promise<void> {
  return sendEmail(
    "monetix",
    recipient,
    "Your Monetix email verification code",
    [
      `Your Monetix verification code is ${code}.`,
      "",
      "Enter this six-digit code on the Monetix access recovery form within 10 minutes.",
      "This verifies your email only; it is not your listening access code.",
      "If you did not request this email, you can ignore it.",
    ].join("\n"),
  );
}

export async function sendQtoneEmailOtp(
  recipient: string,
  code: string,
  market: PlatformMarket = "qtone",
  customCopy?: { subject: string; message: string },
): Promise<void> {
  const brand = emailBrand(market);
  return sendEmail(
    market,
    recipient,
    customCopy?.subject ?? `Your ${brand} sign-in code`,
    customCopy?.message ?? buildSignInCodeBody(brand, code),
  );
}

export async function sendQtoneProfileChangeOtp(recipient: string, code: string, market: PlatformMarket = "qtone"): Promise<void> {
  const brand = emailBrand(market);
  return sendEmail(
    market,
    recipient,
    `Confirm your ${brand} profile change`,
    [
      `Your ${brand} profile confirmation code is ${code}.`,
      "",
      "Enter this code within 10 minutes to submit your profile changes for administrator review.",
      "Your changes will not appear publicly until an administrator approves them.",
      `If you did not request this change, ignore this email and contact ${brand} support.`,
    ].join("\n"),
  );
}
