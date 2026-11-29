/* Zana service worker: rings for incoming calls when the app is closed. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }

  if (data.type === 'call-ended') {
    event.waitUntil(
      self.registration.getNotifications({ tag: 'zana-call' }).then((list) => {
        list.forEach((n) => n.close());
        if (list.length) {
          return self.registration.showNotification('Missed call', {
            body: 'You missed a call from your Zana driver.',
            icon: '/zana-mark.png',
            badge: '/zana-mark.png',
            tag: 'zana-call-missed',
          });
        }
      }),
    );
    return;
  }

  if (data.type === 'call') {
    const caller = data.callerName || 'Your driver';
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        // If the app is open and visible, it is already ringing in-app.
        const visible = clients.some((c) => c.visibilityState === 'visible');
        if (visible) return;
        return self.registration.showNotification(`${caller} is calling`, {
          body: 'Zana call · Tap to answer',
          icon: '/zana-mark.png',
          badge: '/zana-mark.png',
          tag: 'zana-call',
          renotify: true,
          requireInteraction: true,
          silent: false,
          vibrate: [700, 400, 700, 400, 700, 400, 700, 1200, 700, 400, 700],
          data: { callId: data.callId, callerName: caller },
          actions: [
            { action: 'answer', title: 'Answer' },
            { action: 'decline', title: 'Decline' },
          ],
        });
      }),
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  const n = event.notification;
  const d = n.data || {};
  n.close();
  if (!d.callId) {
    event.waitUntil(self.clients.openWindow('/'));
    return;
  }
  if (event.action === 'decline') {
    // Let the app decline with its own auth token next time it opens; the
    // server also times the call out after 30 seconds.
    return;
  }
  const url = `/?call=${encodeURIComponent(d.callId)}&caller=${encodeURIComponent(d.callerName || '')}`;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const c of clients) {
        if ('focus' in c) {
          c.postMessage({ type: 'call:open', callId: d.callId, callerName: d.callerName });
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
