export type SmsSender = "IZERE" | "BEPAY";
export type SmsProvider = "galaxy" | "swiftcome";
export type SmsSubmission = {
  status: "submitted" | "failed" | "unknown"; httpStatus: number | null; failureCode: string | null;
};

/** One bounded attempt; neither HTTP success nor a provider response proves delivery. */
export async function submitSmsHttp(url: string, init: RequestInit, fetcher: typeof fetch = fetch): Promise<SmsSubmission> {
  try {
    const response = await fetcher(url, {
      ...init, method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
    });
    let body = "";
    if (response.body) {
      const reader = response.body.getReader();
      try {
        let bytes = 0;
        const chunks: Uint8Array[] = [];
        while (true) {
          const next = await reader.read();
          if (next.done) break;
          bytes += next.value.byteLength;
          if (bytes > 8192) break;
          chunks.push(next.value);
        }
        if (bytes <= 8192) body = Buffer.concat(chunks).toString("utf8");
      } finally { await reader.cancel().catch(() => undefined); }
    }
    let rejected = false;
    try {
      const data = JSON.parse(body);
      rejected = data?.success === false || data?.error === true ||
        (typeof data?.status === "string" && ["failed", "error", "rejected"].includes(data.status.toLowerCase()));
    } catch { /* No documented delivery evidence. Never log a response that may echo credentials. */ }
    if (rejected || [400, 401, 403, 404, 406, 415, 422, 429].includes(response.status)) {
      return { status: "failed", httpStatus: response.status, failureCode: rejected ? "GATEWAY_REJECTED" : `HTTP_${response.status}` };
    }
    if (response.ok) return { status: "submitted", httpStatus: response.status, failureCode: null };
    return { status: "unknown", httpStatus: response.status, failureCode: "GATEWAY_OUTCOME_UNKNOWN" };
  } catch {
    return { status: "unknown", httpStatus: null, failureCode: "NETWORK_OUTCOME_UNKNOWN" };
  }
}
