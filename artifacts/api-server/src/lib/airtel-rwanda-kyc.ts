// Name enquiry only. This module cannot initiate collections or disbursements.
const BASE = "https://openapi.airtel.co.rw";
const EGRESS_GATEWAY_URL = process.env.AIRTEL_EGRESS_GATEWAY_URL ||
  "https://185.198.244.241:8443/verify";
export const AIRTEL_NAME_SOURCE = "airtel_rw_user_enquiry_via_fixed_egress";
const V2_UNAVAILABLE_TTL_MS = 10 * 60 * 1000;
let v2UnavailableUntil = 0;
export type AirtelRecipient = { phoneNumber: string; registeredName: string };

export function normalizeAirtelRwandaPhone(value: string): string | null {
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  const national = digits.startsWith("250") ? digits.slice(3)
    : digits.startsWith("0") ? digits.slice(1) : digits;
  return /^7[23]\d{7}$/.test(national) ? `250${national}` : null;
}

export function isAirtelPhoneService(verticalId: string, phone: string): boolean {
  return ["airtime", "ers"].includes(verticalId) && normalizeAirtelRwandaPhone(phone) !== null;
}

// Explicitly project only the name and expected phone; never retain a KYC payload.
export function parseAirtelRecipient(body: unknown, phone: string): AirtelRecipient {
  const value = body as { status?: { success?: boolean }; data?: {
    first_name?: unknown; last_name?: unknown; msisdn?: unknown;
  } } | null;
  const expected = normalizeAirtelRwandaPhone(phone);
  if (!expected || value?.status?.success !== true) throw new Error("Airtel name lookup unsuccessful");
  const returned = value.data?.msisdn;
  if (typeof returned === "string" && !returned.includes("*") &&
      normalizeAirtelRwandaPhone(returned) !== expected) throw new Error("Airtel recipient mismatch");
  const registeredName = [value.data?.first_name, value.data?.last_name]
    .filter((part): part is string => typeof part === "string")
    .join(" ").normalize("NFKC").replace(/[\u0000-\u001f\u007f]/g, "").trim().replace(/\s+/g, " ");
  if (!registeredName || registeredName.length > 200) throw new Error("Airtel name unavailable");
  return { phoneNumber: expected, registeredName };
}

let cached: { token: string; expiresAt: number } | null = null;
let refreshing: Promise<string> | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const client_id = process.env.AIRTEL_RW_CLIENT_ID;
    const client_secret = process.env.AIRTEL_RW_CLIENT_SECRET;
    if (!client_id || !client_secret) throw new Error("Airtel name lookup not configured");
    const response = await fetch(`${BASE}/auth/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "*/*" },
      body: JSON.stringify({ client_id, client_secret, grant_type: "client_credentials" }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json() as { access_token?: unknown; expires_in?: unknown };
    const expiry = Number(body.expires_in);
    if (!response.ok || typeof body.access_token !== "string" || !body.access_token ||
        !Number.isFinite(expiry) || expiry <= 0) throw new Error("Airtel authentication unavailable");
    cached = { token: body.access_token, expiresAt: Date.now() + Math.max(0, expiry - 20) * 1000 };
    return cached.token;
  })();
  try { return await refreshing; } finally { refreshing = null; }
}

export async function getAirtelRecipient(phone: string): Promise<AirtelRecipient> {
  const normalized = normalizeAirtelRwandaPhone(phone);
  if (!normalized) throw new Error("Invalid Rwanda Airtel number");
  const gatewayToken = process.env.AIRTEL_EGRESS_GATEWAY_TOKEN;
  if (!gatewayToken) throw new Error("Airtel name lookup gateway not configured");
  const token = await accessToken();
  const versions = Date.now() < v2UnavailableUntil ? ["v1"] : ["v2", "v1"];
  for (const apiVersion of versions) {
    const response = await fetch(EGRESS_GATEWAY_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${gatewayToken}`,
        "X-Airtel-Access-Token": token,
      },
      body: JSON.stringify({ msisdn: normalized.slice(3), api_version: apiVersion }),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return parseAirtelRecipient(await response.json(), normalized);
    let errorBody: { status?: { status_code?: unknown } } | null = null;
    try { errorBody = await response.json() as { status?: { status_code?: unknown } }; } catch {}
    if (apiVersion === "v2" && errorBody?.status?.status_code === "ROUTER007") {
      v2UnavailableUntil = Date.now() + V2_UNAVAILABLE_TTL_MS;
      continue;
    }
    throw new Error("Airtel name lookup unavailable");
  }
  throw new Error("Airtel name lookup unavailable");
}
