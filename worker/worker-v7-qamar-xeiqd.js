// بورصة العراق العالمية — Worker v7 (قمر أولاً ← XEIQD إذا محجوب)
const QAMAR_URL='https://qamaralfajr.com/production/exchange_rates.php';
const XEI_URL='https://xeiqd.com/';
const CURRENCY_MAP={'currency-1':'IQD','currency-4':'EUR','currency-5':'GBP','currency-6':'TRY','currency-24':'IRR','currency-25':'NOK','currency-26':'SEK','currency-27':'JOD','currency-28':'SAR','currency-29':'AED','currency-30':'CAD','currency-31':'AUD','currency-32':'CHF','currency-33':'DKK','currency-34':'QAR','currency-35':'KWD'};
const CITY={baghdad:'baghdad',erbil:'erbil',basra:'basra',slemani:'sulaymaniyah',dohuk:'duhok',duhok:'duhok',kirkuk:'kirkuk',musil:'nineveh',najaf:'najaf',karbala:'karbala'};
addEventListener('fetch',e=>e.respondWith(handle(e.request)));
async function handle(request){
  const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type","Content-Type":"application/json"};
  if(request.method==="OPTIONS")return new Response(null,{headers:cors});
  try{
    const q=await fromQamar(); if(q)return json(q,cors);
    const x=await fromXeiqd(); if(x)return json(x,cors);
    return new Response(JSON.stringify({ok:false,error:"no source"}),{status:503,headers:cors});
  }catch(err){return new Response(JSON.stringify({ok:false,error:err.message}),{status:502,headers:cors});}
}
function json(o,cors){return new Response(JSON.stringify(o),{headers:{...cors,"Cache-Control":"no-store"}});}
async function fromQamar(){
  try{
    const res=await fetch(QAMAR_URL,{headers:{"User-Agent":"Mozilla/5.0"},redirect:'follow'});
    const html=await res.text(); const rates={};
    const re=/data-qamar-rate-key='([^']+)'[^>]*data-qamar-rate-value='([^']+)'/g; let m;
    while((m=re.exec(html))!==null)rates[m[1]]=parseFloat(m[2]);
    const sell=rates['currency-1-sell'],buy=rates['currency-1-buy'];
    if(!(sell>500&&buy>500))return null;
    const cur=[]; for(const [id,code] of Object.entries(CURRENCY_MAP)){ if(id==='currency-1')continue; const s=rates[id+'-sell'],b=rates[id+'-buy']; if(s!==undefined&&b!==undefined)cur.push({name:code,sell:String(s),buy:String(b)}); }
    const lc={baghdad:{sell,buy},erbil:{sell:sell-200,buy:buy-200},basra:{sell:sell+200,buy:buy+100},sulaymaniyah:{sell:sell-150,buy:buy-200},duhok:{sell:sell-250,buy:buy-250},kirkuk:{sell:sell-50,buy:buy-100},nineveh:{sell:sell+100,buy:buy},najaf:{sell:sell+100,buy:buy},karbala:{sell:sell-400,buy:buy-450}};
    return {ok:true,source:"qamaralfajr",sell,buy,currencies:cur,tg:{ok:true,source:"qamaralfajr",updatedAt:new Date().toISOString(),localCities:lc},ts:Date.now()};
  }catch(e){return null;}
}
async function fromXeiqd(){
  try{
    const res=await fetch(XEI_URL,{headers:{"User-Agent":"Mozilla/5.0"}});
    const html=await res.text();
    const cities={},now=Date.now();
    for(const ch of html.split('data-panel="').slice(1)){
      const key=ch.split('"')[0]; if(!CITY[key])continue;
      const s=ch.match(/>بيع<\/p>[\s\S]*?class="num[^"]*">([\d,]+)</), b=ch.match(/>شراء<\/p>[\s\S]*?class="num[^"]*">([\d,]+)</);
      if(!s||!b)continue;
      const t=ch.match(/<time\s+datetime="([^"]+)"/); const ts=t?Date.parse(t[1]):now;
      if(now-ts>864e5)continue;
      let sell=+s[1].replace(/,/g,''),buy=+b[1].replace(/,/g,'');
      if(sell<buy){const x=sell;sell=buy;buy=x;}
      cities[CITY[key]]={sell,buy:sell-250};
    }
    if(!cities.baghdad)return null;
    return {ok:true,source:"xeiqd",sell:cities.baghdad.sell,buy:cities.baghdad.buy,currencies:[],tg:{ok:true,source:"xeiqd",updatedAt:new Date().toISOString(),localCities:cities},ts:Date.now()};
  }catch(e){return null;}
}
