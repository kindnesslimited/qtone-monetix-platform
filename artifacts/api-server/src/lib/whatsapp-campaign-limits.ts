/** Stop a campaign on sender/account-wide failures, not ordinary recipient errors. */
export function whatsappCampaignBlockReason(code: number | undefined, httpStatus: number): string | undefined {
  if (httpStatus === 429 || [130429, 131048, 131056, 80007].includes(code ?? -1)) {
    return "WhatsApp sending limit reached. Sending is paused; review Meta's limits before resuming.";
  }
  if ([10, 190, 200, 131030, 131031, 131042, 133010].includes(code ?? -1) || httpStatus === 401 || httpStatus === 403) {
    return "WhatsApp app, sender, account or billing authorization is blocked. Resolve the Meta restriction before resuming.";
  }
  if ([132001, 132015, 132016].includes(code ?? -1)) {
    return "WhatsApp template is unavailable or restricted. Review its approval before resuming.";
  }
  return undefined;
}
