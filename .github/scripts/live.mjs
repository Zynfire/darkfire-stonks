// Works out the fund's return so far this month from Torn's live stock stats, every few minutes.
// Writes out/live.json (published to the "live" branch). When a month has ended, closes it in investors/data.json.
import fs from 'fs';
{const f0=globalThis.fetch;globalThis.fetch=(u,o={})=>f0(u,{...o,signal:o.signal||AbortSignal.timeout(+process.env.FETCH_TIMEOUT||30000)})}  // no web request waits more than 30 seconds: a stalled connection fails, and the next round tries again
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
const now=(+process.env.QA_NOW||Date.now())/1e3,exists=f=>fs.existsSync(f);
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
  try{const st=JSON.parse(fs.readFileSync('nav-state.json','utf8'));if(st.ym===ym&&st.at>=after)return{v:st.v,n:st.n}}catch(e){}
  try{const j=await (await fetch(LIVE_RAW+'live.json?t='+Date.now())).json();if(j.cur===ym&&j.v&&j.at/1e3>=after)return{v:j.v,n:j.n}}catch(e){}
  return null}
// The fund's value at the moment a month ended, when no value was saved in the 30 minutes before (the job was down over midnight).
// Rebuilt from the log instead of using a later value: holdings at midnight = holdings now with every trade since midnight undone,
// priced at Tornsy's last 5-minute price before midnight; cash = the cash book at midnight (brought up to date first).
// Null if any part can't be read: the close then waits for the next round rather than guessing.
const TSY=process.env.TORNSY_BASE||'https://tornsy.com/api/';
async function priceAt(ac,e){try{const j=await (await fetch(`${TSY}${ac.toLowerCase()}?interval=m5&limit=2000`)).json();const r=(j.data||[]).filter(x=>+x[0]<e).at(-1);return r&&+x4(r)>0?+x4(r):null}catch(err){return null}}
const x4=r=>r.length>=6?r[4]:r[1];  // [time, open, high, low, close, shares]; m1 rows are [time, price, shares]
async function valueAt(e,cbCash){
  if(!LOGKEY||!FL||!SNAP)return null;
  const L=await logSince('5510,5511',e-120);if(!L)return null;
  const tot={...SNAP.tot};for(const l of L)if(l.timestamp>=e){const ac=SNAP.acr[l.data.stock];if(ac)tot[ac]=(tot[ac]||0)+(l.details.id===5510?-1:1)*(+l.data.amount||0)}
  let v=0;for(const[ac,t]of Object.entries(tot)){const n=Math.max(0,t-((SNAP.keep||{})[ac]||0));if(!n)continue;const p=await priceAt(ac,e);if(p==null){console.log('no price for '+ac+' at the month end');return null}v+=n*p}
  return v+cbCash}
async function readMoney(){if(!FL)return;
  // money in and out of your Torn account (for the dashboard to offer as deposits/payouts to confirm) and dividends paid by your stocks
  if(LOGKEY){const m0=FL.mAt&&FL.mFilled?FL.mAt-120:Math.floor(now)-35*86400,M=await logSince('4810,4800,4441,4440,5530,5531,5532,5533,5534,5535,5536,5537',m0-5);
    if(M){const sm=new Set([...(FL.mFilled?(FL.seenM||[]).map(x=>Array.isArray(x)?x[0]:x):[]),...(FL.money||[]).map(m=>m.id)]),sd=new Set((FL.divs||[]).map(d=>d.ts+'|'+d.ac+'|'+d.what)),add=M.filter(l=>!sm.has(l.id)&&!(l.details.id>=5530&&sd.has(l.timestamp+'|'+(SNAP?SNAP.acr[l.data.stock]:null)+'|'+l.details.title.replace('Stock special ',''))));
      FL.money=(FL.money||[]).concat(add.filter(l=>l.details.id<5000&&(+l.data.money||0)>0).map(l=>({id:l.id,ts:l.timestamp,dir:l.details.id===4810||l.details.id===4441?1:-1,via:l.details.id>=4440&&l.details.id<=4441?'trade':'send',amt:+l.data.money,who:+(l.data.sender||l.data.receiver||l.data.user)||0,msg:l.data.message||'',tid:l.data.parsed_trade_id||null})));
      FL.divs=(FL.divs||[]).concat(add.filter(l=>l.details.id>=5530).map(l=>({ts:l.timestamp,ac:SNAP?SNAP.acr[l.data.stock]:null,what:l.details.title.replace('Stock special ',''),money:+l.data.money||0,items:l.data.item||null,points:+l.data.points||0})));
      FL.seenM=[...(FL.seenM||[]).filter(Array.isArray),...add.map(l=>[l.id,l.timestamp])].filter(x=>x[1]>=Math.floor(now)-900);FL.mAt=Math.floor(now);FL.mFilled=1}}
  // names for the players in the money list (looked up once each)
  if(LOGKEY&&FL.money){FL.names=FL.names||{};for(const w of [...new Set(FL.money.map(m=>m.who))].filter(w=>w&&!FL.names[w]).slice(0,5)){try{const j=await api(`user/${w}?selections=basic`);if(j.name)FL.names[w]=j.name}catch(e){}}}
}
// the fund's cash book (see cashBook in fundcore.js): this runner's copy, else the one last published to the live branch.
// If neither can be read, this round leaves it alone (a fresh one is started only when none has ever been published).
const FLF='flows-state.json',LIVE_RAW=process.env.LIVE_RAW||'https://raw.githubusercontent.com/'+(process.env.GITHUB_REPOSITORY||'Zynfire/darkfire-stonks')+'/live/';
let FL=null,WAIT=null;
if(D&&keyok){try{FL=JSON.parse(fs.readFileSync(FLF,'utf8'))}catch(e){}
  if(!FL){try{const r=await fetch(LIVE_RAW+'flows.json?t='+Date.now());if(r.status===404&&process.env.GITHUB_REPOSITORY!=='Zynfire/darkfire-stonks')FL={start:Math.floor(now),cash0:0,flows:[],hold:null};  // the real fund has had a book since Dec 11, 2026: if it can't be found, wait, never start over
    else if(r.status===404)console.log('cash book missing from the live branch: waiting, not starting a new one');else if(r.ok)FL=await FUNDCORE.unlock(await r.json(),KEY)}catch(e){console.log('cash book not readable this round: '+e.message)}}}
