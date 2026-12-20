// Offline copy of the site itself. Tabs live in IndexedDB or the account, not here.
// Change CACHE after editing any file listed below so browsers fetch the new versions.
const CACHE = 'riffbook-11';
const FILES = [
  './', 'index.html', 'styles.css?v=11', 'manifest.webmanifest', 'icons/mark.svg',
  'privacy.html', 'terms.html', 'copyright.html', 'credits.html', 'legal.js',
  'fonts/archivo-latin.woff2', 'fonts/archivo-latin-ext.woff2',
  'js/config.js?v=11', 'js/cloud.js?v=11', 'js/store.js?v=11', 'js/songs.js?v=11', 'js/texttab.js?v=11', 'js/cover.js?v=11', 'js/player.js?v=11', 'js/app.js?v=11',
  'vendor/alphatab/alphaTab.min.js', 'vendor/alphatab/font/Bravura.woff2', 'vendor/alphatab/font/Bravura.woff',
  'vendor/alphatab/soundfont/sonivox.sf2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // accounts and YouTube go straight to the network
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }))
  );
});
