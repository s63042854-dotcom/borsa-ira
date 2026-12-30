/* منصة الصيرفات — مزامنة مشتركة (Firestore REST) — عزل المكاتب
   كل مكتب صار وثيقة مستقلة داخل المجموعة sarrafat_offices/{id}،
   والواجهة تقرأها كلها وتدمجها محلياً بمفتاح localStorage: sarrafat_offices_v1.
   - أي حفظ محلي (إدارة أو مكتب) يُرفع فقط للمكاتب اللي تغيّرت (PATCH لوثيقتها) بعد 0.3 ثانية.
   - أول تشغيل: يدمج الوثيقة القديمة devices/sarrafat_public ويرفعها للمجموعة الجديدة (هجرة تلقائية).
   - عند فتح أي صفحة أو رجوعها للواجهة، تُقرأ المجموعة وتُدمج، وتُعاد الصفحة إذا فيه جديد. */
(function () {
  var LS_KEY = 'sarrafat_offices_v1';
  var PROJECT = 'iraq-stock-b3561-6e5df';
  var API_KEY = atob('QUl6YVN5QXQzVlo3TVFfWkxnZ0xyY2g1WWlVeVBVYzRHV2lhR2dr');
  var APP_KEY = 'tajone_db2943d55314c7186478117f6c0ca83387c0';
  var ROOT = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
  var COL_URL = ROOT + '/sarrafat_offices';
  var OLD_URL = ROOT + '/devices/sarrafat_public?key=' + API_KEY;
  var Q = '?key=' + API_KEY;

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

  function docId(id) { return String(id).replace(/[^A-Za-z0-9_-]/g, '_'); }

  function officeFromDoc(d) {
    try {
      var s = d.fields && d.fields.data && d.fields.data.stringValue;
      var o = JSON.parse(s || 'null');
      if (!o || typeof o !== 'object') return null;
      if (!o.id) o.id = String(d.name || '').split('/').pop();
      return o;
    } catch (e) { return null; }
  }

  /* قراءة كل المكاتب (مع تصفّح الصفحات) */
  function readRemote(cb) {
    var out = [];
    function page(token) {
      var u = COL_URL + Q + '&pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : '');
      fetch(u, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (!j) { cb(out); return; }
        (j.documents || []).forEach(function (d) { var o = officeFromDoc(d); if (o) out.push(o); });
        if (j.nextPageToken) page(j.nextPageToken); else cb(out);
      }).catch(function () { cb(out); });
    }
    page('');
  }

  /* الوثيقة القديمة (كل المكاتب بمصفوفة وحدة) — للهجرة فقط */
  function readOld(cb) {
    fetch(OLD_URL, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.fields || !j.fields.data) { cb(null); return; }
      cb(parse(j.fields.data.stringValue));
    }).catch(function () { cb(null); });
  }

  /* كتابة مكتب واحد فقط */
  function putOne(o, cb) {
    var body = JSON.stringify({
      fields: {
        data: { stringValue: JSON.stringify(o) },
        pending: { booleanValue: o.pending === true },
        appKey: { stringValue: APP_KEY },
        updatedAt: { integerValue: String(Date.now()) }
      }
    });
    var hdr = { 'Content-Type': 'application/json' };
    var tk = '';
    try { tk = localStorage.getItem('sarrafat_uid_token') || ''; } catch (e) {}
    if (tk) hdr['Authorization'] = 'Bearer ' + tk;
    fetch(COL_URL + '/' + docId(o.id) + Q, {
      method: 'PATCH',
      headers: hdr,
      body: body
    }).then(function (r) { if (cb) cb(r.ok); }).catch(function () { if (cb) cb(false); });
  }

  function snapshot(list) {
    var m = {};
    (list || []).forEach(function (o) { if (o && o.id) m[o.id] = JSON.stringify(o); });
    return m;
  }

  var lastPushed = null;   /* id -> آخر نسخة متزامنة مع السحابة */
  var pushing = false, again = false;

  function pushNow() {
    if (!lastPushed) lastPushed = {};
    if (pushing) { again = true; return; }
    var list = readLocal(), todo = [];
    list.forEach(function (o) {
      if (!o || !o.id) return;
      var j = JSON.stringify(o);
      if (lastPushed[o.id] !== j) todo.push([o, j]);
    });
    if (!todo.length) return;
    pushing = true;
    var i = 0;
    function next() {
      if (i >= todo.length) {
        pushing = false;
        if (again) { again = false; pushNow(); }
        return;
      }
      var pair = todo[i++];
      putOne(pair[0], function (ok) {
        if (ok) lastPushed[pair[0].id] = pair[1];
        next();
      });
    }
    next();
  }

  var t = null;
  localStorage.setItem = function (k, v) {
    origSet(k, v);
    if (k === LS_KEY) {
      clearTimeout(t);
      t = setTimeout(pushNow, 300);
    }
  };

  function unsynced(list) {
    if (!lastPushed) return false;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (!o || !o.id) continue;
      if (lastPushed[o.id] !== JSON.stringify(o)) return true;
    }
    return false;
  }

  var firstPull = true;
  function pull(reloadIfChanged) {
    readRemote(function (remote) {
      var localList = readLocal();
      var merged = merge(localList, remote || []);
      if (firstPull) { firstPull = false; lastPushed = snapshot(remote || []); }
      var flag = 'sarrafat_sync_reload';
      if (JSON.stringify(merged) !== JSON.stringify(localList)) {
        writeLocal(merged);
        if (unsynced(merged)) pushNow();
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
        if (unsynced(merged)) pushNow();
      }
    });
  }

  /* هجرة الوثيقة القديمة (مرة وحدة) ثم أول سحب من المجموعة الجديدة */
  readOld(function (olds) {
    if (olds && olds.length) {
      var local = readLocal();
      var m = merge(local, olds);
      if (JSON.stringify(m) !== JSON.stringify(local)) writeLocal(m);
    }
    pull(true);
  });

  setInterval(function () { pull(true); }, 60000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') pull(true);
  });

  /* سعر السوق العراقي للدولار (دينار لكل 100$) = متوسط أسعار البيع لفئة 100$ عند الصيرفات */
  function marketUsd100() {
    try {
      var list = readLocal(), sum = 0, n = 0;
      (list || []).forEach(function (o) {
        if (!o || o.deleted || o.banned || o.active === false || o.pending || o.rejected) return;
        (o.entries || []).forEach(function (e) {
          if (e && String(e.d) === "100" && Number(e.sell) > 500) { sum += Number(e.sell); n++; }
        });
      });
      return n ? Math.round(sum / n) : null;
    } catch (e) { return null; }
  }

  window.SarrafatSync = { pull: pull, push: pushNow, readRemote: readRemote, merge: merge, marketUsd100: marketUsd100 };
})();
