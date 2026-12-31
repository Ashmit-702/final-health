// Network first, so updates arrive; cached copy when offline.
// API responses (health data) are never cached.
const CACHE = 'dadi-v5';
const SHELL = ['/', '/manifest.json', '/static/css/app.css', '/static/icons/icon-192.png', '/static/img/dadi.svg', '/static/img/dadi-think.svg', '/static/img/dadi-happy.svg', '/static/img/dadi-care.svg', '/static/img/art-medicines.svg', '/static/img/art-records.svg', '/static/img/art-wellness.svg', '/static/img/art-appointments.svg', '/static/img/art-family.svg', '/static/img/art-firstaid.svg', '/static/img/art-settings.svg', '/static/img/art-toran.svg', '/static/img/art-print.svg', '/static/img/art-foot.svg', '/static/img/art-help.svg', '/static/img/scene.svg', '/static/img/gudiya.svg', '/static/img/gudiya-face.svg', '/static/img/dadi-namaste.svg',
  ...['app', 'store', 'ui', 'logic', 'guide'].map(n => `/static/js/${n}.js`),
  ...['today', 'medicines', 'ask', 'records', 'wellness', 'care', 'more', 'firstaid', 'corner', 'help'].map(n => `/static/js/views/${n}.js`)];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then(hit => hit || (e.request.mode === 'navigate' ? caches.match('/') : Response.error())))
  );
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => list.length ? list[0].focus() : self.clients.openWindow('/')));
});
