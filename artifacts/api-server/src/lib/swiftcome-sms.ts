import { gsmSmsLength } from "./qtone-utility-receipts";
import { submitSmsHttp, type SmsSender, type SmsSubmission } from "./sms-http";

export function swiftcomeSmsEndpoint(baseUrl: string | undefined): string | null {
  if (!baseUrl?.trim()) return null;
  try {
    const url = new URL(baseUrl.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    const base = url.toString().replace(/\/+$/, "");
    return base.endsWith("/api/v1/send_sms") ? base : `${base}/api/v1/send_sms`;
  } catch { return null; }
}

export function swiftcomeConfiguration() {
  const endpoint = swiftcomeSmsEndpoint(process.env.QTONE_SWIFTCOME_BASE_URL);
  const hasKey = !!process.env.QTONE_SWIFTCOME_API_KEY?.trim();
  return {
    ready: !!endpoint && hasKey, httpApproved: false,
    message: !endpoint ? "Set QTONE_SWIFTCOME_BASE_URL to Swiftcome's verified HTTPS base URL."
      : !hasKey ? "Save the Swiftcome API credential in QTONE_SWIFTCOME_API_KEY."
      : "BEPAY uses Swiftcome over HTTPS. SMS delivery and inbound messages are not independently verified.",
  };
}

export async function submitSwiftcomeSms(
  input: { senderId: SmsSender; recipient: string; message: string },
  config: { baseUrl: string; apiKey: string },
  fetcher: typeof fetch = fetch,
): Promise<SmsSubmission> {
  const endpoint = swiftcomeSmsEndpoint(config.baseUrl);
  const length = gsmSmsLength(input.message);
  if (!endpoint || !config.apiKey.trim() || input.senderId !== "BEPAY" ||
    !/^2507[2389]\d{7}$/.test(input.recipient) || length === null || length < 1 || length > 160) {
    throw new Error("Invalid or unconfigured Swiftcome SMS request.");
  }
  return submitSmsHttp(endpoint, {
    headers: { "x-api-key": config.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ sender_id: "bepay", phone: input.recipient, message: input.message }),
  }, fetcher);
}
