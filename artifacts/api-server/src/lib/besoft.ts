import type { MobileMoneyConnection, MobileMoneyLaunchPlan, MobileMoneyMethod } from "@workspace/api-zod";

function normalizeMsisdn(value: string): string | null {
  if (!/^\+?[\d\s().-]+$/.test(value)) return null;
  const normalized = value.replace(/\D/g, "");
  return normalized.length >= 10 && normalized.length <= 15 ? normalized : null;
}

function phoneIsValid(country: "RW" | "TZ", value: string): boolean {
  return country === "RW" ? /^2507\d{8}$/.test(value) : /^255[67]\d{8}$/.test(value);
}

const launchBlockers = [
  "The 0% merchant fee is operator-reported and has not been verified against BeSoft's merchant configuration.",
  "Wallet ownership and successful settlement to each payout recipient have not been verified.",
];

/** Approved launch terms for B&B only. Other stations must define their own local price and recipients. */
export function getBeSoftLaunchPlan(
  env: Record<string, string | undefined>,
  methods: MobileMoneyMethod[],
): MobileMoneyLaunchPlan {
  const owner = env.BESOFT_BB_KIGALI_OWNER_MSISDN;
  const monetix = env.BESOFT_MONETIX_PAYOUT_MSISDN;
  const ownerNumber = normalizeMsisdn(owner ?? "");
  const monetixNumber = normalizeMsisdn(monetix ?? "");
  const rwandaFormat = (value: string | null) => !!value && phoneIsValid("RW", value);
  return {
    stationSlug: "bb-kigali-fm", priceRwf: 1000, accessDays: 30,
    reportedProviderFeePercent: 0, providerFeeVerified: false,
    ownerAllocationRwf: 700, monetixAllocationRwf: 300,
    ownerPayoutConfigured: !!owner, monetixPayoutConfigured: !!monetix,
    ownerNumberFormatValid: rwandaFormat(ownerNumber), monetixNumberFormatValid: rwandaFormat(monetixNumber),
    payoutRouteAdvertised: methods.some(method => method.code === "mtn_momo_disbursement" &&
      method.country === "RW" && method.currency === "RWF" && method.direction === "credit"),
    samePayoutWallets: ownerNumber && monetixNumber ? ownerNumber === monetixNumber : null,
    // Explicit operator choice for this station, not a platform-wide owner payout policy.
    sharedWalletApproved: true,
    payoutOwnershipVerified: false,
  };
}

function getLaunchBlockers(plan: MobileMoneyLaunchPlan): string[] {
  const blockers = [...launchBlockers];
  if (!plan.ownerPayoutConfigured) blockers.push("Add the radio owner's payout number through Replit Secrets.");
  else if (!plan.ownerNumberFormatValid) blockers.push("Correct the radio owner's payout number: Rwanda mobile format, country code 250, digits only.");
  if (!plan.monetixPayoutConfigured) blockers.push("Add Monetix's payout number through Replit Secrets.");
  else if (!plan.monetixNumberFormatValid) blockers.push("Correct Monetix's payout number: a verified RWF payout route is required.");
  if (!plan.payoutRouteAdvertised) blockers.push("Verify an advertised MTN Rwanda RWF payout route with BeSoft.");
  if (plan.samePayoutWallets && !plan.sharedWalletApproved) {
    blockers.push("Both shares currently target the same wallet. Confirm the intended recipients before implementing payouts.");
  }
  return blockers;
}

/** Accept documented root/API prefixes and the payment prefix used in the EFM handover. */
export function resolveBeSoftEndpoints(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid BeSoft configuration");
  }
  const path = url.pathname.replace(/\/+$/, "").replace(/\/(debit-credit|debit|transfer|history|status)$/, "");
  const payments = path.endsWith("/api/v1/public/payments") ? path
    : path.endsWith("/api/v1/public") ? `${path}/payments`
      : path.endsWith("/api/v1") ? `${path}/public/payments`
        : path === "" ? "/api/v1/public/payments" : null;
  if (!payments) throw new Error("Invalid BeSoft configuration");
  return {
    providers: new URL(`${payments.replace(/\/payments$/, "")}/providers`, url.origin),
    history: new URL(`${payments}/history?page=1&page_size=1`, url.origin),
    debit: new URL(`${payments}/debit`, url.origin),
    debitCredit: new URL(`${payments}/debit-credit`, url.origin),
    transactionStatus: (transactionId: string) =>
      new URL(`${payments}/${encodeURIComponent(transactionId)}/status`, url.origin),
    transactionDetails: (transactionId: string) =>
      new URL(`${payments}/${encodeURIComponent(transactionId)}`, url.origin),
  };
}

