// ─── Offline: keeps every file of the demo in the headset ───────────────────
// Stale-while-revalidate: answers from the cache straight away (so it starts without internet) and fetches
// a fresh copy for next time. After a new version is published, the first launch still shows the old one,
// the next launch the new one. Covers the page's own files and three.js from the CDN.
const CACHE = 'data-web-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || !/^https?:/.test(request.url)) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(request);
    const fresh = fetch(request, { cache: 'no-cache' }).then(res => {   // ask the server (304 if unchanged), not the HTTP cache
      if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
      return res;
    }).catch(() => cached);
    return cached ?? fresh;
  }));
});
