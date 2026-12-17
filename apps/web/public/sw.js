// THE NET website app. Only the offline page is stored. Private pages, API traffic and any signed-in response are never cached:
// a page always comes from the network, and the offline page shows only when the network cannot be reached.
const CACHE = 'thenet-offline-v1';
const OFFLINE = '/offline.html';
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(c => c.add(OFFLINE))); self.skipWaiting(); });
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('thenet-offline-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const r = event.request;
  if (r.method === 'GET' && r.mode === 'navigate' && new URL(r.url).origin === self.location.origin)
    event.respondWith(fetch(r).catch(() => caches.open(CACHE).then(c => c.match(OFFLINE))));
});
