// Tonight's moves preview: every 20 minutes, works out what tonight's moves would be if prices stayed where they are now,
// with the same forecast code and rules as the daily plan (moves.mjs), measured from today's plan, against what you hold right now.
// Keeps the day's snapshots so the dashboard can tell which moves have pointed the same way for hours ("steady").
// Writes out/preview.json (locked with the Torn key) for the "live" branch; keeps its state in preview-state.json between rounds.
import fs from 'fs';
{const f0=globalThis.fetch;globalThis.fetch=(u,o={})=>f0(u,{...o,signal:o.signal||AbortSignal.timeout(+process.env.FETCH_TIMEOUT||30000)})}  // no web request waits more than 30 seconds: a stalled connection fails, and the next round tries again
const KEY=process.env.TORN_KEY,TORN=process.env.TORN_BASE||'https://api.torn.com/',TSY=process.env.TORNSY_BASE||'https://tornsy.com/api/',EVERY=+(process.env.PREVIEW_EVERY||1200);
const HZ=10,POLICY=n=>({N:n,power:n>1?2:0,bonus:0,ema:5,band:.12,part:.6});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const now=+(process.env.NOW_TS||Date.now()/1e3),today=Math.floor(now/86400)*86400;
if(!KEY)process.exit?.(0);
const FUNDCORE=new Function(fs.readFileSync('.github/scripts/fundcore.js','utf8')+'\nreturn FUNDCORE;')();
fs.mkdirSync('out',{recursive:true});
let ST=null;try{ST=JSON.parse(fs.readFileSync('preview-state.json','utf8'))}catch(e){}
if(!ST&&!process.env.NOW_TS){try{const r=await fetch('https://raw.githubusercontent.com/'+(process.env.GITHUB_REPOSITORY||'Zynfire/darkfire-stonks')+'/live/preview.json?t='+Date.now());if(r.ok)ST=await FUNDCORE.unlock(await r.json(),KEY)}catch(e){}}
const out=async()=>{const p={...ST};delete p.series;fs.writeFileSync('out/preview.json',JSON.stringify(await FUNDCORE.lock(p,KEY)))};
if(ST&&ST.snaps&&ST.snaps.length&&now-ST.snaps.at(-1).at/1e3<EVERY&&!process.env.PREVIEW_FORCE&&fs.existsSync('proj-state.json')){await out();process.exit?.(0)}
async function api(q){
  for(let k=0;k<4;k++){let j;try{j=await (await fetch(TORN+q+(q.includes('?')?'&':'?')+'key='+KEY)).json()}catch(e){await sleep(5000);continue}
    if(j.error){if(j.error.code===5||j.error.code===9){await sleep(15000);continue}throw new Error('Torn API error '+j.error.code+': '+j.error.error)}return j}
  throw new Error('Torn API not reachable')}
