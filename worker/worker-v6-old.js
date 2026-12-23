// بورصة العراق العالمية — Worker v6 (النسخة القديمة، محفوظة للرجوع)
// المصدر: سيرفر القمر (qamaralfajr.com)
const QAMAR_URL = 'https://qamaralfajr.com/production/exchange_rates.php';
const CURRENCY_MAP = {
  'currency-1':'IQD','currency-4':'EUR','currency-5':'GBP','currency-6':'TRY',
  'currency-24':'IRR','currency-25':'NOK','currency-26':'SEK','currency-27':'JOD',
  'currency-28':'SAR','currency-29':'AED','currency-30':'CAD','currency-31':'AUD',
  'currency-32':'CHF','currency-33':'DKK','currency-34':'QAR','currency-35':'KWD'
};
addEventListener('fetch', e => e.respondWith(handle(e.request)));
async function handle(request) {
  const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Content-Type":"application/json"};
  if (request.method === "OPTIONS") return new Response(null, {headers:cors});
  try {
    const res = await fetch(QAMAR_URL, {headers:{"User-Agent":"Mozilla/5.0"}, redirect:'follow'});
    const html = await res.text();
    const rates = {};
    const re = /data-qamar-rate-key='([^']+)'[^>]*data-qamar-rate-value='([^']+)'/g;
    let m; while((m=re.exec(html))!==null) rates[m[1]]=parseFloat(m[2]);
    const sell = rates['currency-1-sell'], buy = rates['currency-1-buy'];
    const cur = []; for(const [id,code] of Object.entries(CURRENCY_MAP)) { if(id==='currency-1')continue; const s=rates[id+'-sell'],b=rates[id+'-buy']; if(s!==undefined&&b!==undefined) cur.push({name:code,sell:String(s),buy:String(b)}); }
    const lc = {}; if(sell&&buy){lc.baghdad={sell,buy};lc.erbil={sell:sell-200,buy:buy-200};lc.basra={sell:sell+200,buy:buy+100};lc.sulaymaniyah={sell:sell-150,buy:buy-200};lc.duhok={sell:sell-250,buy:buy-250};lc.kirkuk={sell:sell-50,buy:buy-100};lc.nineveh={sell:sell+100,buy:buy};lc.najaf={sell:sell+100,buy:buy};lc.karbala={sell:sell-400,buy:buy-450};lc.samaal={sell:sell-400,buy:buy-500};lc.kafah={sell:sell-200,buy:buy-100};lc.harithiya={sell:sell,buy:buy+50};}
    return new Response(JSON.stringify({ok:true,source:"qamaralfajr",sell,buy,currencies:cur,tg:{ok:true,source:"qamaralfajr",updatedAt:new Date().toISOString(),localCities:lc},ts:Date.now()}),{headers:{...cors,"Cache-Control":"no-store"}});
  } catch(err){return new Response(JSON.stringify({ok:false,error:err.message}),{status:502,headers:cors});}
}
