// Offline support. Network-first for the app's own files, falling back to cache.
// Never touches Supabase or exchange-rate requests.
// The copy at /simple/ shares this site with the current app, so each keeps and cleans up only its own cache.
const SIDE = self.location.pathname.includes('/simple/');
const CACHE = 'our-budget-v11' + (SIDE ? '-simple' : '');
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/env.js', 'js/crypto.js', 'js/db.js', 'js/model.js', 'js/csv.js', 'js/ocr.js', 'js/reminders.js', 'js/life.js', 'js/plan.js', 'js/watch.js', 'js/store.js', 'js/sync.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k.endsWith('-simple') === SIDE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const sameOrigin = url.origin === self.location.origin;
  const scanner = url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'tessdata.projectnaptha.com';
  if (!sameOrigin && !scanner) return;
  if (scanner) {
    // Scanner engine files never change for a pinned version: cache-first.
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    })));
    return;
  }
  // no-cache: always check GitHub for a newer file instead of trusting the browser's HTTP cache.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request).then(hit => hit || caches.match('index.html'))));
});

// Daily reminder. The push itself is empty; the text lives here on the phone.
self.addEventListener('push', e => {
  e.waitUntil(self.registration.showNotification('Our Budget', {
    body: 'Anything you spent today? Tap to add it.', icon: 'icons/icon-192.png', tag: 'daily-reminder',
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async list => {
    if (list[0]) { list[0].postMessage('add-expense'); return list[0].focus(); }
    return self.clients.openWindow('./#add');
  }));
});
