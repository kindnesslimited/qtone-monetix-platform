import type { Request } from "express";
import { getClerkProxyHost } from "../middlewares/clerkProxyMiddleware";

export type PlatformMarket = "qtone" | "monetix";

const QTONE_HOSTS = new Set(["qtone.info", "www.qtone.info", "localhost", "127.0.0.1"]);

export function resolvePlatformMarket(request: string | Request): PlatformMarket {
  const hostname = typeof request === "string" ? request : getClerkProxyHost(request) || request.hostname;
  const host = hostname.trim().toLowerCase().split(":")[0].replace(/\.$/, "");
  // The development shell hosts both brands on one origin. Same-origin media
  // and fetch requests retain the hosting frame's platform query in Referer.
  // Production continues to use only the canonical hostname.
  if (typeof request !== "string" && process.env.NODE_ENV === "development"
    && (QTONE_HOSTS.has(host) && ["localhost", "127.0.0.1"].includes(host) || host.endsWith(".replit.dev"))) {
    const referer = request.headers.referer;
    if (referer) {
      try {
        const page = new URL(referer);
        if (page.hostname.toLowerCase() === host && page.pathname.startsWith("/qtone")
          && page.searchParams.get("platform") === "monetix") return "monetix";
      } catch { /* Invalid or cross-origin referrers never select a market. */ }
    }
  }
  if (QTONE_HOSTS.has(host) || host.endsWith(".replit.dev")) return "qtone";
  return "monetix";
}

export function isCountryInPlatformMarket(
  market: PlatformMarket,
  countryCode: string | null | undefined,
): boolean {
  const normalized = countryCode?.trim().toUpperCase();
  if (!normalized || !/^[A-Z]{2}$/.test(normalized)) return false;
  return market === "qtone" ? normalized === "RW" : normalized !== "RW";
}
