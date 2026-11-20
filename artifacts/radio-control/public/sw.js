/* Only public installation artwork and the offline notice are cached. */
const brand = new URL(self.location.href).searchParams.get('brand') === 'qtone' ? 'qtone' : 'monetix';
const base = brand === 'qtone' ? '/qtone/' : '/';
const cacheName = `${brand}-install-v1`;
const offline = `${base}offline.html`;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([
    offline, `${base}pwa-icon-192.png`, `${base}pwa-icon-512.png`,
  ])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(`${brand}-install-`) && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin
    || url.pathname.startsWith('/api/')) return;
  if ([`${base}pwa-icon-192.png`, `${base}pwa-icon-512.png`].includes(url.pathname)) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match(url.pathname)) || fetch(event.request)));
    return;
  }
  if (event.request.mode !== 'navigate') return;
  // A development origin hosts two apps. Never substitute the other app's offline branding.
  const dev = url.hostname.endsWith('.replit.dev') || ['localhost', '127.0.0.1'].includes(url.hostname);
  if (brand === 'qtone' && url.searchParams.get('platform') === 'monetix') return;
  if (dev && brand === 'monetix' && url.pathname.startsWith('/qtone/')
    && url.searchParams.get('platform') !== 'monetix') return;
  event.respondWith(fetch(event.request).catch(async () =>
    (await (await caches.open(cacheName)).match(offline))
      || new Response(`${brand.toUpperCase()} is offline. Please reconnect and try again.`, { status: 503 })));
});
