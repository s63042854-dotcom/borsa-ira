// بورصة العراق العالمية — Worker v8
// الفكرة: سعر حقيقي لكل مدينة (بغداد من مصدر بغداد، أربيل من مصدر أربيل) بدل التقدير،
// مع سلسلة أولويات لكل مدينة: usdiqd ← xeiqd ← قمر (أساس + فروق تقديرية).
// شرطان: (1) لا نقبل سعراً أقدم من 24 ساعة، (2) بغداد لا تكون أقل من أربيل — عندها نرفض ونرجع للتقدير.
const QAMAR_URL = 'https://qamaralfajr.com/production/exchange_rates.php';
const USDIQD_URL = 'https://usdiqd.com/ar/';
const XEI_URL = 'https://xeiqd.com/';
const MAX_AGE = 24 * 3600 * 1000;

const CURRENCY_MAP = { 'currency-1': 'IQD', 'currency-4': 'EUR', 'currency-5': 'GBP', 'currency-6': 'TRY', 'currency-24': 'IRR', 'currency-25': 'NOK', 'currency-26': 'SEK', 'currency-27': 'JOD', 'currency-28': 'SAR', 'currency-29': 'AED', 'currency-30': 'CAD', 'currency-31': 'AUD', 'currency-32': 'CHF', 'currency-33': 'DKK', 'currency-34': 'QAR', 'currency-35': 'KWD' };
const CITY = { baghdad: 'baghdad', erbil: 'erbil', basra: 'basra', slemani: 'sulaymaniyah', duhok: 'duhok', kirkuk: 'kirkuk', musil: 'nineveh', najaf: 'najaf', karbala: 'karbala' };
// أسماء المدن في المواقع العربية ← مفاتيحنا
const AR_CITY = { 'بغداد': 'baghdad', 'أربيل': 'erbil', 'اربيل': 'erbil', 'البصرة': 'basra', 'السليمانية': 'sulaymaniyah', 'دهوك': 'duhok', 'كركوك': 'kirkuk', 'الموصل': 'nineveh', 'النجف': 'najaf', 'كربلاء': 'karbala' };
// فروق قمر التقديرية (تُستخدم فقط عند غياب سعر حقيقي للمدينة)
const QAMAR_OFFSET = { baghdad: [0, 0], erbil: [-100, -150], basra: [0, -50], sulaymaniyah: [-100, -150], duhok: [-50, -100], kirkuk: [-50, -100], nineveh: [-50, -100], najaf: [-50, -100], karbala: [-50, -100] };

addEventListener('fetch', e => e.respondWith(handle(e.request)));

async function handle(request) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Content-Type': 'application/json' };
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  try {
    const [q, u, x] = await Promise.all([fromQamar(), fromUsdiqd(), fromXeiqd()]);
    const out = merge(q, u, x);
    if (!out) return new Response(JSON.stringify({ ok: false, error: 'no source' }), { status: 503, headers: cors });
    return new Response(JSON.stringify(out), { headers: { ...cors, 'Cache-Control': 'no-store' } });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: err.message }), { status: 502, headers: cors });
  }
}

function num(v) { return +(String(v).replace(/[^\d.]/g, '')); }

