import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../../..', import.meta.url));
function publicFile(url) {
  return url.startsWith('/qtone/')
    ? path.join(root, 'artifacts/qtone/public', url.slice('/qtone/'.length))
    : path.join(root, 'artifacts/radio-control/public', url.slice(1));
}
for (const [file, brand, start, scope] of [
  ['artifacts/radio-control/public/manifest.webmanifest', 'MONETIX', '/', '/'],
  ['artifacts/qtone/public/manifest.webmanifest', 'QTONE', '/qtone/', '/qtone/'],
  ['artifacts/qtone/public/manifest-root.webmanifest', 'QTONE', '/', '/'],
]) {
  test(`${brand} manifest: correct identity, standalone launch and real icons (${start})`, () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    assert.equal(manifest.name, brand);
    assert.equal(manifest.start_url, start);
    assert.equal(manifest.scope, scope);
    assert.equal(manifest.display, 'standalone');
    for (const icon of manifest.icons) {
      const png = fs.readFileSync(publicFile(icon.src));
      const [width, height] = icon.sizes.split('x').map(Number);
      assert.equal(png.readUInt32BE(16), width);
      assert.equal(png.readUInt32BE(20), height);
    }
  });
}
for (const [worker, brand] of [
  ['artifacts/radio-control/public/sw.js', 'monetix'],
  ['artifacts/qtone/public/sw.js', 'qtone'],
]) {
  test(`${brand}: offline navigation works; private requests are never intercepted or cached`, async () => {
    const handlers = {};
    const stored = new Map();
    const base = brand === 'qtone' ? '/qtone/' : '/';
    const cache = {
      addAll: async urls => urls.forEach(url => stored.set(url, fs.readFileSync(publicFile(url)))),
      match: async url => stored.has(url) ? new Response(stored.get(url)) : undefined,
    };
    const self = {
      location: new URL(`https://${brand === 'qtone' ? 'qtone.info' : 'monetix.it'}/sw.js?brand=${brand}`),
      addEventListener: (name, handler) => { handlers[name] = handler; },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    };
    vm.runInNewContext(fs.readFileSync(path.join(root, worker), 'utf8'), {
      self, URL, Response, caches: { open: async () => cache, keys: async () => [], delete: async () => true },
      fetch: async () => { throw Error('offline'); },
    });
    let installation;
    handlers.install({ waitUntil: promise => { installation = promise; } });
    await installation;
    assert.deepEqual([...stored.keys()].sort(), [
      `${base}offline.html`, `${base}pwa-icon-192.png`, `${base}pwa-icon-512.png`,
    ].sort());
    for (const [url, method, mode] of [
      ['/api/qtone/me', 'GET', 'cors'], ['/api/payments/checkout', 'POST', 'cors'],
      ['/api/qtone/connections/google/callback', 'GET', 'navigate'],
      ['/private/profile.jpg', 'GET', 'no-cors'], ['/media/paid-video.mp4', 'GET', 'no-cors'],
      ['/src/main.tsx', 'GET', 'cors'],
    ]) {
      let intercepted = false;
      handlers.fetch({ request: { url: self.location.origin + url, method, mode }, respondWith: () => { intercepted = true; } });
      assert.equal(intercepted, false, `Must not intercept ${url}`);
    }
    let fallback;
    handlers.fetch({ request: { url: self.location.origin + '/access', method: 'GET', mode: 'navigate' },
      respondWith: promise => { fallback = promise; } });
    assert.match(await (await fallback).text(), new RegExp(`${brand.toUpperCase()} · Offline`));
    let artwork;
    handlers.fetch({ request: { url: self.location.origin + `${base}pwa-icon-192.png`, method: 'GET', mode: 'no-cors' },
      respondWith: promise => { artwork = promise; } });
    assert.equal((await artwork).status, 200);
    assert.equal([...stored.keys()].some(url => url.startsWith('/api/')), false);
  });
}
