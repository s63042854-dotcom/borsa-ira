/* سلسلة مصادر سعر الدولار — خط 1 المصدر الرئيسي ← خط 2 Worker ← خط 3 لقطة XEIQD ← خط 4 iqdrates ← آخر سعر محلي */
(function () {
  var WORKERS = [
    "https://restless-meadow-3eddborsa-iraq-proxy-main2.s63042854.workers.dev/rates",
    "https://wild-grass-e270borsa-iraq-proxy-backup.s63042854.workers.dev/rates"
  ];
  var CACHE_URL = "https://firestore.googleapis.com/v1/projects/iraq-stock-b3561-6e5df/databases/(default)/documents/devices/usd_rates_cache?key=" +
    atob("QUl6YVN5QXQzVlo3TVFfWkxnZ0xyY2g1WWlVeVBVYzRHV2lhR2dr");
  var ALT_URL = "https://iqdrates.com/commodities";

  function jget(u) {
    return fetch(u, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("http");
      return r.json();
    });
  }
  function valid(j) { if (j && j.ok && Number(j.sell) > 500) return j; throw new Error("invalid"); }


  /* المصدر الرئيسي (JSON): {source,data:[{name,sale,buy}]} */
  var QW_URL = "https://jolly-credit-2bb7.s63042854.workers.dev/";
  var QW_NAMES = { "دولار أمريكي": "USD", "يورو": "EUR", "باوند بريطاني": "GBP", "ليرة تركية": "TRY",
    "تومان إيراني": "IRR", "كرون نرويجي": "NOK", "كرون سويدي": "SEK", "دينار أردني": "JOD",
    "ريال سعودي": "SAR", "درهم إماراتي": "AED", "دولار كندي": "CAD", "دولار أسترالي": "AUD",
    "فرنك سويسري": "CHF", "كرون دنماركي": "DKK", "ريال قطري": "QAR", "دينار كويتي": "KWD" };
  function qnum(v) { return Math.round(parseFloat(String(v == null ? "" : v).replace(/[,\s]/g, "")) || 0); }
  function fromPrimaryNew() {
    return jget(QW_URL).then(function (j) {
      if (!j || !Array.isArray(j.data)) throw new Error("shape");
      var sell = 0, buy = 0, cur = [];
      j.data.forEach(function (r) {
        var code = QW_NAMES[String(r && r.name || "").trim()];
        var rs = String(r && r.sale == null ? "" : r.sale).replace(/[,\s]/g, "");
        var rb = String(r && r.buy == null ? "" : r.buy).replace(/[,\s]/g, "");
        var s = Math.round(parseFloat(rs) || 0), b = Math.round(parseFloat(rb) || 0);
        if (!code || !(s > 0)) return;
        if (code === "USD") { sell = s; buy = b; return; }
        cur.push({ name: code, sell: String(Number(rs)), buy: String(Number(rb)) });
      });
      if (!(sell > 500)) throw new Error("invalid");
      if (!(buy > 0)) buy = sell - 250;
      return { ok: true, source: "primary", sell: sell, buy: buy, currencies: cur,
        tg: { ok: true, source: "primary", updatedAt: new Date().toISOString() }, ts: Date.now() };
    });
  }
  function fromWorkers(i) {
    if (i >= WORKERS.length) return Promise.reject();
    return jget(WORKERS[i]).then(valid).catch(function () { return fromWorkers(i + 1); });
  }
  function fromCloud(allowStale) {
    return jget(CACHE_URL).then(function (j) {
      var s = j && j.fields && j.fields.data && j.fields.data.stringValue;
      var d = s ? JSON.parse(s) : null;
      if (!d || !(Number(d.sell) > 500)) return Promise.reject();
      if (!allowStale && d.ts && Date.now() - d.ts > 45 * 60 * 1000) return Promise.reject();
      return { ok: true, sell: Number(d.sell), buy: Number(d.buy) || Number(d.sell) - 250,
        currencies: d.currencies || [], tg: d.tg || {}, ts: d.ts || Date.now(), source: (d.tg && d.tg.source) || "cache" };
    }).catch(function () { return Promise.reject(); });
  }
  function fromAlt() {
    return jget(ALT_URL).then(function (j) {
      if (!j || !Array.isArray(j.series)) return Promise.reject();
      var bag = null;
      j.series.forEach(function (x) {
        if (String(x.key) === "usd_iqd_baghdad" && Number(x.value) > 500) bag = Number(x.value);
      });
      if (!bag) return Promise.reject();
      return { ok: true, sell: Math.round(bag), buy: Math.round(bag) - 250, currencies: [], tg: { ok: true, source: "iqdrates" }, ts: Date.now(), source: "iqdrates" };
    }).catch(function () { return Promise.reject(); });
  }
  function fromLocal() {
    try {
      var d = JSON.parse(localStorage.getItem("borsa_last_usd") || "null");
      if (d && Number(d.sell) > 500) return Promise.resolve({ ok: true, sell: Number(d.sell), buy: Number(d.buy) || Number(d.sell) - 250, currencies: [], tg: {}, ts: d.at || 0, source: "local" });
    } catch (e) {}
    return Promise.reject();
  }

  window.USDChain = {
    /* الخط 1 Worker ← الخط 2 لقطة سحابية حديثة ← الخط 3 iqdrates ← لقطة أقدم ← المحلي */
    get: function () {
      return fromPrimaryNew()
        .catch(fromWorkers)
        .catch(function () { return fromCloud(false); })
        .catch(fromAlt)
        .catch(function () { return fromCloud(true); })
        .catch(fromLocal);
    }
  };
})();
