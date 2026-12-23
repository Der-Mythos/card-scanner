// App files: network first, so updates arrive. Offline falls back to the cache.
const CACHE = 'card-scanner-v1';
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const isImage = url.host === 'assets.tcgdex.net';
  if (e.request.method !== 'GET' || (url.origin !== location.origin && !isImage)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (isImage) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
    }
    try {
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      throw err;
    }
  })());
});
