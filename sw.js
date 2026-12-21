// Offline copy of the site itself. Tabs live in IndexedDB or the account, not here.
// Change CACHE after editing any file listed below so browsers fetch the new versions.
const CACHE = 'riffbook-48';
// The big sound bank lives in its own cache, so a new release doesn't make everyone download it again.
const SOUNDS = 'riffbook-sounds-1';
const FILES = [
  './', 'index.html', 'styles.css?v=48', 'manifest.webmanifest', 'icons/mark.svg',
  'privacy.html', 'terms.html', 'copyright.html', 'credits.html', 'legal.js',
  'fonts/archivo-latin.woff2', 'fonts/archivo-latin-ext.woff2',
  'js/config.js?v=48', 'js/cloud.js?v=48', 'js/store.js?v=48', 'js/songs.js?v=48', 'js/lessons.js?v=48', 'js/mode.js?v=48', 'js/texttab.js?v=48', 'js/cover.js?v=48', 'js/tone.js?v=48', 'js/neck.js?v=48', 'js/guitar3d.js?v=48', 'js/studio.js?v=48', 'js/player.js?v=48', 'js/editor.js?v=48', 'js/transcribe.js?v=48', 'js/app.js?v=48',
  'vendor/alphatab/alphaTab.min.js', 'vendor/alphatab/font/Bravura.woff2', 'vendor/alphatab/font/Bravura.woff',
  'vendor/alphatab/soundfont/sonivox.sf2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SOUNDS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Pages, scripts and styles: network first, so returning visitors get the newest version; the cache is the offline fallback.
// Fonts, the sound font and icons rarely change: cache first.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // accounts and YouTube go straight to the network
  const store = (res) => {
    if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  };
  // Big files that never change (sounds, the note finder) are kept in their own cache, across versions.
  const heavy = /\/vendor\/(soundfont|tfjs|basic-pitch|three)\//.test(url.pathname);
  const fresh = !heavy && (e.request.mode === 'navigate' || /\.(html|js|css|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/'));
  if (fresh) {
    // no-cache: ask the server every time instead of using the browser's 10-minute copy of the page.
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(store).catch(() => caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }).then((hit) => hit || caches.match('index.html'))));
  } else if (heavy) {
    e.respondWith(caches.open(SOUNDS).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok && res.type === 'basic') c.put(e.request, res.clone());
      return res;
    }))));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(store)));
  }
});
