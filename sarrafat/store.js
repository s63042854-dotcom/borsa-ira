/* منصة الصيرفات — مزامنة مشتركة (Firestore REST)
   كل الأجهزة تقرأ نفس وثيقة devices/sarrafat_public المحفوظة بـ localStorage بمفتاح sarrafat_offices_v1.
   - أي حفظ محلي (إدارة أو مكتب) يُرفع للسحابة بعد 0.3 ثانية (مع دمج حسب updatedAt).
   - عند فتح أي صفحة أو رجوعها للواجهة، تُقرأ نسخة السحابة وتُدمج، وتُعاد الصفحة إذا فيه جديد. */
(function () {
  var LS_KEY = 'sarrafat_offices_v1';
  var PROJECT = 'iraq-stock-b3561-6e5df';
  var API_KEY = atob('QUl6YVN5QXQzVlo3TVFfWkxnZ0xyY2g1WWlVeVBVYzRHV2lhR2dr');
  var DOC_URL = 'https://firestore.googleapis.com/v1/projects/' + PROJECT +
    '/databases/(default)/documents/devices/sarrafat_public?key=' + API_KEY;
  var APP_KEY = 'tajone_db2943d55314c7186478117f6c0ca83387c0';

  var origSet = localStorage.setItem.bind(localStorage);
  var origGet = localStorage.getItem.bind(localStorage);

  function parse(str) {
    try {
      var a = JSON.parse(str || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function readLocal() { return parse(origGet(LS_KEY)); }
  function writeLocal(a) { origSet(LS_KEY, JSON.stringify(a || [])); }

  /* دمج قائمتين حسب id: الأحدث updatedAt يفوز */
  function merge(localList, remoteList) {
    var map = {}, order = [];
    function put(o) {
      if (!o || !o.id) return;
      if (/^SP-DEMO-/.test(o.code || "") || /^o[123]$/.test(o.id)) return;
      if (!(o.id in map)) { map[o.id] = o; order.push(o.id); return; }
      var cur = map[o.id];
      var ta = Math.max(Number(o.updatedAt) || 0, Number(o._sync) || 0), tb = Math.max(Number(cur.updatedAt) || 0, Number(cur._sync) || 0);
      if (ta > tb) map[o.id] = o;
    }
    (remoteList || []).forEach(put);
    (localList || []).forEach(put);
    return order.map(function (id) { return map[id]; });
  }

  function readRemote(cb) {
    fetch(DOC_URL, { cache: 'no-store' }).then(function (r) {
      if (r.status === 404) return null;
      return r.json();
    }).then(function (j) {
      if (!j || !j.fields || !j.fields.data) { cb(null); return; }
      cb(parse(j.fields.data.stringValue));
    }).catch(function () { cb(null); });
  }

  function writeRemote(list, cb) {
    var body = JSON.stringify({
      fields: {
        data: { stringValue: JSON.stringify(list || []) },
        appKey: { stringValue: APP_KEY },
        updatedAt: { integerValue: String(Date.now()) }
      }
    });
    fetch(DOC_URL, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: body
    }).then(function (r) { if (cb) cb(r.ok); }).catch(function () { if (cb) cb(false); });
  }

  var pushing = false, again = false;
  function pushNow() {
    if (pushing) { again = true; return; }
    pushing = true;
    var localList = readLocal();
    readRemote(function (remote) {
      var merged = merge(localList, remote || []);
      writeRemote(merged, function () {
        pushing = false;
        if (again) { again = false; pushNow(); }
      });
    });
  }

  var t = null;
  localStorage.setItem = function (k, v) {
    origSet(k, v);
    if (k === LS_KEY) {
      clearTimeout(t);
      t = setTimeout(pushNow, 300);
    }
  };

  function pull(reloadIfChanged) {
    readRemote(function (remote) {
      if (!remote) return;
      var localList = readLocal();
      var merged = merge(localList, remote);
      var flag = 'sarrafat_sync_reload';
      if (JSON.stringify(merged) !== JSON.stringify(localList)) {
        writeLocal(merged);
        if (reloadIfChanged) {
          try {
            if (!sessionStorage.getItem(flag)) {
              sessionStorage.setItem(flag, '1');
              location.reload();
            }
          } catch (e) { location.reload(); }
        }
      } else {
        try { sessionStorage.removeItem(flag); } catch (e) {}
      }
    });
  }

  /* أول تحميل: اسحب من السحابة ودمج (يعيد التحميل مرة واحدة إذا فيه جديد) */
  pull(true);
  setInterval(function () { pull(true); }, 60000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') pull(true);
  });

  /* سعر السوق العراقي للدولار (دينار لكل 100$) = متوسط أسعار البيع لفئة 100$ عند الصيرفات */
  function marketUsd100() {
    try {
      var list = readLocal(), sum = 0, n = 0;
      (list || []).forEach(function (o) {
        if (!o || o.deleted || o.banned || o.active === false) return;
        (o.entries || []).forEach(function (e) {
          if (e && String(e.d) === "100" && Number(e.sell) > 500) { sum += Number(e.sell); n++; }
        });
      });
      return n ? Math.round(sum / n) : null;
    } catch (e) { return null; }
  }

  window.SarrafatSync = { pull: pull, push: pushNow, readRemote: readRemote, merge: merge, marketUsd100: marketUsd100 };
})();
