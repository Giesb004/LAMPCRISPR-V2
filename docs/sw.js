// Alleen de vaste bestanden van deze GitHub Pages-map, ook bij meerdere apps op één domein.
const base = new URL('./', self.location.href);
const prefix = 'lampcrispr-v2:' + base.pathname + ':';
const cacheName = prefix + '3';
const files = [
  './', 'manifest.webmanifest', 'mark.svg', 'install.js', 'install.css',
  'icons/app-192.png', 'icons/app-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
  'workspace.css?v=genbank', 'workspace.js?v=genbank', 'layout.js', 'engine.js',
  'genbank.js', 'worker.js'
].map(path => new URL(path, base).href);
const paths = new Map(files.map(file => [new URL(file).pathname, file]));
paths.set(new URL('index.html', base).pathname, base.href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(files.map(file => new Request(file, {cache:'reload'})))
  ));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Eerst online controleren op updates. Zonder verbinding de lokale kopie gebruiken.
// Bewaar geen invoer, resultaten, zoekparameters of bestanden van andere sites.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const key = paths.get(url.pathname);
  if (!key || url.origin !== base.origin) return;

  event.respondWith((async () => {
    let response;
    try {
      response = await fetch(request, {cache:'no-cache'});
    } catch { /* probeer de offline kopie */ }
    if (response && response.ok) {
      if (!response.redirected && response.status === 200 && url.search === new URL(key).search) {
        try {
          const cache = await caches.open(cacheName);
          await cache.put(key, response.clone());
        } catch { /* Online blijven werken als de opslag vol is. */ }
      }
      return response;
    }
    const saved = await caches.match(key, {cacheName});
    return saved || response || Response.error();
  })());
});
