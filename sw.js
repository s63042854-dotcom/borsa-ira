/* البورصة العراقية العالمية — Service Worker لإشعارات السعر الحقيقية */
self.addEventListener('install', function (e) { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

var FS = 'https://firestore.googleapis.com/v1/projects/iraq-stock-b3561-6e5df/databases/(default)/documents/devices/usd_rates_cache?key=tajone_db2943d55314c7186478117f6c0ca83387c0';

function num(f) {
  if (!f) return 0;
  var v = f.integerValue || f.doubleValue || f.stringValue || 0;
  return parseInt(v, 10) || 0;
}

self.addEventListener('push', function (event) {
  event.waitUntil((async function () {
    var body = 'تغيّر سعر الدولار — افتح التطبيق لمعرفة السعر الجديد';
    try {
      var r = await fetch(FS + '&t=' + Date.now(), { cache: 'no-store' });
      var j = await r.json();
      var f = (j && j.fields) || {};
      var sell = num(f.sell), buy = num(f.buy);
      if (sell) body = 'البيع: ' + sell + ' دينار — الشراء: ' + (buy || (sell - 250)) + ' دينار';
    } catch (e) { }
    await self.registration.showNotification('البورصة العراقية العالمية', {
      body: body,
      icon: 'icon-512.jpg',
      badge: 'icon-512.jpg',
      tag: 'usd-price',
      renotify: true,
      dir: 'rtl',
      lang: 'ar',
      data: { url: './' }
    });
  })());
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil((async function () {
    var all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (var i = 0; i < all.length; i++) {
      try { await all[i].focus(); return; } catch (e) { }
    }
    await self.clients.openWindow('./');
  })());
});
