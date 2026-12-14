/* Service worker of the personal hub PWA.
 * - precaches the app shell (index.html, manifest, icons);
 * - navigation: network first, cached index.html when offline;
 * - Tailwind CDN / unpkg (lucide): cache first, opaque responses are fine;
 * - other same-origin GET: stale-while-revalidate.
 * Bump CACHE_VERSION when the precache list changes.
 */
const CACHE_VERSION = 'v1';
const SHELL_CACHE = 'hub-shell-' + CACHE_VERSION;
const CDN_CACHE = 'hub-cdn-' + CACHE_VERSION;
const KNOWN_CACHES = [SHELL_CACHE, CDN_CACHE];

const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

const CDN_HOSTS = ['cdn.tailwindcss.com', 'unpkg.com'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(function (cache) { return cache.addAll(SHELL_FILES); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (key) {
          if (key.indexOf('hub-') === 0 && KNOWN_CACHES.indexOf(key) === -1) return caches.delete(key);
          return null;
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

function indexUrl() {
  return new URL('./index.html', self.registration.scope).href;
}

function handleNavigation(request) {
  return fetch(request)
    .then(function (response) {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(SHELL_CACHE).then(function (cache) { cache.put(indexUrl(), copy); });
      }
      return response;
    })
    .catch(function () {
      return caches.match(indexUrl()).then(function (cached) {
        return cached || caches.match(request).then(function (c2) {
          return c2 || new Response('Нет сети, а приложение ещё не сохранено офлайн.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        });
      });
    });
}

function cacheFirst(request) {
  return caches.open(CDN_CACHE).then(function (cache) {
    return cache.match(request).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        // Script tags without crossorigin give opaque responses (status 0): still usable
        if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone());
        return response;
      });
    });
  });
}

function staleWhileRevalidate(request) {
  return caches.open(SHELL_CACHE).then(function (cache) {
    return cache.match(request).then(function (cached) {
      const network = fetch(request).then(function (response) {
        if (response && response.ok) cache.put(request, response.clone());
        return response;
      }).catch(function () { return cached; });
      return cached || network;
    });
  });
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(handleNavigation(request));
    return;
  }
  if (CDN_HOSTS.indexOf(url.hostname) !== -1) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.origin === self.location.origin && url.pathname.indexOf('/sw.js') === -1) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

// Tapping a reminder opens (or focuses) the app
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (let i = 0; i < list.length; i++) {
        if ('focus' in list[i]) return list[i].focus();
      }
      return self.clients.openWindow ? self.clients.openWindow(target) : null;
    })
  );
});
