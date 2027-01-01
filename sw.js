const CACHE_NAME = 'seifukazu-quiz-v974';
// index.html側の?v=...と必ず揃えること(揃っていないとオフライン時に古い
// app.jsが使われ、HTMLとJSがちぐはぐになる)。
const ASSETS = [
  './',
  './index.html',
  './style.css?v=20261228e',
  './app.js?v=20261214d',
  './japan-map-data.js?v=20261128a',
  './avatar-data.js?v=20261022a',
  './world-data.js?v=20261022a',
  './world-data-2.js?v=20261022a',
  './usa-state-data.js?v=20261128a',
  './shikoku-data.js?v=20261022a',
  './drive-data.js?v=20261231a',
  './drive-quiz-data.js?v=20261231a',
  './dojo-data.js?v=20270101a',
  './sci-exam-data-k1.js?v=20261231a',
  './sci-exam-data-k2.js?v=20261231a',
  './sci-exam-data-h1.js?v=20261231a',
  './sci-exam-data-h2.js?v=20261231a',
  './sci-exam-data-o1.js?v=20261231a',
  './sakuzu.js?v=20261225a',
  './news-data.js?v=20261228a',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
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

// ネットワークがあれば常に最新を取りに行き（更新の取りこぼしを防ぐ）、
// オフライン時のみキャッシュにフォールバックする。
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request, { cache: 'no-store' })
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('./index.html')))
  );
});
