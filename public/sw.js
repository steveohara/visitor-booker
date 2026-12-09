// The service worker for web push only: it does nothing else (no caching, no offline support, no install prompt), so
// nobody gets one registered unless they explicitly turn notifications on in Settings -> Notifications.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// A push arrived: show it. The payload is plain JSON { title, body, url, tag, quiet } (see pushLater in server.js); url is
// where the notification opens to, already including this board's own address prefix if it has one.
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {}
  const title = data.title || 'Notification';
  const show = options => self.registration.showNotification(title, {
    body: data.body || '', tag: data.tag || undefined, data: { url: data.url || '/' }, ...options,
  });
  // A push flagged `quiet` (a move in a turn-based game) is for someone who is not looking at that game. When a window of the
  // app is on screen showing the game the push is about, that window shows and speaks the move itself, so the notification
  // is made silent and taken down again after a few seconds. It is still shown, never skipped: Safari treats a push that shows
  // nothing as abuse and can cancel the subscription. Someone on another tab, another screen of the app, or in another app
  // gets the ordinary notification.
  const here = new URL(data.url || '/', self.location.origin).pathname;
  const run = async () => {
    const list = data.quiet ? await self.clients.matchAll({ type: 'window', includeUncontrolled: true }) : [];
    if (!list.some(c => c.visibilityState === 'visible' && new URL(c.url).pathname === here)) return show();
    await show({ silent: true });
    await new Promise(r => setTimeout(r, 4000));
    for (const n of await self.registration.getNotifications({ tag: data.tag })) n.close();
  };
  event.waitUntil(run());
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
