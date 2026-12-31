const CACHE_NAME = 'filemanager-static-v1.4.1';  // Bump this to v2, v3, etc. when needed
const STATIC_ASSETS = [
  '/',
  '/content.css',
  '/content.js',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/sw.js'
];

self.addEventListener('install', event => {
  console.log('[sw] Installed');
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      )
    )
  );
  self.clients.claim();
  console.log('[sw] Activated');
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  const isStatic = STATIC_ASSETS.includes(url.pathname);
  const isGET = event.request.method === 'GET';
  const isSameOrigin = url.origin === location.origin;

  if (isGET && isStatic && isSameOrigin) {
    event.respondWith(
      // Network first, so new versions reach installed PWAs; cache only as offline fallback.
      fetch(event.request)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
  }
});

// Background Fetch uploads (started by content.js): the browser keeps sending
// the chunks after the app/tab is left; the server assembles the files itself.
self.addEventListener('backgroundfetchsuccess', event => {
  event.waitUntil((async () => {
    await event.updateUI({ title: 'Upload complete' });
    for (const client of await self.clients.matchAll()) client.postMessage('refresh');
  })());
});

// A Background Fetch fails as a whole when a request fails (on phones a dropped or throttled
// connection is enough). The browser does not keep the chunks' bodies, so it cannot be restarted
// from here: the chunks that arrived stay on the server and the page resumes the rest (on its
// own while it still has the file, or with "Resume" after choosing the same file again).
self.addEventListener('backgroundfetchfail', event => {
  event.waitUntil((async () => {
    await event.updateUI({ title: 'Upload interrupted — open Files and tap Resume' });
    for (const client of await self.clients.matchAll()) client.postMessage('refresh');
  })());
});

self.addEventListener('backgroundfetchclick', event => {
  event.waitUntil(self.clients.openWindow('/'));
});
