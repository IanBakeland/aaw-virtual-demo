// ─── Offline: keeps every file of the demo in the headset ───────────────────
// Network first: online it always shows the latest published version; offline (or a server that takes
// longer than 3 s) it answers from the cache, so it still starts without internet. Covers the page's own
// files and three.js from the CDN.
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
    });
    if (!cached) return fresh;
    const slow = new Promise(r => setTimeout(() => r(cached), 3000));
    return Promise.race([fresh.catch(() => cached), slow]);
  }));
});
