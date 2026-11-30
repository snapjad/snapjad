// Lets the test page open without internet. Only covers this folder, and leaves the video
// to the page itself.
var SHELL = 'tv-test-shell-3';
var FILES = ['./', 'test.css', 'test.js', 'fonts/readex-pro-arabic.woff2', 'fonts/readex-pro-latin.woff2'];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(SHELL).then(function (cache) {
    return cache.addAll(FILES);
  }).then(function () {
    return self.skipWaiting();
  }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.map(function (name) {
      return name.indexOf('tv-test-shell-') === 0 && name !== SHELL ? caches.delete(name) : null;
    }));
  }).then(function () {
    return self.clients.claim();
  }));
});

self.addEventListener('fetch', function (event) {
  var url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.search || /\.mp4$/.test(url.pathname)) return;
  event.respondWith(fetch(event.request).catch(function (error) {
    return caches.open(SHELL).then(function (cache) {
      return cache.match(event.request);
    }).then(function (saved) {
      if (saved) return saved;
      throw error;
    });
  }));
});
