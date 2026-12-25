// Once a day, just after Torn's midnight (00:10 UTC): works out the day's moves with the dashboard's own forecast code,
// logs them with your holdings and prices to investors/moves.json (locked with the Torn key, like the records) for the
// dashboard's Move history, and posts them to Discord when a DISCORD_WEBHOOK secret is set (only on days with trades).
import fs from 'fs';
import {dailyHistory} from './history.mjs';
{const f0=globalThis.fetch;globalThis.fetch=(u,o={})=>f0(u,{...o,signal:o.signal||AbortSignal.timeout(+process.env.FETCH_TIMEOUT||30000)})}  // no web request waits more than 30 seconds: a stalled connection fails, and the next round tries again
const KEY=process.env.TORN_KEY,HOOK=process.env.DISCORD_WEBHOOK,TORN=process.env.TORN_BASE||'https://api.torn.com/';
const FILE='investors/moves.json',HZ=10,N0=+(process.env.PICKS_N||3),POLICY=n=>({N:n,power:n>1?2:0,bonus:0,ema:5,band:.12,part:.6});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const now=+(process.env.NOW_TS||Date.now()/1e3),today=Math.floor(now/86400)*86400,day=new Date(today*1e3).toISOString().slice(0,10);
if(!KEY||now-today<600)process.exit?.(0);
const FUNDCORE=new Function(fs.readFileSync('.github/scripts/fundcore.js','utf8')+'\nreturn FUNDCORE;')();
let H={v:1,days:[]};try{H=await FUNDCORE.unlock(JSON.parse(fs.readFileSync(FILE,'utf8')),KEY)}catch(e){}
const last=H.days.at(-1);
const save=async()=>{H.days=H.days.slice(-400);fs.writeFileSync(FILE,JSON.stringify(await FUNDCORE.lock(H,KEY)))};
const site=(()=>{try{return 'https://'+fs.readFileSync('CNAME','utf8').trim()+'/'}catch(e){return 'https://zynfire.github.io/darkfire-stonks/'}})();
const big=v=>{const a=Math.abs(v);return'$'+(a>=1e9?(a/1e9).toFixed(2)+'b':a>=1e6?(a/1e6).toFixed(1)+'m':Math.round(a).toLocaleString('en-US'))};
const pc=v=>(v>=0?'+':'')+(v*100).toFixed(2)+'%';
async function send(E){
  if(!HOOK||!E.tr.length||E.sent)return;
  const lines=E.tr.map(t=>`${t.act==='SELL'?'🔴 **SELL**':'🟢 **BUY**'} ${t.sh.toLocaleString('en-US')} ${t.acr} (about ${big(t.v)})${t.act==='BUY'&&t.exp!=null?` · forecast ${pc(t.exp)} over ${HZ} days`:''}`);
  const fee=E.tr.filter(t=>t.act==='SELL').reduce((a,t)=>a+t.v*.001,0),tg=Object.entries(E.tw).sort((a,b)=>b[1]-a[1]).map(([a,w])=>`${a} ${Math.round(w*100)}%`).join(', ');
  const msg=`**39th Street Stock Fund · moves for ${new Date(today*1e3).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})}**\n${lines.join('\n')}\nTargets: ${tg} of your ${big(E.pool)} trading pool. Sell first, then buy.${fee?` Sell fees about ${big(fee)}.`:''}\n${site}dashboard/#terminal`;
  const r=await fetch(HOOK,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'39th Street Stock Fund',content:msg.slice(0,1990)})});
  if(!r.ok)throw new Error('Discord said '+r.status);E.sent=true;E.sentAt=Date.now();console.log('Discord alert sent.')}
// The trade log (kept by live.mjs next to this file while it runs), used to fill in the history: what the fund really made each day, and Dec 1 to 5.
let FL=null;try{FL=JSON.parse(fs.readFileSync('flows-state.json','utf8'))}catch(e){}
if(!FL||!FL.hold||!FL.trades||FL.pend!=null||!(FL.at>0))FL=null;
const part=t=>t[6]==null?1:t[6],worth=(h,p)=>Object.entries(h).reduce((q,[a,n])=>q+n*(p[a]||0),0);
const LOG0=Math.max(Date.UTC(2026,11,1)/1e3,now-61*86400);  // the trade log is complete from here on
// ret: what the fund's shares really made from one plan to the next (every trade at its real time and price, after fees; money added isn't a gain)
function fillReturns(){let n=0;if(!FL)return 0;const D=H.days;
  for(let i=0;i+1<D.length;i++){const E=D[i],N=D[i+1],a=E.at/1e3,b=N.at/1e3;if(E.ret!=null||a<LOG0||b>FL.at-60)continue;const v0=worth(E.hold,E.px);if(!(v0>0))continue;
    let c=0;for(const t of FL.trades)if(t[0]>a&&t[0]<=b)c-=t[2]*t[4]*part(t);E.ret=+((worth(N.hold,N.px)+c-v0)/v0).toFixed(6);n++}
  return n}
