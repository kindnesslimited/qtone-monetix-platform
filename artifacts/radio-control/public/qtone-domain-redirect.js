export function qtoneDomainRedirectTarget(
  hostname,
  pathname,
  search = '',
  hash = '',
) {
  const host = hostname.toLowerCase();
  if (host !== 'qtone.info' && host !== 'www.qtone.info') return null;
  if (pathname.startsWith('/qtone/')) return null;

  const route = pathname === '/qtone'
    ? '/'
    : pathname === '/login' || pathname === '/creator-login'
      ? '/sign-in'
      : pathname;
  if (!route.startsWith('/') || route.startsWith('//')) return null;

  const query = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  // The former wrapper added this Monetix-only flag; it must not cross to QTONE.
  query.delete('platform');
  const queryString = query.size ? `?${query.toString()}` : '';
  return `/qtone${route}${queryString}${hash}`;
}

if (typeof window !== 'undefined') {
  const target = qtoneDomainRedirectTarget(
    window.location.hostname,
    window.location.pathname,
    window.location.search,
    window.location.hash,
  );
  if (target) window.location.replace(target);
}
