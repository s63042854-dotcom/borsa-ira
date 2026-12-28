// ============================================================
//  البورصة العراقية العالمية — Cloudflare Worker لإشعارات Push
//  يُنشأ كـ Worker منفصل (مثلاً: borsa-push) ويُلصق كوده،
//  ثم يُستدعى على الرابط: https://<name>.<sub>.workers.dev/go
//  يقرأ آخر سعر من devices/usd_rates_cache، وإذا تغيّر ≥ 100 دينار
//  يرسل إشعاراً لكل المشتركين في push_subs.
// ============================================================

const KEY = 'tajone_db2943d55314c7186478117f6c0ca83387c0';
const FS = 'https://firestore.googleapis.com/v1/projects/iraq-stock-b3561-6e5df/databases/(default)/documents';
const VAPID_PUB = 'BEJOZlpJtT26dqmafz-QUZoZf4wxzw7mUu4P9M74DGMe9ZJDTR-XKYmiSTJdZ8pIB9DVBn0Q_riiuv2guyRFDBc';
const VAPID_PRIV = 'TbvwnDXqhvLDxQTCUw38Lh_JbvgVL7vsHZwkCkMdkf0';
const VAPID_SUB = 'mailto:salahcyber2026@gmail.com';
const THRESHOLD = 100; // أدنى تغيير يستحق الإشعار (دينار)

function b64u(buf) {
  let s = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function u8(str) { return new TextEncoder().encode(str); }

async function vapidJwt(aud) {
  const pub = Uint8Array.from(atob(VAPID_PUB.replace(/-/g, '+').replace(/_/g, '/') + '=='), c => c.charCodeAt(0));
  const x = b64u(pub.slice(1, 33));
  const y = b64u(pub.slice(33, 65));
  const key = await crypto.subtle.importKey('jwk',
    { kty: 'EC', crv: 'P-256', x, y, d: VAPID_PRIV, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(u8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(u8(JSON.stringify({
    aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: VAPID_SUB
  })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, u8(head + '.' + body));
  return head + '.' + body + '.' + b64u(sig);
}

async function sendPush(sub) {
  const url = new URL(sub.endpoint);
  const jwt = await vapidJwt(url.origin);
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'TTL': '3600',
      'Authorization': 'vapid t=' + jwt + ', k=' + VAPID_PUB
    }
  });
  return r.status;
}

async function getPrice() {
  const r = await fetch(FS + '/devices/usd_rates_cache?key=' + KEY, { cf: { cacheTtl: 0 } });
  const j = await r.json();
  const f = (j && j.fields) || {};
  const v = f.sell && (f.sell.integerValue || f.sell.doubleValue);
  return parseInt(v || 0, 10) || 0;
}

async function getSubs() {
  const r = await fetch(FS + '/push_subs?pageSize=300&key=' + KEY, { cf: { cacheTtl: 0 } });
  const j = await r.json();
  const docs = (j && j.documents) || [];
  const out = [];
  for (const d of docs) {
    try {
      const s = d.fields && d.fields.sub && d.fields.sub.stringValue;
      if (s) out.push(JSON.parse(s));
    } catch (e) { }
  }
  return out;
}

async function setState(sell, at) {
  await fetch(FS + '/devices/push_state?key=' + KEY, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        appKey: { stringValue: KEY },
        sell: { integerValue: String(sell) },
        at: { integerValue: String(at) }
      }
    })
  });
}

async function check() {
  const sell = await getPrice();
  if (!sell) return 'no-price';
  let last = 0;
  try {
    const r = await fetch(FS + '/devices/push_state?key=' + KEY, { cf: { cacheTtl: 0 } });
    const j = await r.json();
    last = parseInt((j.fields && j.fields.sell && j.fields.sell.integerValue) || 0, 10) || 0;
  } catch (e) { }
  if (!last) { await setState(sell, Date.now()); return 'init'; }
  if (Math.abs(sell - last) < THRESHOLD) return 'no-change';
  const subs = await getSubs();
  let ok = 0;
  for (const s of subs) {
    try { const st = await sendPush(s); if (st >= 200 && st < 300) ok++; } catch (e) { }
  }
  await setState(sell, Date.now());
  return 'sent:' + ok + '/' + subs.length + ' ' + last + '->' + sell;
}

export default {
  async fetch(request, env, ctx) {
    const res = check().then(t => new Response('push ' + t, { headers: { 'content-type': 'text/plain; charset=utf-8' } }))
      .catch(e => new Response('push error ' + e.message, { status: 500 }));
    return res;
  }
};
