// stands in for Instagram's service worker, which fetches files on the page's behalf
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => { if (/efg=/.test(e.request.url)) e.respondWith(fetch(e.request.url)); });
