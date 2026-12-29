/**
 * Service Worker Absensi Apel PWA
 * Ubah CACHE_VERSION setiap kali memperbarui berkas antarmuka agar cache diperbarui.
 */
const CACHE_VERSION = 'absensi-apel-v1.0.0';
const CORE_CACHE_FILES = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json'
];
const ICON_CACHE_FILES = [
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async (cache) => {
      await cache.addAll(CORE_CACHE_FILES);
      await Promise.allSettled(
        ICON_CACHE_FILES.map((asset) => cache.add(asset))
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((oldKey) => caches.delete(oldKey))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Network-Only untuk seluruh pemanggilan API POST dan domain Google Apps Script
  if (request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }

  if (
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com') ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // Cache-First untuk berkas ikon dan gambar statis
  if (url.pathname.includes('/icons/') || /\.(png|jpg|jpeg|svg|webp)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
          }
          return response;
        });
      })
    );
    return;
  }

  // Stale-While-Revalidate untuk aset statis antarmuka HTML, CSS, JS, dan manifest
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const clone = networkResponse.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        })
        .catch(() => {
          if (cached) return cached;
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('Luring', { status: 503, statusText: 'Service Unavailable' });
        });

      return cached || fetchPromise;
    })
  );
});