// Brings the cash book up to date with the log. Returns the fund's shares that are fully booked ({hold}) and whether everything is ({ok}).
// the cash book: any change in the trading shares since last round is money moving (a buy takes cash, a sale brings it in after the 0.1% fee)
// The cash book. With the log key every trade is booked on its own, at its own time, price and Torn's actual fee (so a stock sold and bought
// back in the same minute still counts). Only trades up to the moment the holdings were read are used; later ones wait for the next round.
// When the log can't be read, nothing is booked or advanced: the next round catches up. Without a log key, each round's change in fund
// shares is priced at this minute's price. Dividend shares: a trade is the fund's only while the holding stays at or above the kept amount.
const worth=h=>Object.entries(h).reduce((c,[k,n])=>c+n*(SNAP.px[k]||0),0);
async function reconcile(){
  const cut=SNAP.at,LG=LOGKEY&&FL.hold?await logSince('5510,5511',Math.min(FL.pend||Infinity,(FL.at||cut))-120):null,wait=LOGKEY&&FL.hold&&!LG;
  // The dividend list changed on the dashboard: shares moving off the list into the fund are Evan putting them in (booked like a buy with his own
  // money), and shares moving onto it are the fund handing them over (booked like a sale), at this minute's price. Never a gain or a loss.
  // Trades since the last round are booked under the old list first, so it doesn't matter whether he trades or edits the list first.
  let OLD=null;if(FL.hold&&FL.res&&FL.res!==SNAP.res)try{OLD=JSON.parse(FL.res)}catch(e){}
  const above=(tot,keep)=>{const o={};for(const[k,t]of Object.entries(tot)){const n=Math.max(0,t-((keep||{})[k]||0));if(n>0)o[k]=n}return o},
    moved=tot=>{const o=above(tot,OLD),n=above(tot,SNAP.keep),r=[];for(const k of new Set([...Object.keys(o),...Object.keys(n)])){const d=(n[k]||0)-(o[k]||0);if(d)r.push([k,d,d*(SNAP.px[k]||0)])}return r};
  const KEEP=OLD||SNAP.keep||{},HOLD=OLD?above(SNAP.tot,OLD):SNAP.hold;
  if(wait)console.log('cash book: log not readable this round; waiting (nothing booked)');
  else{
    const seen=new Set((FL.seenT||[]).map(x=>x[0])),T=(LG||[]).filter(l=>!seen.has(l.id)).sort((a,b)=>a.timestamp-b.timestamp||String(a.id).localeCompare(String(b.id)))
      .map(l=>({id:l.id,ts:l.timestamp,ac:SNAP.acr[l.data.stock],buy:l.details.id===5510,n:+l.data.amount||0,w:+l.data.worth||0,fee:+l.data.fees||0,fund:0}));  // Torn's sell 'worth' is already after the 0.1% fee (checked against a real sale: 50,419,833 x $660.18 - 33,286,166 fee = worth)
    let nHold={...HOLD};const nTot={...SNAP.tot},booked=[];let a=0,pend=null;
    if(FL.hold&&(FL.res===SNAP.res||OLD)){const ks=new Set([...Object.keys(FL.hold),...Object.keys(FL.tot||{}),...Object.keys(SNAP.tot),...T.map(x=>x.ac)]);
      for(const k of ks){const keep=KEEP[k]||0,h0=FL.hold[k]||0,h1=HOLD[k]||0,d=h1-h0;
        if(!LG||!FL.tot){if(d){const c=d>0?-d*(SNAP.px[k]||0):-d*(SNAP.px[k]||0)*.999;FL.flows.push([cut,Math.round(c)]);a+=c}continue}  // no log: this minute's price
        // reconcile: book the earliest trades whose shares add up exactly to the change in holdings (the longest such run)
        const t0=FL.tot[k]||0,t1=SNAP.tot[k]||0,dt=t1-t0,c=T.filter(x=>x.ac===k);let m=-1,q=0;if(dt===0)m=-1;
        for(let i=0;i<c.length;i++){q+=c[i].buy?c[i].n:-c[i].n;if(q===dt)m=i}
        if(m<0&&dt!==0){nHold[k]=h0;nTot[k]=t0;pend=Math.min(pend??Infinity,FL.pend??Infinity,FL.at??cut,c.length?c[0].ts:cut);continue}  // the log hasn't caught up with this stock yet: wait
        const use=c.slice(0,m+1);
        // walk through the trades in order: only the part of each one above the dividend shares is the fund's
        let run=t0;for(const x of use){const b=run;run+=x.buy?x.n:-x.n;const part=Math.abs(Math.max(0,run-keep)-Math.max(0,b-keep))/(x.n||1);if(!part)continue;
          const v=(x.buy?-x.w:x.w)*part;FL.flows.push([x.ts,Math.round(v)]);a+=v;x.fund=part}
        booked.push(...use)}
      if(Math.abs(a)>=1)console.log(`cash book: ${a>0?'sold':'bought'} ${Math.round(Math.abs(a)/1e6)}m net${LG?' (exact, from the log)':''}`);
      if(OLD){for(const[k,d,v0]of moved(nTot)){
          // he already sold (or bought back) exactly these shares, and the fund holds the stock too, so the trade was booked as the fund's: it was his, so it's
          // undone at the money it moved, on the day it happened, and any fee is his. The earliest such trade counts.
          let v=v0,at=cut;const n=Math.abs(d),sell=d>0,m=[...(FL.trades||[]).map(t=>({ts:t[0],ac:t[1],buy:t[2]>0,n:t[3],w:t[4],fund:t[6],set:()=>{t[6]=0}})),...booked.map(x=>({...x,set:()=>{x.fund=0}}))]
            .filter(x=>x.ac===k&&x.buy!==sell&&x.n===n&&x.fund===1&&x.ts>cut-3*86400).sort((a,b)=>a.ts-b.ts)[0];
          if(m){v=sell?m.w:-m.w;m.set();if(m.ts>=monthTs(F.cur)&&m.ts>=(FL.start||0))at=m.ts}
          FL.flows.push([at,-Math.round(v)]);console.log(`dividend list: ${Math.abs(d)} ${k} ${d>0?'moved into':'taken out of'} the fund (${Math.round(Math.abs(v)/1e6)}m, not a gain or loss)`)}nHold=above(nTot,SNAP.keep)}}
    else if(LG)booked.push(...T.filter(x=>x.ts<=cut));  // first round: start from here
    if(LG&&!FL.filled){const m0=Math.floor(Date.UTC(+F.cur.slice(0,4),+F.cur.slice(5)-1,1)/1e3),cut0=(FL.at||cut)-120,H=await logSince('5510,5511',m0);
      if(H){const have=new Set((FL.trades||[]).map(t=>t[0]+'|'+t[3]+'|'+t[4])),old=H.filter(l=>l.timestamp<cut0&&!booked.some(x=>x.id===l.id)&&!have.has(l.timestamp+'|'+(+l.data.amount||0)+'|'+(+l.data.worth||0))).map(l=>[l.timestamp,SNAP.acr[l.data.stock],l.details.id===5510?1:-1,+l.data.amount||0,+l.data.worth||0,+l.data.fees||0,null]);
        FL.trades=(FL.trades||[]).concat(old).sort((a,b)=>a[0]-b[0]);console.log(`log: filled in ${old.length} earlier trades this month (shown on Trades and fees; their cash was already counted)`);FL.filled=1}}
    if(LG){FL.trades=(FL.trades||[]).concat(booked.map(x=>[x.ts,x.ac,x.buy?1:-1,x.n,x.w,x.fee,x.fund]));FL.seenT=[...(FL.seenT||[]),...booked.map(x=>[x.id,x.ts])].filter(x=>x[1]>=Math.min(pend??Infinity,cut)-900);FL.logOk=Math.floor(now)}
    FL.pend=pend;FL.hold=nHold;FL.tot=nTot;FL.res=SNAP.res;FL.at=cut}
  if(!wait&&FL.pend!=null)console.log('cash book: the log is missing a trade; its shares are left out of the value until it shows up');
  return{ok:!wait&&FL.pend==null,hold:FL.hold}}
