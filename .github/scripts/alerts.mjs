// Hourly: runs the same forecast as the dashboard's Terminal tab and sends a Discord message
// when the suggested trades change. Uses the dashboard's own forecast code so the two always agree.
import fs from 'fs';
const KEY=process.env.TORN_KEY,HOOK=process.env.DISCORD_WEBHOOK,TORN=process.env.TORN_BASE||'https://api.torn.com/',TSY=process.env.TORNSY_BASE||'https://tornsy.com/api/';
const N0=+(process.env.PICKS_N||3),STATE='alert-state/last.json';
if(!KEY||!HOOK){console.log('TORN_KEY or DISCORD_WEBHOOK secret not set yet; nothing to do.');process.exit(0)}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// the forecast code and dividend-share list, taken from the dashboard page in this repo
const dir=fs.readdirSync('.').find(d=>d.startsWith('fund-')&&fs.existsSync(d+'/index.html'));
const html=fs.readFileSync(dir+'/index.html','utf8'),DASH='https://zynfire.github.io/darkfire-stonks/'+dir+'/';
const i=html.indexOf('const ENGINE=(()=>{'),j=html.indexOf('})();',html.indexOf('return{FEATS,panel,features,design,run,weights,sim,smooth,applyBand};',i))+5;
const ENGINE=new Function(html.slice(i,j)+'\nreturn ENGINE;')();
const RES_BUILTIN=JSON.parse(html.match(/const RES_BUILTIN=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
// settings synced from the dashboard (dividend list, number of stocks), read from the locked records
let SET={};try{const FUNDCORE=new Function(fs.readFileSync('.github/scripts/fundcore.js','utf8')+'\nreturn FUNDCORE;')();SET=(await FUNDCORE.unlock(JSON.parse(fs.readFileSync('investors/records.json','utf8')),KEY)).settings||{}}catch(e){}
const RES0=(SET.tst_res&&SET.tst_res.v)||RES_BUILTIN,N=+((SET.tst_N&&SET.tst_N.v)||N0);
const HZ=10,POLICY=n=>({N:n,power:n>1?2:0,bonus:0,ema:5,band:.12});

async function api(q){
  for(let k=0;k<4;k++){
    let j;try{j=await (await fetch(TORN+q+(q.includes('?')?'&':'?')+'key='+KEY)).json()}catch(e){await sleep(5000);continue}
    if(j.error){if(j.error.code===5||j.error.code===9){await sleep(15000);continue}throw new Error('Torn API error '+j.error.code+': '+j.error.error)}
    return j;
  }
  throw new Error('Torn API not reachable');
}
async function tornsy(ac){
  for(let k=0;k<5;k++){try{const j=await (await fetch(`${TSY}${ac.toLowerCase()}?interval=d1&limit=2000`)).json();return(j.data||[]).map(x=>[+x[0],+x[4],+x[5]])}catch(e){await sleep(3000*(k+1))}}
  return[];
}
const market=(await api('torn/?selections=stocks')).stocks||{},mine=(await api('user/?selections=stocks')).stocks||{};
const byAcr={};for(const m of Object.values(market))byAcr[m.acronym]=m;
// trading pool: shares above the dividend blocks
const pos={};let pool=0;
for(const s of Object.values(mine)){const m=market[s.stock_id];if(!m)continue;const sh=Math.max(0,(+s.total_shares||0)-(RES0[m.acronym]||0)),px=+m.current_price;if(sh>0){pos[m.acronym]={sh,v:sh*px};pool+=sh*px}}
// price history plus today's live price
const series={},acs=[...Object.keys(byAcr),'TCSE'],today=Math.floor(Date.now()/864e5)*86400;let q=0;
await Promise.all(Array.from({length:4},async()=>{while(q<acs.length){const a=acs[q++];const rows=await tornsy(a);const m=byAcr[a],px=m?+m.current_price:NaN;
  series[a]=rows.filter(r=>r[0]<today);await sleep(300)}}));  // completed days only, same as the dashboard
const P=ENGINE.panel(series);P.F=ENGINE.features(P);P.X=ENGINE.design(P,P.F);
const E=ENGINE.run(P,{H:HZ,policy:POLICY(3),F:P.F,X:P.X});E.sp=ENGINE.smooth(E.pred,5);
const tl=P.n-1,sc0=E.sp[tl]||[],L=[];
P.acs.forEach((a,k)=>{const v=sc0[k];if(v==null||isNaN(v))return;L.push({acr:a,i:k,score:v,exp:E.ca+E.cb*v})});
L.sort((a,b)=>b.score-a.score);
const w=new Array(P.N).fill(0),held=new Array(P.N).fill(false),sc=new Array(P.N).fill(NaN);
L.forEach(x=>{sc[x.i]=x.score;const p=pos[x.acr];if(p&&p.v>0&&pool>0){w[x.i]=p.v/pool;held[x.i]=true}});
const pol=POLICY(N);let tw=ENGINE.weights(sc,held,pol);tw=ENGINE.applyBand(w,tw,pol.band);
const tr=[];
for(const x of L){const m=byAcr[x.acr];if(!m)continue;const px=+m.current_price,p=pos[x.acr],cur=p?p.v:0,amt=tw[x.i]*pool,d=amt-cur;
  if(!pool||Math.abs(d)<px)continue;
  if(d<0)tr.push({acr:x.acr,act:'SELL',sh:Math.min(p.sh,Math.ceil(-d/px)),v:Math.min(p.sh,Math.ceil(-d/px))*px,exp:x.exp,amt});
  else tr.push({acr:x.acr,act:'BUY',sh:Math.floor(d/px),v:Math.floor(d/px)*px,exp:x.exp,amt})}
tr.sort((a,b)=>(a.act==='SELL'?0:1)-(b.act==='SELL'?0:1)||b.v-a.v);
// buys can't spend more than the sales bring in
{const avail=tr.filter(t=>t.act==='SELL').reduce((a,t)=>a+t.v*.999,0),want=tr.filter(t=>t.act==='BUY').reduce((a,t)=>a+t.v,0);
 if(want>avail&&want>0)for(const t of tr)if(t.act==='BUY'){const px=t.v/Math.max(1,t.sh);t.sh=Math.floor(t.sh*avail/want);t.v=t.sh*px}}
// once a day: send the day's moves (if any), never twice on the same day
const day=new Date(today*1e3).toISOString().slice(0,10);
let prev={};try{prev=JSON.parse(fs.readFileSync(STATE,'utf8'))}catch(e){}
fs.mkdirSync('alert-state',{recursive:true});
console.log(`Moves for ${day}: ${tr.map(t=>t.act+' '+t.acr).join(', ')||'none'} (last alert: ${prev.day||'none'})`);
if(prev.day===day){process.exit(0)}
if(!tr.length){fs.writeFileSync(STATE,JSON.stringify({day,sent:false}));process.exit(0)}
const big=v=>{const a=Math.abs(v);return'$'+(a>=1e9?(a/1e9).toFixed(2)+'b':a>=1e6?(a/1e6).toFixed(1)+'m':Math.round(a).toLocaleString('en-US'))};
const pc=v=>(v>=0?'+':'')+(v*100).toFixed(2)+'%';
let msg;
if(!tr.length)msg=`**39th Street Stock Fund** · Your holdings now match the forecast. Nothing to trade.`;
else{
  const lines=tr.map(t=>`${t.act==='SELL'?'🔴 **SELL**':'🟢 **BUY**'} ${t.sh.toLocaleString('en-US')} ${t.acr} (about ${big(t.v)})${t.act==='BUY'?` · forecast ${pc(t.exp)} over ${HZ} days`:''}`);
  const fee=tr.filter(t=>t.act==='SELL').reduce((a,t)=>a+t.v*.001,0);
  const tg=L.filter(x=>tw[x.i]>0).map(x=>`${x.acr} ${Math.round(tw[x.i]*100)}%`).join(', ');
  msg=`**39th Street Stock Fund · moves for ${new Date(today*1e3).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})}**\n${lines.join('\n')}\nTargets: ${tg} of your ${big(pool)} trading pool. Sell first, then buy. Sell fees about ${big(fee)}.${DASH?`\n<${DASH}#picks>`:''}`;
}
const r=await fetch(HOOK,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'39th Street Stock Fund',content:msg.slice(0,1990)})});
if(!r.ok)throw new Error('Discord said '+r.status);
fs.writeFileSync(STATE,JSON.stringify({day,sent:true,at:Date.now()}));
console.log('Alert sent.');
