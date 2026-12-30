// Cache the app shell only. Never cache imported media or exports.
const prefix = 'monocut-' + self.registration.scope + '-'
const cacheName = prefix + '5b087cc6335260e9'
const assets = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png']
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== cacheName)
    .map(key => caches.delete(key)))))
})
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (!url.href.startsWith(self.registration.scope) || event.request.method !== 'GET') return
  const relative = './' + url.href.slice(self.registration.scope.length)
  const key = relative === './index.html' ? './' : relative
  if (assets.includes(key)) event.respondWith(caches.open(cacheName)
    .then(async cache => (await cache.match(key)) || fetch(event.request)))
})
