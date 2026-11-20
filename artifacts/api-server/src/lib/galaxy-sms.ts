import { gsmSmsLength } from "./qtone-utility-receipts";
import { submitSmsHttp, type SmsSender, type SmsSubmission } from "./sms-http";

export const GALAXY_SMS_ENDPOINT = "http://apigw.galaxygroup.biz:20108/EntryPoint/RequestsHandler";
export function galaxyConfiguration() {
  const domain = process.env.QTONE_GALAXY_SMS_DOMAIN?.trim();
  const contractId = process.env.QTONE_GALAXY_SMS_CONTRACT_ID?.trim();
  const httpApproved = process.env.QTONE_SMS_HTTP_APPROVED === "true";
  return {
    ready: !!domain && !!contractId && httpApproved, httpApproved,
    message: !domain ? "Save the Galaxy SMS domain credential in QTONE_GALAXY_SMS_DOMAIN."
      : !contractId ? "The Galaxy SMS contract ID is missing."
      : !httpApproved ? "The unencrypted HTTP transport has not been approved."
      : "Galaxy receipt SMS is configured. HTTP is unencrypted; delivery reports and inbound SMS are unavailable.",
  };
}

export async function submitGalaxySms(
  input: { senderId: SmsSender; recipient: string; message: string },
  config: { domain: string; contractId: string; httpApproved: boolean },
  fetcher: typeof fetch = fetch,
): Promise<SmsSubmission> {
  const length = gsmSmsLength(input.message);
  if (!config.httpApproved || !config.domain.trim() || !config.contractId.trim() ||
    input.senderId !== "IZERE" || !/^2507[2389]\d{7}$/.test(input.recipient) ||
    length === null || length < 1 || length > 160) {
    throw new Error("Invalid or unapproved SMS request.");
  }
  return submitSmsHttp(GALAXY_SMS_ENDPOINT, {
      headers: { CMD: "SEND_SMS", domain: config.domain, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: input.message, src: input.senderId, dest: input.recipient,
        wait: 0, contractId: config.contractId,
      }),
    }, fetcher);
}