// close any month that has ended (an hour's wait so Torn's end-of-month figures are final)
if(D&&now>=monthTs(ymAdd(D.cur,1))+3600){
  let closed=0;
  while(now>=monthTs(ymAdd(D.cur,1))+3600){
    const s=monthTs(D.cur),e=monthTs(ymAdd(D.cur,1));
    // a payment of 1b or more in the month that isn't recorded or ignored yet would land in the wrong month: wait for it (48 hours at most)
    if(LOGKEY&&FL){
      // every trade must be in the cash book before the month is closed; otherwise the close waits for the next round (48 hours at most)
      if(await tradingCost()==null||(!(await reconcile()).ok&&now<e+48*3600)){console.log(`${D.cur} closes once every trade is in the cash book`);fs.writeFileSync(FLF,JSON.stringify(FL));break}
      await readMoney();const P=FUNDCORE.unrecorded(D,FL.money,FL.names,s).filter(m=>m.ts<e),until=e+48*3600;
      if(P.length&&now<until){console.log(`${D.cur} closes once ${P.length} payment${P.length>1?'s':''} of 1b or more ${P.length>1?'are':'is'} recorded or ignored on the dashboard (or at ${new Date(until*1e3).toISOString()})`);WAIT={ym:D.cur,n:P.length,until};if(FL)fs.writeFileSync(FLF,JSON.stringify(FL));break}}
    const cb=FL?FUNDCORE.cashBook(D,FL,e-1):null;if(cb)D.autoTx=cb.tx;
    const sv=await savedValue(D.cur,e-1800),nf=FL?FL.flows.filter(f=>f[0]<e).length:null;
    let V=sv&&(sv.n==null||!FL||!LOGKEY||sv.n===nf)?sv.v:null,how='saved just before midnight';  // a value saved before all of that month's trades were booked isn't used  // the saved value already has the cash in it
    if(V==null&&LOGKEY){V=await valueAt(e,cb?cb.cash:0);how='rebuilt from the log at midnight';if(V==null){console.log(`Can't value ${D.cur} at midnight yet (log or Tornsy not readable); the close waits`);break}}
    if(V==null){V=await tradingCost();how='now (no log key)';if(V==null)throw new Error('Could not value the fund to close the month');if(cb)V+=cb.cash}
    const b=FUNDCORE.monthState(D,null).work,g=V-b+xw(D.cur,e);
    console.log(`Closing ${D.cur} at ${Math.round(V)} (${how})`);FUNDCORE.closeMonth(D,b?g/b:0,g,V);closed++;
  }
  if(closed){const files=await FUNDCORE.publishFiles(D,KEY);files['investors/records.json']=await FUNDCORE.lock(D,KEY);
  if(exists('investors/p'))for(const f of fs.readdirSync('investors/p'))if(!files['investors/p/'+f])fs.unlinkSync('investors/p/'+f);
  fs.mkdirSync('investors/p',{recursive:true});for(const[f,c]of Object.entries(files))fs.writeFileSync(f,JSON.stringify(c));
  F=files['investors/fund.json'];fs.writeFileSync('out/closed','1');}
}
// this month so far. Torn's figures for a date are the totals at the END of that day, so the month starts from the last day of last month.
// In the hour after a month ends (before it's closed), stop at the month's last day so next month's trades don't count.
// From December 2026: gain = today's value of the trading shares minus the money in the fund (start + deposits - withdrawals and fees).
// In the hour after a month ends (before it's closed), use the value saved just before midnight.
const mEnd=monthTs(ymAdd(F.cur,1)),ended=now>=mEnd,tS=ended?mEnd:now;
let V=null;
if(ended)V=(await savedValue(F.cur,mEnd-1800))?.v??null;
if(V==null){V=await tradingCost();
  // the cash book is brought up to date first (reconcile, above); the value then counts only shares whose cash is booked too, so a trade the log
  // hasn't shown yet can never look like a gain
  if(V!=null&&FL&&SNAP&&!ended){
    const rec=await reconcile();if(rec.hold)V=worth(rec.hold);
    await readMoney();
    const keep=Math.floor(now)-62*86400;if(FL.trades)FL.trades=FL.trades.filter(t=>t[0]>=keep);if(FL.money)FL.money=FL.money.filter(t=>t.ts>=keep);if(FL.divs)FL.divs=FL.divs.filter(t=>t.ts>=keep);
    fs.writeFileSync(FLF,JSON.stringify(FL))}
  if(V!=null&&FL){const cb=FUNDCORE.cashBook(D,FL,now);D.autoTx=cb.tx;V+=cb.cash;CASH=cb.cash}
  if(V!=null&&!ended)fs.writeFileSync('nav-state.json',JSON.stringify({ym:F.cur,v:V,at:now,n:FL?FL.flows.length:null}))}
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
    // the rent you'd really get: a new landlord has to match the cheap end of the identical islands on offer, so take the level the lowest tenth ask
    // (the middle asking price is what islands nobody has rented yet are asking). The renter pays the upkeep.
    const hmax=Math.max(0,...sal.map(x=>+x.happy||0)),price=Math.min(...sal.filter(x=>+x.happy===hmax).map(x=>+x.cost)),rents=ren.filter(x=>+x.happy===hmax).map(x=>+x.cost_per_day).sort((a,b)=>a-b);
    if(rents.length&&isFinite(price)&&price>0){const rent=rents[Math.floor(rents.length/10)];out.pi={rent,price,mo:rent*30.44/price}}}catch(e){}
  return out;
}
let cmp=null;try{const old=JSON.parse(fs.readFileSync('out-prev-compare.json','utf8'));if(Date.now()-old.at<15*60e3)cmp=old}catch(e){}
if(!cmp){cmp=await compare();fs.writeFileSync('out-prev-compare.json',JSON.stringify(cmp))}
// where the month is heading: the return so far plus what the model expects for the days left (the same sums as the dashboard's Projected net ROI)
function projection(){let S;try{S=JSON.parse(fs.readFileSync('proj-state.json','utf8'))}catch(e){return null}
  if(!base||!SNAP||now-S.day>3*86400)return null;const dl=Math.max(0,(mEnd-now)/86400);let inv=0,w=0,ex=0;
  for(const[a,sh]of Object.entries(SNAP.hold)){const v=sh*(SNAP.px[a]||0);if(!(v>0))continue;inv+=v;if(S.exp[a]!=null){w+=v;ex+=v*S.exp[a]}}
  const e10=w?ex/w-.001:0,d1=Math.min(10,dl),g1=inv*(Math.pow(1+e10,d1/10)-1),g2=(V+g1)*(Math.pow(1+S.mo,(dl-d1)/30.44)-1);return+((gain+g1+g2)/base).toFixed(6)}
