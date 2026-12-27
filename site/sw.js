/* Sela teavitused. See fail ainult näitab teavitust ja avab lugemise; lehti ega andmeid see vahele ei salvesta. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let x = {};
  try {
    x = e.data.json();
  } catch {}
  e.waitUntil(self.registration.showNotification(x.title || 'Aeg lugeda', { body: x.body || 'Tänane lugemine ootab Selas.', icon: '/ikoon-192.png', tag: 'lugemine', lang: 'et' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    (async () => {
      const [aken] = await self.clients.matchAll({ type: 'window' });
      if (aken) {
        aken.postMessage('tana');
        try {
          return await aken.focus();
        } catch {}
      }
      return self.clients.openWindow('/#tana');
    })(),
  );
});
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil(
    (async () => {
      const vana = e.oldSubscription;
      if (!vana) return;
      const uus = e.newSubscription || (await self.registration.pushManager.subscribe(vana.options));
      const j = uus.toJSON();
      await fetch('/api/teavitus/vaheta', { method: 'POST', body: JSON.stringify({ vana: vana.endpoint, aadress: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }) });
    })(),
  );
});
