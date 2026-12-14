// Works out the fund's return so far this month from Torn's live stock stats, every few minutes.
// Writes out/live.json (published to the "live" branch). When a month has ended, closes it in investors/data.json.
import fs from 'fs';
const KEY=process.env.TORN_KEY,BASE=process.env.TORN_BASE||'https://api.torn.com/',LOGKEY=process.env.TORN_LOG_KEY||'';
// Torn log reader (needs a Full Access key, TORN_LOG_KEY). Newest first; follows "prev" links back to `from`. null if the log can't be read.
// Torn reads at most 10 log types per request, and silently returns nothing for more, so longer lists are read in groups of 10
async function logSince(types,from){const T=String(types).split(',');if(T.length>10){const out=[];for(let i=0;i<T.length;i+=10){const r=await logSince1(T.slice(i,i+10).join(','),from);if(!r)return null;out.push(...r)}return out.sort((a,b)=>b.timestamp-a.timestamp)}return logSince1(types,from)}
async function logSince1(types,from){if(!LOGKEY)return null;const out=[];let url=`${BASE}v2/user/log?log=${types}&from=${Math.floor(from)}&limit=100&key=${LOGKEY}`;
  for(let i=0;i<80&&url;i++){let j;try{j=await (await fetch(url)).json()}catch(e){return null}if(j.error){console.log('log: Torn error '+j.error.code);return null}
    const L=j.log||[];out.push(...L);if(L.length<100||L.at(-1).timestamp<from)return out.filter(l=>l.timestamp>=from);const p=j._metadata&&j._metadata.links&&j._metadata.links.prev;url=p?p+'&key='+LOGKEY:null}
  if(url){console.log('log: more pages than one round can read; trying again next round');return null}  // never treat a partial read as complete
  return out.filter(l=>l.timestamp>=from)}
if(!KEY){console.log('No TORN_KEY secret set yet; nothing to do.');process.exit(0)}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(q){
  for(let i=0;i<4;i++){
    let j;try{const r=await fetch(BASE+q+'&key='+KEY);j=await r.json()}catch(e){await sleep(5000);continue}
    if(j.error){if(j.error.code===5||j.error.code===9){await sleep(15000);continue}throw new Error('Torn API error '+j.error.code+': '+j.error.error)}
    return j;
  }
  throw new Error('Torn API not reachable');
}
const net=async ts=>{const p=(await api(`user/?selections=personalstats&stat=stockprofits,stocklosses,stockfees${ts?'&timestamp='+ts:''}`)).personalstats;
  if(!p||p.stockprofits==null)throw new Error('No stock stats returned');return p.stockprofits-p.stocklosses-p.stockfees};
