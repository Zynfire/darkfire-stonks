// Daily price history for the model: Tornsy first; if Tornsy doesn't answer this machine (it turns some GitHub machines away), our own recorder's
// history instead (the models branch, built from Torn's stock prices every minute by loop.py). Rows are [day, close, shares], completed days only.
import {gunzipSync} from 'zlib';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function dailyHistory(acs,today){
  const TSY=process.env.TORNSY_BASE||'https://tornsy.com/api/',REC=process.env.MODELS_RAW||'https://raw.githubusercontent.com/'+(process.env.GITHUB_REPOSITORY||'Zynfire/darkfire-stonks')+'/models/',wait=+(process.env.TORNSY_WAIT||3000);
  const one=async(ac,tries)=>{for(let k=0;k<tries;k++){try{const r=await fetch(`${TSY}${ac.toLowerCase()}?interval=d1&limit=2000`,{signal:AbortSignal.timeout(15000)}),j=await r.json();if((j.data||[]).length)return j.data.map(x=>[+x[0],+x[4],+x[5]])}catch(e){}if(k<tries-1)await sleep(wait*(k+1))}return null};
  const done=s=>Object.fromEntries(Object.entries(s).map(([a,r])=>[a,r.filter(x=>x[0]<today)]));
  const stocks=acs.filter(a=>a!=='TCSE'),probe=await one(stocks[0],2);
  if(probe){const out={[stocks[0]]:probe};let q=0,bad=0;const rest=acs.filter(a=>a!==stocks[0]);
    await Promise.all(Array.from({length:4},async()=>{while(q<rest.length&&!bad){const a=rest[q++],r=await one(a,3);if(r)out[a]=r;else if(a!=='TCSE')bad=1;await sleep(300)}}));
    if(!bad)return done(out)}
  const r=await fetch(REC+'prices.json.gz?t='+Date.now(),{signal:AbortSignal.timeout(60000)});if(!r.ok)throw new Error('no price history: Tornsy and our recorder both failed');
  const P=JSON.parse(gunzipSync(Buffer.from(await r.arrayBuffer())).toString()).d1||{},out={};
  for(const a of acs)if(P[a])out[a]=P[a].map(x=>[+x[0],+x[4],+x[5]]);
  const s=done(out),last=Math.max(0,...stocks.map(a=>s[a]?s[a].at(-1)[0]:0));
  if(stocks.some(a=>!s[a])||last<today-86400)throw new Error('our recorder\'s price history is incomplete or old; not guessing');
  console.log('price history: Tornsy not answering, used our own recorder');return s}