async function tornsy(ac){for(let k=0;k<5;k++){try{const j=await (await fetch(`${TSY}${ac.toLowerCase()}?interval=d1&limit=2000`)).json();return(j.data||[]).map(x=>[+x[0],+x[4],+x[5]])}catch(e){await sleep(3000*(k+1))}}return[]}
const dir=['dashboard',...fs.readdirSync('.').filter(d=>d.startsWith('fund-'))].find(d=>fs.existsSync(d+'/index.html'));
const html=fs.readFileSync(dir+'/index.html','utf8');
const i=html.indexOf('const ENGINE=(()=>{'),j=html.indexOf('})();',html.indexOf('return{FEATS,panel,features,design,run,weights,sim,smooth,applyBand,partial,anchor,follow};',i))+5;
const ENGINE=new Function(html.slice(i,j)+'\nreturn ENGINE;')();
let SET={};try{SET=(await FUNDCORE.unlock(JSON.parse(fs.readFileSync('investors/records.json','utf8')),KEY)).settings||{}}catch(e){}
const RES0=(SET.tst_res&&SET.tst_res.v)||JSON.parse(html.match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":')),N=+((SET.tst_N&&SET.tst_N.v)||3);
let H={days:[]};try{H=await FUNDCORE.unlock(JSON.parse(fs.readFileSync('investors/moves.json','utf8')),KEY)}catch(e){}
const plan=H.days.at(-1)||null;  // today's plan (or the latest one)
const market=(await api('torn/?selections=stocks')).stocks||{},mine=(await api('user/?selections=stocks')).stocks||{};
const byAcr={},px={},tot={};for(const m of Object.values(market)){byAcr[m.acronym]=m;px[m.acronym]=+m.current_price;tot[m.acronym]=+m.total_shares}
const pos={},hold={};let pool=0;
for(const s of Object.values(mine)){const m=market[s.stock_id];if(!m)continue;const sh=Math.max(0,(+s.total_shares||0)-(RES0[m.acronym]||0));if(sh>0){pos[m.acronym]={sh,v:sh*px[m.acronym]};hold[m.acronym]=sh;pool+=sh*px[m.acronym]}}
// price history: completed days (fetched once a day), plus today so far at the current price, as if the day closed now
if(!ST||ST.day!==today||!ST.series){const series={},acs=[...Object.keys(byAcr),'TCSE'];let q=0;
  await Promise.all(Array.from({length:4},async()=>{while(q<acs.length){const a=acs[q++];series[a]=(await tornsy(a)).filter(r=>r[0]<today);await sleep(300)}}));
  ST={day:today,series,snaps:(ST&&ST.day===today&&ST.snaps)||[]}}
// for the "Projected net ROI" on the public page (live.mjs turns it into one number each minute): each stock's expected 10-day change and the
// backtest's typical month, from completed days only, exactly like the dashboard's Fund tab. Changes once a day; this file is never published.
{let old=null;try{old=JSON.parse(fs.readFileSync('proj-state.json','utf8'))}catch(e){}
  if(!old||old.day!==today||old.N!==N){try{const p=ENGINE.panel(ST.series);p.F=ENGINE.features(p);p.X=ENGINE.design(p,p.F);const e=ENGINE.run(p,{H:HZ,policy:POLICY(3),F:p.F,X:p.X}),sp=ENGINE.smooth(e.pred,5),s=sp[p.n-1]||[],exp={};
    p.acs.forEach((a,k)=>{const v=s[k];if(v!=null&&!isNaN(v))exp[a]=e.ca+e.cb*v});const r=ENGINE.sim(p,sp,p.T[p.n-1]-365*86400,Infinity,POLICY(N));
    if(Object.keys(exp).length)fs.writeFileSync('proj-state.json',JSON.stringify({day:today,N,exp,mo:r?r.mo:0}))}catch(e){console.log('projection: '+e.message)}}}
const series={};for(const[a,r]of Object.entries(ST.series)){series[a]=r.slice();if(px[a]>0)series[a].push([today,px[a],tot[a]||(r.at(-1)||[])[2]||0])}
const P=ENGINE.panel(series);P.F=ENGINE.features(P);P.X=ENGINE.design(P,P.F);
const Eg=ENGINE.run(P,{H:HZ,policy:POLICY(3),F:P.F,X:P.X});Eg.sp=ENGINE.smooth(Eg.pred,5);
const sc0=Eg.sp[P.n-1]||[],L=[];P.acs.forEach((a,k)=>{const v=sc0[k];if(v==null||isNaN(v)||!(px[a]>0))return;L.push({acr:a,i:k,score:v,exp:Eg.ca+Eg.cb*v})});L.sort((a,b)=>b.score-a.score);
const A=ENGINE.anchor(plan,px,pool),w=new Array(P.N).fill(0),held=new Array(P.N).fill(false),sc=new Array(P.N).fill(NaN);
L.forEach(x=>{sc[x.i]=x.score;const s=A?A[x.acr]:(pos[x.acr]?pos[x.acr].sh:0);if(s>0&&pool>0){w[x.i]=s*px[x.acr]/pool;held[x.i]=true}});
const pol=POLICY(N),ideal=ENGINE.weights(sc,held,pol);let tw=ENGINE.applyBand(w,ideal,pol.band);tw=ENGINE.partial(w,tw,pol.part,pol.band);
const cw=new Array(P.N).fill(0);if(pool>0)L.forEach(x=>{if(pos[x.acr])cw[x.i]=pos[x.acr].v/pool});const tw0=tw;tw=ENGINE.follow(w,tw,cw);
const tr=[],twm={},idm={};
for(const x of L){if(tw[x.i]>0)twm[x.acr]=+tw[x.i].toFixed(5);if(ideal[x.i]>0)idm[x.acr]=+ideal[x.i].toFixed(5);const p0=px[x.acr],p=pos[x.acr],cur=p?p.v:0,d=tw[x.i]*pool-cur;
  if(!pool||!p0||Math.abs(d)<Math.max(5e7,pool*.002,p0))continue;
  if(d<0){const sh=Math.min(p.sh,Math.ceil(-d/p0));tr.push({acr:x.acr,act:'SELL',sh,v:sh*p0,exp:+x.exp.toFixed(5)})}else{const sh=Math.floor(d/p0);tr.push({acr:x.acr,act:'BUY',sh,v:sh*p0,exp:+x.exp.toFixed(5)})}}
tr.sort((a,b)=>(a.act==='SELL'?0:1)-(b.act==='SELL'?0:1)||b.v-a.v);
{const avail=tr.filter(t=>t.act==='SELL').reduce((a,t)=>a+t.v*.999,0),want=tr.filter(t=>t.act==='BUY').reduce((a,t)=>a+t.v,0);
 if(want>avail&&want>0&&avail>0)for(const t of tr)if(t.act==='BUY'){const p0=t.v/Math.max(1,t.sh);t.sh=Math.floor(t.sh*avail/want);t.v=t.sh*p0}}
const top=L.slice(0,6).map(x=>({acr:x.acr,exp:+x.exp.toFixed(5)}));
ST.snaps=ST.snaps.filter(s=>now-s.at/1e3<36*3600);ST.snaps.push({at:Math.round(now*1e3),pool:Math.round(pool),hold,px,tw:twm,ideal:idm,top,tr:tr.filter(t=>t.sh>0),planDay:plan?plan.day:null,cut:L.filter(x=>tw0[x.i]<w[x.i]-1e-9).map(x=>x.acr),grow:L.filter(x=>tw0[x.i]>w[x.i]+1e-9).map(x=>x.acr)});
fs.writeFileSync('preview-state.json',JSON.stringify(ST));
await out();
console.log(`Preview: ${ST.snaps.at(-1).tr.map(t=>t.act+' '+t.acr).join(', ')||'no moves'}`);