// ---------- 1) قمر: السعر الأساسي + قائمة العملات ----------
async function fromQamar() {
  try {
    const res = await fetch(QAMAR_URL, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow' });
    const html = await res.text(); const rates = {}; const re = /data-qamar-rate-key='([^']+)'[^>]*data-qamar-rate-value='([^']+)'/g; let m;
    while ((m = re.exec(html)) !== null) rates[m[1]] = num(m[2]);
    const sell = rates['currency-1-sell'], buy = rates['currency-1-buy'];
    if (!(sell > 500 && buy > 500)) return null;
    const cur = [];
    for (const [id, code] of Object.entries(CURRENCY_MAP)) {
      if (id === 'currency-1') continue;
      const s = rates[id + '-sell'], b = rates[id + '-buy'];
      if (s !== undefined && b !== undefined) cur.push({ name: code, sell: String(s), buy: String(b) });
    }
    return { sell, buy, currencies: cur, ts: Date.now() };
  } catch (e) { return null; }
}

// ---------- 2) usdiqd.com: سعر السوق لكل مدينة (محدّث كل 5 دقائق) ----------
async function fromUsdiqd() {
  try {
    const res = await fetch(USDIQD_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const html = await res.text();
    const pm = html.match(/نُشر\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(\d{1,2}):(\d{2})/);
    let at = Date.now();
    if (pm) {
      // بتوقيت بغداد (+03:00)
      at = Date.parse(`${pm[3]}-${pm[2].padStart(2, '0')}-${pm[1].padStart(2, '0')}T${pm[4].padStart(2, '0')}:${pm[5]}:00+03:00`);
    }
    const cities = {};
    const re = /<td class="cn">([^<]+)<\/td>\s*<td class="n num">\s*([\d,]+)/g; let m;
    while ((m = re.exec(html)) !== null) {
      const key = AR_CITY[m[1].trim()];
      if (!key) continue;
      const v = num(m[2]);
      if (!(v > 500)) continue;
      cities[key] = { sell: v, buy: v - 250, at: at, src: 'usdiqd' };
    }
    if (!Object.keys(cities).length) return null;
    if (Date.now() - at > MAX_AGE) return null;   // قديم ← نرفضه
    return cities;
  } catch (e) { return null; }
}

// ---------- 3) xeiqd.com: احتياط ثاني ----------
async function fromXeiqd() {
  try {
    const res = await fetch(XEI_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const html = await res.text(); const cities = {}, now = Date.now();
    for (const ch of html.split('data-panel="').slice(1)) {
      const key = ch.split('"')[0]; if (!CITY[key]) continue;
      const s = ch.match(/>بيع<\/p>[\s\S]*?class="num[^"]*">([\d,]+)</), b = ch.match(/>شراء<\/p>[\s\S]*?class="num[^"]*">([\d,]+)</);
      if (!s || !b) continue;
      const t = ch.match(/<time\s+datetime="([^"]+)"/); const at = t ? Date.parse(t[1]) : now;
      if (now - at > MAX_AGE) continue;                 // أقدم من 24 ساعة ← نتجاهله
      let sell = num(s[1]), buy = num(b[1]);
      if (sell < buy) { const tmp = sell; sell = buy; buy = tmp; }
      cities[CITY[key]] = { sell: sell, buy: sell - 250, at: at, src: 'xeiqd' };
    }
    return Object.keys(cities).length ? cities : null;
  } catch (e) { return null; }
}

// ---------- الدمج ----------
function merge(q, u, x) {
  if (!q && !u && !x) return null;
  const cities = {};
  const keys = Object.keys(QAMAR_OFFSET);
  for (const k of keys) {
    const real = (u && u[k]) || (x && x[k]) || null;
    if (real) { cities[k] = { ...real }; continue; }
    if (!q) continue;
    const off = QAMAR_OFFSET[k] || [0, 0];
    cities[k] = { sell: q.sell + off[0], buy: q.buy + off[1], at: q.ts, src: 'qamar-est' };
  }
  // شرط السلامة: بغداد لا تصير أقل من أربيل
  if (cities.baghdad && cities.erbil && cities.baghdad.sell < cities.erbil.sell - 50) {
    cities.baghdad.src = 'qamar-est';
    cities.baghdad.sell = cities.erbil.sell; cities.baghdad.buy = cities.erbil.sell - 250;
  }
  const base = cities.baghdad;
  if (!base) return null;
  return {
    ok: true,
    source: base.src,
    sell: base.sell,
    buy: base.buy,
    currencies: q ? q.currencies : [],
    tg: { ok: true, source: base.src, updatedAt: new Date(base.at).toISOString(), localCities: cities },
    ts: Date.now(),
  };
}
