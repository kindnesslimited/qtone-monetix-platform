/** Presentation only. Server-side authorization still uses the trusted request host. */
export function platformBrandFor(hostname: string, search = '') {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const developmentHost = host.endsWith('.replit.dev') || ['localhost', '127.0.0.1'].includes(host);
  const monetix = developmentHost
    ? new URLSearchParams(search).get('platform') === 'monetix'
    : !['qtone.info', 'www.qtone.info'].includes(host);
  return {
    isMonetixBrand: monetix,
    brandName: monetix ? 'MONETIX' : 'QTONE',
    brandInitial: monetix ? 'M' : 'Q',
    brandDomain: monetix ? 'monetix.it' : 'qtone.info',
  } as const;
}

const current = platformBrandFor(
  typeof window === 'undefined' ? 'localhost' : window.location.hostname,
  typeof window === 'undefined' ? '' : window.location.search,
);
export const { isMonetixBrand, brandName, brandInitial, brandDomain } = current;
export const businessPartnerName = isMonetixBrand ? "DM BRODCUST" : "SIGA ART RWANDA";

/** Apply only to system-authored display copy, never creator content or protocol identifiers. */
export function brandText(text: string, monetix = isMonetixBrand): string {
  if (!monetix) return text;
  return text
    .replace(/\bSIGA(?: ART RWANDA(?: LTD)?)?\b/g, "DM BRODCUST")
    .replace(/(^|[^@\w])(?:www\.)?qtone\.info\b/gi, (_, prefix: string) => `${prefix}monetix.it`)
    .replace(/(^|[^@.\w])(?:QTONE|Qtone)\b(?!@|\.\w)/g, (_, prefix: string) => `${prefix}MONETIX`);
}
