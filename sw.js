'use strict';

const cachePrefix = 'moj-budzet-shell:' + self.registration.scope;
const cacheName = cachePrefix + ':v1';
const shell = [
  './index.html',
  './styles.css',
  './model.js',
  './app.js',
  './pdf.js',
  './manifest.webmanifest',
  './assets/icon-180.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icons.css',
  './assets/pdf-font.js',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (request.mode === 'navigate') {
      try {
        return await fetch(request);
      } catch {
        return cache.match('./index.html');
      }
    }
    return await cache.match(request) || fetch(request);
  })());
});
