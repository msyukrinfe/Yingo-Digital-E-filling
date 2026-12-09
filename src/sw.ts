/// <reference lib="webworker" />

import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { isSensitivePwaRequest } from './utils/pwaSecurity';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

// Cleanup outdated static precaches from older releases
cleanupOutdatedCaches();

// Precache ONLY static application shell assets generated at build time
// (JS bundles, CSS, app icons, static UI resources, offline.html).
// Sensitive government documents, PDFs, Firestore, Storage, and Auth responses are never precached.
precacheAndRoute(self.__WB_MANIFEST);

const isSensitiveRequest = isSensitivePwaRequest;

// Static Google Fonts stylesheets & font files only (no sensitive data)
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'yingo-google-fonts-css',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'yingo-google-fonts-files',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

// Static app icons and branding logo
registerRoute(
  ({ url, request }) =>
    !isSensitiveRequest(url) &&
    url.origin === self.location.origin &&
    request.destination === 'image' &&
    (url.pathname.startsWith('/icons/') || url.pathname === '/logo.png' || url.pathname === '/favicon.ico'),
  new CacheFirst({
    cacheName: 'yingo-static-icons',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  })
);

// Online-first navigation handler: fetch fresh from network; fallback to precached shell or /offline.html
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET' || isSensitiveRequest(url)) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request);
          return networkResponse;
        } catch {
          const cachedShell =
            (await caches.match('/index.html', { ignoreSearch: true })) ||
            (await caches.match('/offline.html', { ignoreSearch: true }));
          if (cachedShell) {
            return cachedShell;
          }
          return new Response(
            'ไม่สามารถเชื่อมต่อระบบได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต',
            {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            }
          );
        }
      })()
    );
  }
});

// Controlled Service Worker update: only skip waiting when user confirms update
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  const allowedStaticPrefix = ['workbox-precache', 'yingo-google-fonts', 'yingo-static-icons'];
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => !allowedStaticPrefix.some((prefix) => name.startsWith(prefix)))
          .map((name) => caches.delete(name))
      );
      await clientsClaim();
    })()
  );
});

// ============================================================================
// Unified Firebase Cloud Messaging (Web Push) Background Handlers
// Note: Displays only generic notification text without exposing sensitive document details.
// ============================================================================
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload: {
    notification?: { title?: string; body?: string };
    data?: { targetRoute?: string; title?: string; body?: string };
  } = {};

  try {
    payload = event.data.json();
  } catch {
    payload = {
      notification: {
        title: 'YINGO E-SARABAN DIGITAL',
        body: 'คุณมีการแจ้งเตือนใหม่ กรุณาเข้าสู่ระบบเพื่อตรวจสอบ',
      },
    };
  }

  const title =
    payload.notification?.title || payload.data?.title || 'YINGO E-SARABAN DIGITAL';
  const body =
    payload.notification?.body ||
    payload.data?.body ||
    'คุณมีหนังสือหรือข้อสั่งการใหม่ กรุณาเข้าสู่ระบบเพื่อตรวจสอบ';
  const targetRoute = payload.data?.targetRoute || '/notifications';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192x192.png',
      badge: '/icons/favicon-32x32.png',
      data: { targetRoute },
      tag: 'yingo-saraban-notification',
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawRoute =
    (event.notification.data && (event.notification.data as { targetRoute?: string }).targetRoute) ||
    '/notifications';
  const targetRoute = rawRoute.startsWith('/') ? rawRoute : '/notifications';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if ('navigate' in client && typeof client.navigate === 'function') {
            client.navigate(targetRoute);
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetRoute);
      }
      return undefined;
    })
  );
});
