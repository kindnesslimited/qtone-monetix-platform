import { gsmSmsLength } from "./qtone-utility-receipts";

export function buildQtoneReceiptLink(input: {
  origin: string;
  appPath: string;
  orderId: string;
  token: string;
}): string | null {
  if (!/^[0-9a-f-]{36}$/i.test(input.orderId) ||
    !/^[A-Za-z0-9_-]{40,60}$/.test(input.token) ||
    !/^\/(?:qtone\/)?utilities\/?$/.test(input.appPath)) return null;
  try {
    const origin = new URL(input.origin);
    if (origin.protocol !== "https:" || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) return null;
    const url = new URL(input.appPath, origin);
    url.searchParams.set("orderId", input.orderId);
    // Bearer secret stays in the fragment: browsers do not send it in HTTP requests or referrers.
    url.hash = `receiptToken=${input.token}`;
    return url.toString();
  } catch { return null; }
}

export function buildCompactQtoneReceiptLink(input: Parameters<typeof buildQtoneReceiptLink>[0]): string | null {
  if (!buildQtoneReceiptLink(input)) return null;
  const id = Buffer.from(input.orderId.replaceAll("-", ""), "hex").toString("base64url");
  const prefix = input.appPath.startsWith("/qtone/") ? "/qtone" : "";
  const url = new URL(`${prefix}/r/${id}`, input.origin);
  url.hash = input.token; // Still a 256-bit bearer secret, never sent in URLs to the server.
  return url.toString();
}

export function qtoneReceiptLinkSms(link: string, electricity?: {
  amount: number; voucher: string | null;
}, brand: "QTONE" | "MONETIX" = "QTONE"): { smsMessage: string; smsCharacters: number } | null {
  if (electricity && !electricity.voucher?.trim()) return null;
  let smsMessage = electricity
    ? `${brand} Power ${electricity.amount}RWF Token:${electricity.voucher} ${link}`
    : `${brand} receipt: ${link}`;
  const limit = electricity ? 150 : 160;
  if (electricity && (gsmSmsLength(smsMessage) ?? Infinity) > limit) {
    // Long development/custom domains cannot always fit a link and a full token.
    // Preserve the token; never link a development purchase to a different database.
    smsMessage = `${brand} Power ${electricity.amount}RWF Token:${electricity.voucher} PDF: Utilities > My purchases.`;
  }
  const smsCharacters = gsmSmsLength(smsMessage);
  return smsCharacters !== null && smsCharacters <= limit && [...smsMessage].length <= limit ? { smsMessage, smsCharacters } : null;
}
