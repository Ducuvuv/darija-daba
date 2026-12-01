/* Service worker : l'appli fonctionne hors-ligne après la première visite. */
const CACHE = 'darija-daba-v13';
const FILES = [
  './', 'index.html', 'css/style.css', 'manifest.json', 'icon.svg',
  'js/core.js', 'js/platform.js', 'js/config.js', 'js/account.js', 'js/cloud.js', 'js/srs.js', 'js/store.js', 'js/content.js', 'js/speech.js', 'js/ai.js', 'js/avatar.js', 'js/tutor.js', 'js/podcast_series.js', 'js/podcast.js', 'js/session.js', 'js/views.js', 'js/podviews.js', 'js/app.js',
  'js/data/units_01_08.js', 'js/data/units_09_16.js', 'js/data/units_17_24.js', 'js/data/units_25_32.js', 'js/data/units_33_40.js',
  'js/data/units_41_46.js', 'js/data/units_47_52.js', 'js/data/units_53_58.js', 'js/data/units_59_64.js', 'js/data/aliases.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(f).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

// Réseau d'abord (pour recevoir les mises à jour), cache en secours.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(new Request(e.request.url, { cache: 'no-cache' })).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
