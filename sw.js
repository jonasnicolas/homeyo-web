/* Homeyo service worker (W7).
   Network-first for everything same-origin: when the network answers,
   the user always gets the newest build (this app ships often and a
   stale shell is worse than no cache). The cache is only an offline
   fallback. Cross-origin requests (Supabase, addons, the proxy) are
   never intercepted. */
const CACHE = "homeyo-shell-v24";
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then((resp) => {
      const copy = resp.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      return resp;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
