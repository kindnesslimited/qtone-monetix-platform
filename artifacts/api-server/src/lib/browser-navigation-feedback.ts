/** Safe user-facing errors: never copy Chromium exception text, which can
 * contain private URLs, proxy details or website credentials.
 */
export function browserNavigationFeedback(status?: number, failure = ""): string {
  if (status === 429) return "This website is temporarily limiting access (HTTP 429). Try again later.";
  if (status === 403) return "This website declined access (HTTP 403).";
  if (status && status >= 400) return `This website returned HTTP ${status}. Refresh or try another address.`;
  if (failure.includes("ERR_NAME_NOT_RESOLVED")) return "Website address not found. Check the link.";
  if (/timeout/i.test(failure)) return "This website is taking too long. Refresh or try another address.";
  return "This website did not load. Refresh or try another address.";
}
