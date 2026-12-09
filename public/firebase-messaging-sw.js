/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-messaging-compat.js');

// Firebase Messaging Service Worker for YINGO E-SARABAN DIGITAL V2.0
// Note: Does NOT cache official government documents in CacheStorage.
// Displays only generic notification messages without sensitive document details.

self.addEventListener('push', function (event) {
  if (!event.data) return;
  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { notification: { title: 'ระบบงานสารบรรณดิจิทัล', body: 'คุณมีรายการแจ้งเตือนใหม่ กรุณาเข้าสู่ระบบเพื่อตรวจสอบ' } };
  }

  const title = (payload.notification && payload.notification.title) || 'YINGO E-SARABAN DIGITAL';
  const body =
    (payload.notification && payload.notification.body) ||
    'คุณมีหนังสือหรือข้อสั่งการใหม่ กรุณาเข้าสู่ระบบเพื่อตรวจสอบ';
  const targetRoute = (payload.data && payload.data.targetRoute) || '/notifications';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192x192.png',
      badge: '/icons/favicon-32x32.png',
      data: { targetRoute },
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetRoute = (event.notification.data && event.notification.data.targetRoute) || '/notifications';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if ('focus' in client) {
          client.navigate(targetRoute);
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetRoute);
      }
      return undefined;
    })
  );
});
