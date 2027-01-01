/* Minimal service worker.
 * It provides an offline fallback page for navigations and shows phone alerts. It deliberately caches NOTHING else:
 * no API responses and no signed-in pages, so private data never lands in a shared cache. */
const OFFLINE_URL = '/offline.html';
const CACHE = 'amigo-offline-v2';
const DEEP_LINK = (type, id) =>
  type === 'Complaint'
    ? '/requests/' + id
    : type === 'ParkingReport'
      ? '/parking/' + id
      : type === 'NeighbourCase'
        ? '/neighbour/' + id
        : type === 'ServiceBooking'
          ? '/services/' + id
          : type === 'Announcement'
            ? '/notices/' + id
            : null;
const INBOX = '/notifications';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.add(OFFLINE_URL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE_URL)));
});

/* Phone alerts. The payload carries only a title like "Complaint CMP-000012" and a short status, never complaint text,
 * because notifications show on lock screens. */
self.addEventListener('push', (event) => {
  const data = (() => {
    try {
      return event.data ? event.data.json() : {};
    } catch {
      return {};
    }
  })();
  event.waitUntil(
    self.registration.showNotification(data.title || 'Amigo OS', {
      body: data.body || 'You have a new update',
      tag: data.notification_id, // the same alert never shows twice
      icon: '/icon-192.png',
      data: { type: data.reference_type, id: data.reference_id, societyId: data.society_id },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = event.notification.data || {};
  const target = (d.id && DEEP_LINK(d.type, encodeURIComponent(d.id))) || INBOX;
  const url = d.societyId ? target + '?society=' + encodeURIComponent(d.societyId) : target;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ('focus' in w) {
          w.navigate(url).catch(() => undefined);
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
