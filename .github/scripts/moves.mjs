// Once a day, just after Torn's midnight (00:10 UTC): works out the day's moves with the dashboard's own forecast code,
// logs them with your holdings and prices to investors/moves.json (locked with the Torn key, like the records) for the
// dashboard's Move history, and posts them to Discord when a DISCORD_WEBHOOK secret is set (only on days with trades).
import fs from 'fs';
{const f0=globalThis.fetch;globalThis.fetch=(u,o={})=>f0(u,{...o,signal:o.signal||AbortSignal.timeout(+process.env.FETCH_TIMEOUT||30000)})}  // no web request waits more than 30 seconds: a stalled connection fails, and the next round tries again
const KEY=process.env.TORN_KEY,HOOK=process.env.DISCORD_WEBHOOK,TORN=process.env.TORN_BASE||'https://api.torn.com/',TSY=process.env.TORNSY_BASE||'https://tornsy.com/api/';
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
if(last&&last.day===day){if(HOOK&&last.tr.length&&!last.sent){await send(last);await save()}process.exit?.(0)}

async function api(q){
  for(let k=0;k<4;k++){let j;try{j=await (await fetch(TORN+q+(q.includes('?')?'&':'?')+'key='+KEY)).json()}catch(e){await sleep(5000);continue}
    if(j.error){if(j.error.code===5||j.error.code===9){await sleep(15000);continue}throw new Error('Torn API error '+j.error.code+': '+j.error.error)}return j}
  throw new Error('Torn API not reachable')}
async function tornsy(ac){for(let k=0;k<5;k++){try{const j=await (await fetch(`${TSY}${ac.toLowerCase()}?interval=d1&limit=2000`)).json();return(j.data||[]).map(x=>[+x[0],+x[4],+x[5]])}catch(e){await sleep(3000*(k+1))}}return[]}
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
const series={},acs=[...Object.keys(byAcr),'TCSE'];let q=0;
await Promise.all(Array.from({length:4},async()=>{while(q<acs.length){const a=acs[q++];series[a]=(await tornsy(a)).filter(r=>r[0]<today);await sleep(300)}}));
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
const E={day,at:Date.now(),pol:'p60',pool:Math.round(pool),hold,px,tw:twm,tr:tr.filter(t=>t.sh>0),sent:false};
H.days.push(E);console.log(`Moves for ${day}: ${E.tr.map(t=>t.act+' '+t.acr).join(', ')||'none'}`);
try{await send(E)}catch(e){console.log('Discord failed: '+e.message)}
await save();