const needBack=()=>!!FL&&H.days.length>0&&H.days[0].day==='2026-12-06'&&!fs.existsSync('backfill-tried')&&Date.UTC(2026,11,1)/1e3>=LOG0;
if(last&&last.day===day){let ch=fillReturns();if(HOOK&&last.tr.length&&!last.sent){await send(last);ch++}if(!needBack()){if(ch)await save();process.exit?.(0)}}

async function api(q){
  for(let k=0;k<4;k++){let j;try{j=await (await fetch(TORN+q+(q.includes('?')?'&':'?')+'key='+KEY)).json()}catch(e){await sleep(5000);continue}
    if(j.error){if(j.error.code===5||j.error.code===9){await sleep(15000);continue}throw new Error('Torn API error '+j.error.code+': '+j.error.error)}return j}
  throw new Error('Torn API not reachable')}
// the forecast code and dividend list from the dashboard page in this repo
const dir=['dashboard',...fs.readdirSync('.').filter(d=>d.startsWith('fund-'))].find(d=>fs.existsSync(d+'/index.html'));
const html=fs.readFileSync(dir+'/index.html','utf8');
const i=html.indexOf('const ENGINE=(()=>{'),j=html.indexOf('})();',html.indexOf('return{FEATS,panel,features,design,run,weights,sim,smooth,applyBand,partial,anchor,follow};',i))+5;
const ENGINE=new Function(html.slice(i,j)+'\nreturn ENGINE;')();
let SET={};try{SET=(await FUNDCORE.unlock(JSON.parse(fs.readFileSync('investors/records.json','utf8')),KEY)).settings||{}}catch(e){}
const RES0=(SET.tst_res&&SET.tst_res.v)||JSON.parse(html.match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":')),N=+((SET.tst_N&&SET.tst_N.v)||N0);
const market=(await api('torn/?selections=stocks')).stocks||{},mine=(await api('user/?selections=stocks')).stocks||{};
const byAcr={},px={};for(const m of Object.values(market)){byAcr[m.acronym]=m;px[m.acronym]=+m.current_price}
const pos={},hold={};let pool=0;
for(const s of Object.values(mine)){const m=market[s.stock_id];if(!m)continue;const sh=Math.max(0,(+s.total_shares||0)-(RES0[m.acronym]||0));if(sh>0){pos[m.acronym]={sh,v:sh*px[m.acronym]};hold[m.acronym]=sh;pool+=sh*px[m.acronym]}}
const series=await dailyHistory([...Object.keys(byAcr),'TCSE'],today);
// one night's plan, using only prices from before that day
function planFor(series,last,hold,px,N){
  const pos={};let pool=0;for(const[a,sh]of Object.entries(hold))if(sh>0&&px[a]>0){pos[a]={sh,v:sh*px[a]};pool+=sh*px[a]}
  const P=ENGINE.panel(series);P.F=ENGINE.features(P);P.X=ENGINE.design(P,P.F);
  const Eg=ENGINE.run(P,{H:HZ,policy:POLICY(3),F:P.F,X:P.X});Eg.sp=ENGINE.smooth(Eg.pred,5);
  const sc0=Eg.sp[P.n-1]||[],L=[];P.acs.forEach((a,k)=>{const v=sc0[k];if(v==null||isNaN(v))return;L.push({acr:a,i:k,score:v,exp:Eg.ca+Eg.cb*v})});L.sort((a,b)=>b.score-a.score);
  const w=new Array(P.N).fill(0),held=new Array(P.N).fill(false),sc=new Array(P.N).fill(NaN);
  // The step is measured from where the last plan told you to be (its target shares at today's prices), not from what you happen to hold.
  // If you followed it, that's the same thing. If you made some of tonight's moves early (from the preview), they count, so tonight's list
  // only has what's left; if you skipped some of yesterday's, tonight's list finishes them.
  const A=ENGINE.anchor(last,px,pool);
  L.forEach(x=>{sc[x.i]=x.score;const s=A?A[x.acr]:(pos[x.acr]?pos[x.acr].sh:0);if(s>0&&pool>0){w[x.i]=s*px[x.acr]/pool;held[x.i]=true}});
  const pol=POLICY(N);let tw=ENGINE.weights(sc,held,pol);tw=ENGINE.applyBand(w,tw,pol.band);tw=ENGINE.partial(w,tw,pol.part,pol.band);
  const cw=new Array(P.N).fill(0);if(pool>0)L.forEach(x=>{if(pos[x.acr])cw[x.i]=pos[x.acr].v/pool});const tw0=tw;tw=ENGINE.follow(w,tw,cw);
  const tr=[],twm={};
  for(const x of L){if(tw[x.i]>0)twm[x.acr]=+tw[x.i].toFixed(5);const p0=px[x.acr],p=pos[x.acr],cur=p?p.v:0,d=tw[x.i]*pool-cur;
    if(!pool||!p0||Math.abs(d)<Math.max(5e7,pool*.002,p0))continue;  // skip crumbs under 0.2% of the pool
    if(d<0){const sh=Math.min(p.sh,Math.ceil(-d/p0));tr.push({acr:x.acr,act:'SELL',sh,v:sh*p0,exp:+x.exp.toFixed(5)})}else{const sh=Math.floor(d/p0);tr.push({acr:x.acr,act:'BUY',sh,v:sh*p0,exp:+x.exp.toFixed(5)})}}
  tr.sort((a,b)=>(a.act==='SELL'?0:1)-(b.act==='SELL'?0:1)||b.v-a.v);
  {const avail=tr.filter(t=>t.act==='SELL').reduce((a,t)=>a+t.v*.999,0),want=tr.filter(t=>t.act==='BUY').reduce((a,t)=>a+t.v,0);
   if(want>avail&&want>0)for(const t of tr)if(t.act==='BUY'){const p0=t.v/Math.max(1,t.sh);t.sh=Math.floor(t.sh*avail/want);t.v=t.sh*p0}}
  return{pool:Math.round(pool),tw:twm,tr:tr.filter(t=>t.sh>0)}}
// Dec 1 to 5, 2026, before the log started: what today's model would have said each night, from what the fund really held then
if(needBack()&&last&&last.day===day){
  fs.writeFileSync('backfill-tried','1');  // once per job run, it takes a while
  try{const B=[];let prev=null,ok=true;const roll=ts=>{const h={...FL.hold};for(const t of FL.trades)if(t[0]>ts)h[t[1]]=(h[t[1]]||0)-t[2]*t[3]*part(t);for(const a in h)if(Math.abs(h[a])<1)delete h[a];return h};
    const D6=H.days[0],chk=roll(D6.at/1e3);for(const a of new Set([...Object.keys(chk),...Object.keys(D6.hold)]))if(Math.abs((chk[a]||0)-(D6.hold[a]||0))>2)ok=false;  // the rolled-back holdings must match what was logged on Dec 6
    for(let d=1;ok&&d<=5;d++){const t0=Date.UTC(2026,11,d)/1e3,S={},p={};for(const a in series){S[a]=series[a].filter(x=>x[0]<t0);if(S[a].length)p[a]=S[a].at(-1)[1]}
      const h=roll(t0+600);if(Object.values(h).some(v=>v<0)||Object.keys(h).some(a=>!(p[a]>0))){ok=false;break}
      const Q=planFor(S,prev,h,p,3),e={day:new Date(t0*1e3).toISOString().slice(0,10),at:(t0+600)*1e3,pol:'p60',back:true,...Q,hold:h,px:p,sent:true};B.push(e);prev=e}
    if(ok&&B.length===5){H.days=[...B,...H.days];fillReturns();await save();console.log('Move history: added Dec 1 to 5')}else console.log('Move history: Dec 1 to 5 not added, the trade log does not match')}
  catch(e){console.log('Move history: '+e.message)}
  process.exit?.(0)}
const E={day,at:Date.now(),pol:'p60',...planFor(series,last,hold,px,N),hold,px,sent:false};
H.days.push(E);console.log(`Moves for ${day}: ${E.tr.map(t=>t.act+' '+t.acr).join(', ')||'none'}`);
try{await send(E)}catch(e){console.log('Discord failed: '+e.message)}
await save();
