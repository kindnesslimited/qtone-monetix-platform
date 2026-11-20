import type { PlatformMarket } from "./platform-market";

export function emailBrand(market: PlatformMarket): "QTONE" | "MONETIX" {
  return market === "qtone" ? "QTONE" : "MONETIX";
}

export function buildSignInCodeBody(brand: "QTONE" | "MONETIX", code: string): string {
  if (!/^\d{6}$/.test(code)) {
    throw new Error("A sign-in code must contain exactly six digits.");
  }
  return [
    `${brand} sign-in code`,
    "",
    code,
    "",
    `Copy and paste this code into the ${brand} sign-in page. It expires 10 minutes after you request it.`,
    `${brand} staff will never ask you to share this code.`,
    "If you did not request this code, you can ignore this email.",
  ].join("\n");
}

export function buildBrandedEmail(
  market: PlatformMarket, sender: string, recipient: string, subject: string, body: string,
): string {
  for (const address of [sender, recipient]) {
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) {
      throw new Error("Email address is invalid.");
    }
  }
  const encodedBody = Buffer.from(body, "utf8").toString("base64")
    .replace(/.{1,76}/g, line => `${line}\r\n`).trimEnd();
  return Buffer.from([
    `From: ${emailBrand(market)} <${sender}>`,
    `To: ${recipient}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject.replace(/[\r\n]/g, " ").slice(0, 180), "utf8").toString("base64")}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encodedBody,
  ].join("\r\n"), "utf8").toString("base64url");
}
