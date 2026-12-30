/* الصيرفات — أربيل | Service Worker
   الاستراتيجية: الشبكة أولاً (حتى لا تتجمد الأسعار والأخبار)، والكاش بديل عند انقطاع الإنترنت فقط.
   لا نلمس أي طلب خارج النطاق (cross-origin) ولا أي طلب غير GET. */
'use strict';

var VER = 'srft-v1';
var SHELL = VER + '-shell';
var IMG = VER + '-img';
var DATA = VER + '-data';
var MAX_IMG = 90;

var SHELL_FILES = [
  './',
  './index.html',
  './news.html',
  './gold.html',
  './mohawwil.html',
  './apply.html',
  './office.html',
  './manifest.json',
  './pwa.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon-180.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL).then(function (cache) {
      return Promise.all(SHELL_FILES.map(function (url) {
        return fetch(new Request(url, { cache: 'reload' }))
          .then(function (res) { if (res && res.ok) return cache.put(url, res); })
          .catch(function () { /* عنصر ناقص لا يُفشل التثبيت */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k.indexOf('srft-') === 0 && k !== SHELL && k !== IMG && k !== DATA) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function timeout(ms) {
  return new Promise(function (resolve) {
    setTimeout(function () { resolve(null); }, ms);
  });
}

function isImage(url) {
  return /\.(png|jpe?g|webp|gif|svg|ico|avif)$/i.test(url.pathname);
}

function isData(url) {
  return /\.json$/i.test(url.pathname);
}

/* يخزّن استجابة ناجحة فقط، وبنفس النطاق فقط */
function putSafe(cacheName, key, res) {
  if (!res || !res.ok || res.type !== 'basic') return Promise.resolve();
  var copy = res.clone();
  return caches.open(cacheName).then(function (cache) { return cache.put(key, copy); }).catch(function () { });
}

function prune(cacheName, max) {
  return caches.open(cacheName).then(function (cache) {
    return cache.keys().then(function (keys) {
      if (keys.length <= max) return;
      return Promise.all(keys.slice(0, keys.length - max).map(function (k) { return cache.delete(k); }));
    });
  }).catch(function () { });
}

function offlineResponse(forData) {
  if (forData) {
    return new Response('{"offline":true}', { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  }
  return new Response(
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>لا يوجد اتصال</title></head>' +
    '<body style="margin:0;background:#050505;color:#f4efe2;font-family:Tahoma,Arial,sans-serif;' +
    'display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:24px">' +
    '<div><div style="font-size:44px;color:#d4af37">⚡</div>' +
    '<h2 style="color:#f3d67a;margin:10px 0">لا يوجد اتصال بالإنترنت</h2>' +
    '<p style="color:#a39a82;line-height:1.8">افتح الصفحة مرة أخرى عندما يعود الاتصال — الأسعار تحتاج إنترنت مباشر.</p>' +
    '</div></body></html>',
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

/* الشبكة أولاً — وإن انقطعت الشبكة نرجع للكاش */
function networkFirst(request, cacheName, key, asData) {
  var net = fetch(request).then(function (res) {
    if (res && res.ok) putSafe(cacheName, key || request, res);
    return res;
  });
  return Promise.race([net, timeout(4000).then(function () { return null; })]).then(function (res) {
    if (res) return res;
    return caches.match(key || request, { ignoreSearch: true }).then(function (hit) {
      return hit || net;
    });
  }).catch(function () {
    return caches.match(key || request, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return new Response(
        '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>لا يوجد اتصال</title></head>' +
        '<body style="margin:0;background:#050505;color:#f4efe2;font-family:Tahoma,Arial,sans-serif;' +
        'display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:24px">' +
        '<div><div style="font-size:44px;color:#d4af37">⚡</div>' +
        '<h2 style="color:#f3d67a;margin:10px 0">لا يوجد اتصال بالإنترنت</h2>' +
        '<p style="color:#a39a82;line-height:1.8">افتح الصفحة مرة أخرى عندما يعود الاتصال — الأسعار تحتاج إنترنت مباشر.</p>' +
        '</div></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    });
  });
}

/* الصور: نعرض المخزّن فوراً ونحدّثه بالخلفية */
function staleWhileRevalidate(request) {
  return caches.match(request, { ignoreSearch: true }).then(function (hit) {
    var net = fetch(request).then(function (res) {
      if (res && res.ok) {
        putSafe(IMG, request, res).then(function () { prune(IMG, MAX_IMG); });
      }
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  // نفس النطاق فقط — لا نتدخل في أي طلب خارجي (TradingView، Firebase، خطوط…)
  if (url.origin !== self.location.origin) return;
  // لا نتدخل في طلبات تحمل بيانات اعتماد
  if (req.headers.has('Authorization')) return;
  // صفحات خارج نطاق التطبيق
  if (url.pathname.indexOf(new URL('./', self.location.href).pathname) !== 0) return;

  // فتح الصفحات (تنقّل)
  if (req.mode === 'navigate') {
    event.respondWith(
      networkFirst(req, SHELL).then(function (res) {
        if (res) return res;
        return caches.match('./index.html');
      })
    );
    return;
  }

  // ملفات البيانات (news.json وأشباهها): طازجة دائماً، والكاش عند الانقطاع
  if (isData(url)) {
    event.respondWith(networkFirst(req, DATA, url.origin + url.pathname));
    return;
  }

  // الصور
  if (isImage(url)) {
    event.respondWith(staleWhileRevalidate(req));
    return;
  }

  // بقية ملفات الموقع (js/css/خطوط محلية)
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) putSafe(SHELL, req, res);
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
