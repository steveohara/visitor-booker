// The service worker for web push only: it does nothing else (no caching, no offline support, no install prompt), so
// nobody gets one registered unless they explicitly turn notifications on in Settings -> Notifications.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// A push arrived: show it. The payload is plain JSON { title, body, url, tag } (see pushLater in server.js); url is
// where the notification opens to, already including this board's own address prefix if it has one.
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {}
  const title = data.title || 'Notification';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '', tag: data.tag || undefined, data: { url: data.url || '/' },
  }));
});

// Tapped (or clicked): close it, and bring the app to that screen -- reusing an already-open tab if there is one,
// rather than always opening a new one.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of list) if (client.url === url && 'focus' in client) return client.focus();
    if (list.length && 'navigate' in list[0]) { await list[0].navigate(url); return list[0].focus(); }
    return self.clients.openWindow(url);
  })());
});
