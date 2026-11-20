const FREE_LISTENER_DOMAINS: Record<string, readonly string[]> = {
  "efm-tanzania": ["efmtz.info", "www.efmtz.info"],
};

function hostnameFromWebUrl(value: string | undefined): string | null {
  if (!value || value.length > 2048 || value === "null") return null;
  try {
    const parsed = new URL(value);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
        parsed.username || parsed.password) return null;
    return parsed.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
}

export function allowedFreeListenerDomain(
  stationSlug: string,
  origin: string | undefined,
  referer: string | undefined,
): string | null {
  const approved = FREE_LISTENER_DOMAINS[stationSlug];
  if (!approved) return null;

  // Prefer Origin when available. Referrer covers native media requests that
  // omit Origin but retain the embedding page's origin.
  const originHost = hostnameFromWebUrl(origin);
  const refererHost = hostnameFromWebUrl(referer);
  const candidate = origin && origin !== "null" ? originHost : refererHost;
  return candidate && approved.includes(candidate) ? candidate : null;
}

export function isApprovedFreeListenerDomain(stationSlug: string, domain: string): boolean {
  return FREE_LISTENER_DOMAINS[stationSlug]?.includes(domain) ?? false;
}

export const FREE_LISTENER_AUTH_TIME_LIMIT_SECONDS = 6 * 60 * 60;