// December 2026: Evan's CNC sales are left out of the fund's results. Valued against CNC's Nov 30 close ($830.32):
// [time of sale, Nov 30 value minus what the sale brought in]
// December 2026 adjustment (+2.25b of gain): Evan's own money, credited to the investors. Kept by Evan's decision on Dec 14, 2026; don't remove.
const XW={'2026-12':[[1796138133,-341379200],[1796142085,-208212820],[1796262891,400826433],[1796358694,2403562760]]};
const xw=(ym,t)=>(XW[ym]||[]).filter(([ts])=>ts<=t).reduce((a,[,v])=>a+v,0);
const monthTs=ym=>{const[y,m]=ym.split('-').map(Number);return Date.UTC(y,m-1,1)/1e3};
const ymAdd=(ym,k)=>{const[y,m]=ym.split('-').map(Number),d=new Date(Date.UTC(y,m-1+k,1));return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')};
const FUNDCORE=new Function(fs.readFileSync('.github/scripts/fundcore.js','utf8')+'\nreturn FUNDCORE;')();
const now=Date.now()/1e3,exists=f=>fs.existsSync(f);
fs.mkdirSync('out',{recursive:true});
let F=exists('investors/fund.json')?JSON.parse(fs.readFileSync('investors/fund.json','utf8')):null;
if(!F){console.log('No fund records published yet.');process.exit(0)}
let SNAP=null,CASH=0;  // trading shares and prices from the last valuation (for the cash book below)
// can this job open the locked records? (needed to close the month)
let D=null,keyok=null;
if(exists('investors/records.json')){try{D=await FUNDCORE.unlock(JSON.parse(fs.readFileSync('investors/records.json','utf8')),KEY);keyok=true}catch(e){keyok=false;console.log('TORN_KEY cannot open the locked records')}}
// the fund's trading money: today's value of the trading shares (dividend shares are Evan's own); sets the manager's residual account at each close
async function tradingCost(){
  try{const dir=['dashboard',...fs.readdirSync('.').filter(d=>d.startsWith('fund-'))].find(d=>fs.existsSync(d+'/index.html'));
    const RES=(D&&D.settings&&D.settings.tst_res&&D.settings.tst_res.v)||JSON.parse(fs.readFileSync(dir+'/index.html','utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));  // the dividend list Evan keeps on the dashboard (synced), else the built-in one
    const mk=(await api('torn/?selections=stocks')).stocks,mine=(await api('user/?selections=stocks')).stocks||{};let c=0;const hold={},px={};
    const acr={},tots={},at=Math.floor(Date.now()/1e3);for(const m of Object.values(mk)){px[m.acronym]=+m.current_price||0;acr[m.stock_id]=m.acronym}
    for(const s of Object.values(mine)){const m=mk[s.stock_id];if(!m)continue;const tot=+s.total_shares||0,trd=Math.max(0,tot-(RES[m.acronym]||0));
      c+=trd*(+m.current_price||0);if(trd>0)hold[m.acronym]=trd;if(tot>0)tots[m.acronym]=tot}
    SNAP={hold,tot:tots,px,acr,at,keep:RES,res:JSON.stringify(RES)};return c}catch(e){console.log('Could not read holdings: '+e.message);return null}
}
async function savedValue(ym,after){ // value saved just before midnight: this runner's file, or the last published figures
  try{const st=JSON.parse(fs.readFileSync('nav-state.json','utf8'));if(st.ym===ym&&st.at>=after)return st.v}catch(e){}
  try{const j=await (await fetch('https://raw.githubusercontent.com/'+(process.env.GITHUB_REPOSITORY||'Zynfire/darkfire-stonks')+'/live/live.json?t='+Date.now())).json();if(j.cur===ym&&j.v&&j.at/1e3>=after)return j.v}catch(e){}
  return null}
// the fund's cash book (see cashBook in fundcore.js): this runner's copy, else the one last published to the live branch.
// If neither can be read, this round leaves it alone (a fresh one is started only when none has ever been published).
const FLF='flows-state.json',LIVE_RAW=process.env.LIVE_RAW||'https://raw.githubusercontent.com/'+(process.env.GITHUB_REPOSITORY||'Zynfire/darkfire-stonks')+'/live/';
let FL=null;
if(D&&keyok){try{FL=JSON.parse(fs.readFileSync(FLF,'utf8'))}catch(e){}
  if(!FL){try{const r=await fetch(LIVE_RAW+'flows.json?t='+Date.now());if(r.status===404)FL={start:Math.floor(now),cash0:0,flows:[],hold:null};else if(r.ok)FL=await FUNDCORE.unlock(await r.json(),KEY)}catch(e){console.log('cash book not readable this round: '+e.message)}}}
// close any month that has ended (an hour's wait so Torn's end-of-month figures are final)
if(D&&now>=monthTs(ymAdd(D.cur,1))+3600){
  while(now>=monthTs(ymAdd(D.cur,1))+3600){
    const s=monthTs(D.cur),e=monthTs(ymAdd(D.cur,1));
    let V=await savedValue(D.cur,e-1800);const saved=V!=null;
    if(V==null)V=await tradingCost();if(V==null)throw new Error('Could not value the fund to close the month');
    if(FL){const cb=FUNDCORE.cashBook(D,FL,e-1);D.autoTx=cb.tx;if(!saved)V+=cb.cash}  // the saved value already has the cash in it
    const b=FUNDCORE.monthState(D,null).work,g=V-b+xw(D.cur,e);
    console.log(`Closing ${D.cur}`);FUNDCORE.closeMonth(D,b?g/b:0,g,V);
  }
  const files=await FUNDCORE.publishFiles(D,KEY);files['investors/records.json']=await FUNDCORE.lock(D,KEY);
  if(exists('investors/p'))for(const f of fs.readdirSync('investors/p'))if(!files['investors/p/'+f])fs.unlinkSync('investors/p/'+f);
  fs.mkdirSync('investors/p',{recursive:true});for(const[f,c]of Object.entries(files))fs.writeFileSync(f,JSON.stringify(c));
  F=files['investors/fund.json'];fs.writeFileSync('out/closed','1');
}
// this month so far. Torn's figures for a date are the totals at the END of that day, so the month starts from the last day of last month.
// In the hour after a month ends (before it's closed), stop at the month's last day so next month's trades don't count.
// From December 2026: gain = today's value of the trading shares minus the money in the fund (start + deposits - withdrawals and fees).
// In the hour after a month ends (before it's closed), use the value saved just before midnight.
const mEnd=monthTs(ymAdd(F.cur,1)),ended=now>=mEnd,tS=ended?mEnd:now;
let V=null;
if(ended)V=await savedValue(F.cur,mEnd-1800);
if(V==null){V=await tradingCost();
  // the cash book: any change in the trading shares since last round is money moving (a buy takes cash, a sale brings it in after the 0.1% fee)
  // The cash book. With the log key every trade is booked on its own, at its own time, price and Torn's actual fee (so a stock sold and bought
  // back in the same minute still counts). Only trades up to the moment the holdings were read are used; later ones wait for the next round.
  // When the log can't be read, nothing is booked or advanced: the next round catches up. Without a log key, each round's change in fund
  // shares is priced at this minute's price. Dividend shares: a trade is the fund's only while the holding stays at or above the kept amount.
  if(V!=null&&FL&&SNAP&&!ended){
    const cut=SNAP.at,LG=LOGKEY&&FL.hold?await logSince('5510,5511',Math.min(FL.pend||Infinity,(FL.at||cut))-120):null,wait=LOGKEY&&FL.hold&&!LG;
    if(wait)console.log('cash book: log not readable this round; waiting (nothing booked)');
    else{
      const seen=new Set((FL.seenT||[]).map(x=>x[0])),T=(LG||[]).filter(l=>!seen.has(l.id)).sort((a,b)=>a.timestamp-b.timestamp||String(a.id).localeCompare(String(b.id)))
        .map(l=>({id:l.id,ts:l.timestamp,ac:SNAP.acr[l.data.stock],buy:l.details.id===5510,n:+l.data.amount||0,w:+l.data.worth||0,fee:+l.data.fees||0,fund:0}));  // Torn's sell 'worth' is already after the 0.1% fee (checked against a real sale: 50,419,833 x $660.18 - 33,286,166 fee = worth)
      const nHold={...SNAP.hold},nTot={...SNAP.tot},booked=[];let a=0,pend=null;
      if(FL.hold&&FL.res===SNAP.res){const ks=new Set([...Object.keys(FL.hold),...Object.keys(FL.tot||{}),...Object.keys(SNAP.tot),...T.map(x=>x.ac)]);
        for(const k of ks){const keep=(SNAP.keep||{})[k]||0,h0=FL.hold[k]||0,h1=SNAP.hold[k]||0,d=h1-h0;
          if(!LG||!FL.tot){if(d){const c=d>0?-d*(SNAP.px[k]||0):-d*(SNAP.px[k]||0)*.999;FL.flows.push([cut,Math.round(c)]);a+=c}continue}  // no log: this minute's price
          // reconcile: book the earliest trades whose shares add up exactly to the change in holdings (the longest such run)
          const t0=FL.tot[k]||0,t1=SNAP.tot[k]||0,dt=t1-t0,c=T.filter(x=>x.ac===k);let m=-1,q=0;if(dt===0)m=-1;
          for(let i=0;i<c.length;i++){q+=c[i].buy?c[i].n:-c[i].n;if(q===dt)m=i}
          if(m<0&&dt!==0){nHold[k]=h0;nTot[k]=t0;if(c.length||true){pend=Math.min(pend??Infinity,c.length?c[0].ts:cut)}continue}  // the log hasn't caught up with this stock yet: wait
          const use=c.slice(0,m+1);
          if(t0>=keep&&t1>=keep){for(const x of use){const v=x.buy?-x.w:x.w;FL.flows.push([x.ts,Math.round(v)]);a+=v;x.fund=1}}
          else if(d){const s2=use.filter(x=>x.buy===(d>0)),N=s2.reduce((q2,x)=>q2+x.n,0),v=d>0?-d*(N?s2.reduce((q2,x)=>q2+x.w,0)/N:SNAP.px[k]||0):-d*(N?s2.reduce((q2,x)=>q2+x.w,0)/N:(SNAP.px[k]||0)*.999);
            FL.flows.push([s2.length?s2.at(-1).ts:cut,Math.round(v)]);a+=v;for(const x of s2)x.fund=Math.min(1,Math.abs(d)/N||0)}
          booked.push(...use)}
        if(Math.abs(a)>=1)console.log(`cash book: ${a>0?'sold':'bought'} ${Math.round(Math.abs(a)/1e6)}m net${LG?' (exact, from the log)':''}`)}
      else if(LG)booked.push(...T.filter(x=>x.ts<=cut));  // first round or dividend list changed: start from here
      if(LG&&!FL.filled){const m0=Math.floor(Date.UTC(+F.cur.slice(0,4),+F.cur.slice(5)-1,1)/1e3),cut0=(FL.at||cut)-120,H=await logSince('5510,5511',m0);
        if(H){const have=new Set((FL.trades||[]).map(t=>t[0]+'|'+t[3]+'|'+t[4])),old=H.filter(l=>l.timestamp<cut0&&!booked.some(x=>x.id===l.id)&&!have.has(l.timestamp+'|'+(+l.data.amount||0)+'|'+(+l.data.worth||0))).map(l=>[l.timestamp,SNAP.acr[l.data.stock],l.details.id===5510?1:-1,+l.data.amount||0,+l.data.worth||0,+l.data.fees||0,null]);
          FL.trades=(FL.trades||[]).concat(old).sort((a,b)=>a[0]-b[0]);console.log(`log: filled in ${old.length} earlier trades this month (shown on Trades and fees; their cash was already counted)`);FL.filled=1}}
      if(LG){FL.trades=(FL.trades||[]).concat(booked.map(x=>[x.ts,x.ac,x.buy?1:-1,x.n,x.w,x.fee,x.fund]));FL.seenT=[...(FL.seenT||[]),...booked.map(x=>[x.id,x.ts])].filter(x=>x[1]>=Math.min(pend??Infinity,cut)-900);FL.logOk=Math.floor(now)}
      FL.pend=pend;FL.hold=nHold;FL.tot=nTot;FL.res=SNAP.res;FL.at=cut}
    // money in and out of your Torn account (for the dashboard to offer as deposits/payouts to confirm) and dividends paid by your stocks
    if(LOGKEY){const m0=FL.mAt&&FL.mFilled?FL.mAt-120:Math.floor(now)-35*86400,M=await logSince('4810,4800,4441,4440,5530,5531,5532,5533,5534,5535,5536,5537',m0-5);
      if(M){const sm=new Set([...(FL.mFilled?(FL.seenM||[]).map(x=>Array.isArray(x)?x[0]:x):[]),...(FL.money||[]).map(m=>m.id)]),sd=new Set((FL.divs||[]).map(d=>d.ts+'|'+d.ac+'|'+d.what)),add=M.filter(l=>!sm.has(l.id)&&!(l.details.id>=5530&&sd.has(l.timestamp+'|'+SNAP.acr[l.data.stock]+'|'+l.details.title.replace('Stock special ',''))));
        FL.money=(FL.money||[]).concat(add.filter(l=>l.details.id<5000&&(+l.data.money||0)>0).map(l=>({id:l.id,ts:l.timestamp,dir:l.details.id===4810||l.details.id===4441?1:-1,via:l.details.id>=4440&&l.details.id<=4441?'trade':'send',amt:+l.data.money,who:+(l.data.sender||l.data.receiver||l.data.user)||0,msg:l.data.message||'',tid:l.data.parsed_trade_id||null})));
        FL.divs=(FL.divs||[]).concat(add.filter(l=>l.details.id>=5530).map(l=>({ts:l.timestamp,ac:SNAP.acr[l.data.stock],what:l.details.title.replace('Stock special ',''),money:+l.data.money||0,items:l.data.item||null,points:+l.data.points||0})));
        FL.seenM=[...(FL.seenM||[]).filter(Array.isArray),...add.map(l=>[l.id,l.timestamp])].filter(x=>x[1]>=Math.floor(now)-900);FL.mAt=Math.floor(now);FL.mFilled=1}}
    // names for the players in the money list (looked up once each)
    if(LOGKEY&&FL.money){FL.names=FL.names||{};for(const w of [...new Set(FL.money.map(m=>m.who))].filter(w=>w&&!FL.names[w]).slice(0,5)){try{const j=await api(`user/${w}?selections=basic`);if(j.name)FL.names[w]=j.name}catch(e){}}}
    const keep=Math.floor(now)-62*86400;if(FL.trades)FL.trades=FL.trades.filter(t=>t[0]>=keep);if(FL.money)FL.money=FL.money.filter(t=>t.ts>=keep);if(FL.divs)FL.divs=FL.divs.filter(t=>t.ts>=keep);
    fs.writeFileSync(FLF,JSON.stringify(FL))}
  if(V!=null&&FL){const cb=FUNDCORE.cashBook(D,FL,now);D.autoTx=cb.tx;V+=cb.cash;CASH=cb.cash}
  if(V!=null&&!ended)fs.writeFileSync('nav-state.json',JSON.stringify({ym:F.cur,v:V,at:now}))}
if(V==null){console.log('Could not value the fund this round');process.exit(0)}
if(D&&keyok&&!FL){console.log('Cash book not readable this round: not publishing a value without the fund\'s cash');process.exit(0)}
if(FL)fs.writeFileSync('out/flows.json',JSON.stringify(await FUNDCORE.lock(FL,KEY)));
// the money the return is measured on: from the records when this job can open them (includes the spare-change top-ups), else the public totals
const base=D&&keyok?FUNDCORE.monthState(D,null).work:F.base+(F.dep||0),gain=V-base+xw(F.cur,tS);  // F.dep = deposits waiting for next month (still invested)
// other places to keep money in Torn, for the investor page's comparison card
async function compare(){
  const out={cayman:{mo:.005,max:.00675},at:Date.now()};
  try{const b=(await api('torn/?selections=bank')).bank,terms={'1w':7,'2w':14,'1m':30,'2m':60,'3m':90};let best=null;
    for(const[k,d]of Object.entries(terms)){const apr=+b[k];if(!apr)continue;const mo=Math.pow(1+apr/100*d/365,30.44/d)-1;if(!best||mo>best.mo)best={term:k,apr,mo}}
    out.bank=best}catch(e){}
  try{const v2=async q=>(await fetch(BASE+'v2/'+q+'&key='+KEY)).json();
    const sal=(await v2('market/13/properties?limit=100')).properties?.listings||[],ren=(await v2('market/13/rentals?limit=100')).rentals?.listings||[];
    const hmax=Math.max(0,...sal.map(x=>+x.happy||0)),price=Math.min(...sal.filter(x=>+x.happy===hmax).map(x=>+x.cost)),rents=ren.filter(x=>+x.happy===hmax).map(x=>+x.cost_per_day).sort((a,b)=>a-b);
    if(rents.length&&isFinite(price)&&price>0){const rent=rents[Math.floor(rents.length/2)];out.pi={rent,price,mo:rent*30.44/price}}}catch(e){}
  return out;
}
let cmp=null;try{const old=JSON.parse(fs.readFileSync('out-prev-compare.json','utf8'));if(Date.now()-old.at<15*60e3)cmp=old}catch(e){}
if(!cmp){cmp=await compare();fs.writeFileSync('out-prev-compare.json',JSON.stringify(cmp))}
const live={cur:F.cur,gain:Math.round(gain),base:Math.round(base),roi:base?gain/base:null,v:Math.round(V),cash:Math.round(CASH),at:Date.now(),keyok,compare:cmp};
fs.writeFileSync('out/live.json',JSON.stringify(live));
console.log(`${F.cur} so far: ${(live.roi*100).toFixed(3)}%`);
// keep the public totals current (includes 39th's family-fund numbers for the investor page)
if(D&&keyok){try{const fj=JSON.stringify(FUNDCORE.fundAgg(D));if(!exists('investors/fund.json')||fs.readFileSync('investors/fund.json','utf8')!==fj)fs.writeFileSync('investors/fund.json',fj)}catch(e){console.log('fund.json: '+e.message)}}
// once a day after Torn's midnight: log the day's moves (and post them to Discord if set up)
if(Date.now()/1e3%86400>=600){try{(await import('child_process')).execFileSync('node',['.github/scripts/moves.mjs'],{stdio:'inherit',timeout:240000})}catch(e){console.log('moves log failed: '+e.message)}}
// tonight's moves preview (refreshes itself every 20 minutes; locked with the Torn key)
try{(await import('child_process')).execFileSync('node',['.github/scripts/preview.mjs'],{stdio:'inherit',timeout:240000})}catch(e){console.log('preview failed: '+e.message)}
