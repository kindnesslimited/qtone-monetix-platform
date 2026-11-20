import { galaxyConfiguration, submitGalaxySms } from "./galaxy-sms";
import { swiftcomeConfiguration, submitSwiftcomeSms } from "./swiftcome-sms";
import type { SmsProvider, SmsSender } from "./sms-http";

export function providerForSmsSender(senderId: SmsSender): SmsProvider {
  return senderId === "BEPAY" ? "swiftcome" : "galaxy";
}

export function smsConfigurationFor(senderId: SmsSender, provider = providerForSmsSender(senderId)) {
  if (provider !== providerForSmsSender(senderId)) {
    return {
      ready: false, httpApproved: false,
      message: "This earlier request used a legacy sender/provider combination. Contact support; do not resend through another provider.",
    };
  }
  return provider === "swiftcome" ? swiftcomeConfiguration() : galaxyConfiguration();
}

export async function submitQtoneSms(
  input: { senderId: SmsSender; provider: SmsProvider; recipient: string; message: string },
  fetcher: typeof fetch = fetch,
) {
  const config = smsConfigurationFor(input.senderId, input.provider);
  if (!config.ready) throw new Error("SMS_PROVIDER_NOT_CONFIGURED");
  // No automatic cross-provider fallback: one request may already have sent.
  return input.provider === "swiftcome"
    ? submitSwiftcomeSms(input, { baseUrl: process.env.QTONE_SWIFTCOME_BASE_URL!, apiKey: process.env.QTONE_SWIFTCOME_API_KEY! }, fetcher)
    : submitGalaxySms(input, {
      domain: process.env.QTONE_GALAXY_SMS_DOMAIN!, contractId: process.env.QTONE_GALAXY_SMS_CONTRACT_ID!,
      httpApproved: config.httpApproved,
    }, fetcher);
}