const live={cur:F.cur,proj:projection(),gain:Math.round(gain),base:Math.round(base),roi:base?gain/base:null,v:Math.round(V),cash:Math.round(CASH),...(FL?{n:FL.flows.length}:{}),at:Date.now(),keyok,compare:cmp,...(WAIT?{closeWait:WAIT}:{})};
fs.writeFileSync('out/live.json',JSON.stringify(live));
console.log(`${F.cur} so far: ${(live.roi*100).toFixed(3)}%`);
// keep the public totals current (includes 39th's family-fund numbers for the investor page)
// only when the numbers changed (not just the timestamp), so it doesn't clash with saves from the dashboard
if(D&&keyok){try{const fj=JSON.stringify(FUNDCORE.fundAgg(D)),bare=t=>{try{const o=JSON.parse(t);delete o.updated;return JSON.stringify(o)}catch(e){return t}};if(!exists('investors/fund.json')||bare(fs.readFileSync('investors/fund.json','utf8'))!==bare(fj))fs.writeFileSync('investors/fund.json',fj)}catch(e){console.log('fund.json: '+e.message)}}
// once a day after Torn's midnight: log the day's moves (and post them to Discord if set up)
if(Date.now()/1e3%86400>=600){try{(await import('child_process')).execFileSync('node',['.github/scripts/moves.mjs'],{stdio:'inherit',timeout:240000})}catch(e){console.log('moves log failed: '+e.message)}}
// tonight's moves preview (refreshes itself every 20 minutes; locked with the Torn key)
try{(await import('child_process')).execFileSync('node',['.github/scripts/preview.mjs'],{stdio:'inherit',timeout:240000})}catch(e){console.log('preview failed: '+e.message)}