type ProviderRecord = Record<string, unknown>;
function record(value: unknown): value is ProviderRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function string(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 150;
}

function parseMethods(body: unknown): MobileMoneyMethod[] {
  if (!record(body) || !Array.isArray(body.data)) throw new Error("Invalid provider catalogue");
  const methods: MobileMoneyMethod[] = [];
  for (const provider of body.data) {
    if (!record(provider) || provider.type !== "mobile_money" ||
      !string(provider.name) || !Array.isArray(provider.payment_methods)) continue;
    for (const method of provider.payment_methods) {
      if (!record(method) || !string(method.code) || !string(method.name) || !Array.isArray(method.routing)) continue;
      for (const route of method.routing) {
        if (!record(route) || typeof route.country !== "string" || !/^[A-Z]{2}$/.test(route.country) ||
          typeof route.currency !== "string" || !/^[A-Z]{3}$/.test(route.currency) ||
          (route.transaction_type !== "debit" && route.transaction_type !== "credit")) continue;
        methods.push({
          provider: provider.name, code: method.code, name: method.name,
          country: route.country, currency: route.currency, direction: route.transaction_type,
        });
      }
    }
  }
  return methods;
}

/** Read-only verification only. Never submits payments, changes merchant settings or returns transaction data. */
export async function checkBeSoftConnection(
  env: Record<string, string | undefined> = process.env,
  fetcher: typeof fetch = fetch,
): Promise<MobileMoneyConnection> {
  const result = (
    status: MobileMoneyConnection["status"],
    message: string,
    methods: MobileMoneyMethod[] = [],
  ): MobileMoneyConnection => {
    const launchPlan = getBeSoftLaunchPlan(env, methods);
    const hasMethod = (code: string, country: string, currency: string, direction: "debit" | "credit") =>
      methods.some(method => method.code === code && method.country === country &&
        method.currency === currency && method.direction === direction);
    const rwOwner = normalizeMsisdn(env.BESOFT_BB_KIGALI_OWNER_MSISDN ?? "");
    const rwMonetix = normalizeMsisdn(env.BESOFT_MONETIX_PAYOUT_MSISDN ?? "");
    const tzOwner = normalizeMsisdn(env.BESOFT_EFM_OWNER_MSISDN ?? "");
    const tzMonetix = normalizeMsisdn(env.BESOFT_TANZANIA_MONETIX_PAYOUT_MSISDN ?? "");
    const rwReady = !!env.SESSION_SECRET &&
      !!rwOwner && phoneIsValid("RW", rwOwner) &&
      !!rwMonetix && phoneIsValid("RW", rwMonetix) &&
      rwOwner === rwMonetix &&
      hasMethod("mtn_momo_collection", "RW", "RWF", "debit") &&
      hasMethod("mtn_momo_disbursement", "RW", "RWF", "credit");
    const tzReady = !!env.SESSION_SECRET &&
      !!tzOwner && phoneIsValid("TZ", tzOwner) &&
      !!tzMonetix && phoneIsValid("TZ", tzMonetix) &&
      tzOwner !== tzMonetix &&
      hasMethod("azam_pay_collection", "TZ", "TZS", "debit") &&
      hasMethod("azam_pay_disbursement", "TZ", "TZS", "credit");
    const blockers = getLaunchBlockers(launchPlan);
    if (!env.BESOFT_EFM_OWNER_MSISDN || !env.BESOFT_TANZANIA_MONETIX_PAYOUT_MSISDN) {
      blockers.push("EFM checkout is paused until both Tanzania payout destinations are configured.");
    } else if (!tzOwner || !phoneIsValid("TZ", tzOwner) || !tzMonetix || !phoneIsValid("TZ", tzMonetix)) {
      blockers.push("EFM checkout is paused because a Tanzania payout destination has an invalid mobile-number format.");
    } else if (tzOwner === tzMonetix) {
      blockers.push("EFM checkout is paused because EFM and Monetix must use separate Tanzania payout wallets.");
    }
    if (!hasMethod("azam_pay_collection", "TZ", "TZS", "debit") ||
        !hasMethod("azam_pay_disbursement", "TZ", "TZS", "credit")) {
      blockers.push("EFM checkout requires advertised Azam Pesa collection and payout routes.");
    }
    return {
      status, message, methods, checkedAt: new Date(),
      billingEnabled: status === "connected" && (rwReady || tzReady),
      efmCheckoutEnabled: status === "connected" && tzReady,
      blockers, launchPlan,
    };
  };
  const base = env.BESOFT_BASE_URL;
  const key = env.BESOFT_API_KEY;
  const secret = env.BESOFT_API_SECRET;
  if (!base || !key || !secret) {
    return result("missing_configuration", "Add the BeSoft API URL, key and secret using Replit Secrets.");
  }
  let endpoints;
  try {
    endpoints = resolveBeSoftEndpoints(base);
  } catch {
    return result("invalid_configuration", "Check the BeSoft HTTPS API URL in Replit Secrets.");
  }
  try {
    // Authenticate without charging. Reject redirects so credentials never reach another host.
    const auth = await fetcher(endpoints.history, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(12_000),
      headers: { "X-API-Key": key, "X-API-Secret": secret, Accept: "application/json" },
    });
    // Do not read or expose merchant/customer history.
    const jsonResponse = auth.headers.get("content-type")?.includes("application/json");
    await auth.body?.cancel();
    if (auth.status === 401 || auth.status === 403) {
      return result("authentication_failed", "BeSoft rejected the merchant credentials. Update them in Replit Secrets.");
    }
    if (!auth.ok || !jsonResponse) {
      return result("unavailable", "BeSoft could not verify the merchant connection. Try again later.");
    }
    const response = await fetcher(endpoints.providers, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(12_000),
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      await response.body?.cancel();
      return result("unavailable", "Merchant authentication passed, but BeSoft's provider catalogue is unavailable.");
    }
    const methods = parseMethods(await response.json());
    return result("connected", "Merchant authentication passed. Listed routes are advertised by BeSoft; payouts have not been tested.", methods);
  } catch {
    // Network errors may contain secret URLs; return a fixed message, never the raw error.
    return result("unavailable", "The BeSoft connection could not be verified. Check the API URL or try again later.");
  }
}

let cached: { config: string; expires: number; value: MobileMoneyConnection } | undefined;
let inFlight: { config: string; promise: Promise<MobileMoneyConnection> } | undefined;

export async function getBeSoftConnection(): Promise<MobileMoneyConnection> {
  const config = JSON.stringify([
    process.env.BESOFT_BASE_URL, process.env.BESOFT_API_KEY, process.env.BESOFT_API_SECRET,
    process.env.BESOFT_BB_KIGALI_OWNER_MSISDN, process.env.BESOFT_MONETIX_PAYOUT_MSISDN,
    process.env.BESOFT_EFM_OWNER_MSISDN, process.env.BESOFT_TANZANIA_MONETIX_PAYOUT_MSISDN,
    process.env.SESSION_SECRET,
  ]);
  if (cached?.config === config && cached.expires > Date.now()) return cached.value;
  if (inFlight?.config === config) return inFlight.promise;
  const promise = checkBeSoftConnection().then((value) => {
    cached = { config, value, expires: Date.now() + 30_000 };
    return value;
  });
  inFlight = { config, promise };
  try {
    return await promise;
  } finally {
    if (inFlight?.promise === promise) inFlight = undefined;
  }
}
