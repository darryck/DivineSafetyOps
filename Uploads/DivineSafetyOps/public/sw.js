const CACHE_NAME = 'divine-safetyops-shell-training-v13';
const CORE = [
  '/', '/index.html', '/styles.css', '/app.js', '/styles.css?v=20261230-training-v13', '/app.js?v=20261230-training-v13', '/offline.js', '/training-player.js?v=20261230-training-v13', '/writing.js?v=20261230-training-v13', '/spelling.js?v=20261230-training-v13', '/role-rules.js?v=20261230-training-v13', '/vendor/qrcode/qrcode.js', '/manifest.webmanifest',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/divine-safetyops-appicon-192-v2.png', '/icons/divine-safetyops-appicon-512-v2.png',
  '/icons/divine-safetyops-favicon-v2.png', '/icons/divine-safetyops-brand-v2.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))),
    self.clients.claim()
  ]));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put('/index.html', response.clone());
        }
        return response;
      } catch {
        return (await caches.match('/index.html')) || (await caches.match('/'));
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) {
      event.waitUntil(fetch(request).then(async (response) => {
        if (response.ok) (await caches.open(CACHE_NAME)).put(request, response.clone());
      }).catch(() => {}));
      return cached;
    }
    try {
      const response = await fetch(request);
      if (response.ok) (await caches.open(CACHE_NAME)).put(request, response.clone());
      return response;
    } catch {
      return new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
  })());
});

self.addEventListener('sync', (event) => {
  if (event.tag !== 'safety-platform-sync') return;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    for (const client of clients) client.postMessage({ type: 'SAFETY_SYNC_NOW' });
  }));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
