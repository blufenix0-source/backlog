const CACHE_NAME = 'mediavault-modular-v1';

const LOCAL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/main.css',
  './js/app.js',
  './js/core/config.js',
  './js/core/state.js',
  './js/core/db.js',
  './js/core/utils.js',
  './js/shelf/catalog-view.js',
  './js/shelf/cover-search.js',
  './js/shelf/work-modal.js',
  './js/franchises/franchises-hub.js',
  './js/tierlists/tierlists-v2.js',
  './js/awards/goty-release.js',
  './js/awards/consumed-year.js',
  './js/vault/boveda-explorer.js',
  './js/vault/master-dossier.js',
  './js/vault/factions-power.js',
  './js/arena/arena-vs.js'
];

const EXTERNAL_CDNS = [
  'https://cdn.tailwindcss.com',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(LOCAL_ASSETS.map((url) => cache.add(url)));
      await Promise.allSettled(
        EXTERNAL_CDNS.map((url) => cache.add(new Request(url, { mode: 'no-cors' })))
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const reqUrl = new URL(event.request.url);
  const isSameOrigin = reqUrl.origin === self.location.origin;
  const isDesignCDN =
    reqUrl.hostname.includes('tailwindcss.com') ||
    reqUrl.hostname.includes('cdnjs.cloudflare.com') ||
    reqUrl.hostname.includes('fonts.googleapis.com') ||
    reqUrl.hostname.includes('fonts.gstatic.com');

  if (!isSameOrigin && !isDesignCDN) return;

  event.respondWith(
    fetch(event.request)
      .then((networkRes) => {
        if (networkRes && (networkRes.status === 200 || networkRes.type === 'opaque')) {
          const copy = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return networkRes;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          return (await caches.match('./index.html')) || (await caches.match('./'));
        }
        return new Response('', { status: 503, statusText: 'Offline' });
      })
  );
});
