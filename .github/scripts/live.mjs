// Works out the fund's return so far this month from Torn's live stock stats, every few minutes.
// Writes out/live.json (published to the "live" branch). When a month has ended, closes it in investors/data.json.
import fs from 'fs';
const KEY=process.env.TORN_KEY,BASE=process.env.TORN_BASE||'https://api.torn.com/';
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
// December 2026: Evan's CNC sales are left out of the fund's results (Torn's own recorded losses + fees for those sales)
const XW={'2026-12':[[1796143285,4658141820],[1796262891,4813783148],[1796358694,10526291273]]};
const xw=(ym,t)=>(XW[ym]||[]).filter(([ts])=>ts<=t).reduce((a,[,v])=>a+v,0);
const monthTs=ym=>{const[y,m]=ym.split('-').map(Number);return Date.UTC(y,m-1,1)/1e3};
const ymAdd=(ym,k)=>{const[y,m]=ym.split('-').map(Number),d=new Date(Date.UTC(y,m-1+k,1));return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')};
const FUNDCORE=new Function(fs.readFileSync('.github/scripts/fundcore.js','utf8')+'\nreturn FUNDCORE;')();
const now=Date.now()/1e3,exists=f=>fs.existsSync(f);
fs.mkdirSync('out',{recursive:true});
let F=exists('investors/fund.json')?JSON.parse(fs.readFileSync('investors/fund.json','utf8')):null;
if(!F){console.log('No fund records published yet.');process.exit(0)}
// can this job open the locked records? (needed to close the month)
let D=null,keyok=null;
if(exists('investors/records.json')){try{D=await FUNDCORE.unlock(JSON.parse(fs.readFileSync('investors/records.json','utf8')),KEY);keyok=true}catch(e){keyok=false;console.log('TORN_KEY cannot open the locked records')}}
// the fund's trading money: what the trading shares cost (dividend shares are Evan's own); sets the manager's residual account at each close
async function tradingCost(){
  try{const dir=fs.readdirSync('.').find(d=>d.startsWith('fund-')&&fs.existsSync(d+'/index.html'));
    const RES=JSON.parse(fs.readFileSync(dir+'/index.html','utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
    const mk=(await api('torn/?selections=stocks')).stocks,mine=(await api('user/?selections=stocks')).stocks||{};let c=0;
    for(const s of Object.values(mine)){const m=mk[s.stock_id];if(!m)continue;const tot=+s.total_shares||0,trd=Math.max(0,tot-(RES[m.acronym]||0));let lc=0,ls=0;
      for(const t of Object.values(s.transactions||{})){lc+=t.shares*t.bought_price;ls+=t.shares}if(ls)c+=lc/ls*trd}
    return c}catch(e){console.log('Could not read holdings: '+e.message);return null}
}
// close any month that has ended (an hour's wait so Torn's end-of-month figures are final)
if(D&&now>=monthTs(ymAdd(D.cur,1))+3600){
  while(now>=monthTs(ymAdd(D.cur,1))+3600){
    const s=monthTs(D.cur),e=monthTs(ymAdd(D.cur,1));
    const g=(await net(e-86400))-(await net(s-86400))+xw(D.cur,e)+FUNDCORE.feesCharged(D,e),b=FUNDCORE.monthState(D,null).base;
    console.log(`Closing ${D.cur}`);FUNDCORE.closeMonth(D,b?g/b:0,g,await tradingCost());
  }
  const files=await FUNDCORE.publishFiles(D,KEY);files['investors/records.json']=await FUNDCORE.lock(D,KEY);
  if(exists('investors/p'))for(const f of fs.readdirSync('investors/p'))if(!files['investors/p/'+f])fs.unlinkSync('investors/p/'+f);
  fs.mkdirSync('investors/p',{recursive:true});for(const[f,c]of Object.entries(files))fs.writeFileSync(f,JSON.stringify(c));
  F=files['investors/fund.json'];fs.writeFileSync('out/closed','1');
}
// this month so far. Torn's figures for a date are the totals at the END of that day, so the month starts from the last day of last month.
// In the hour after a month ends (before it's closed), stop at the month's last day so next month's trades don't count.
const mEnd=monthTs(ymAdd(F.cur,1)),ended=now>=mEnd,tS=ended?mEnd:now;
const s0=await net(monthTs(F.cur)-86400),s1=await net(ended?mEnd-86400:0);
const fees=(F.wfees||[]).filter(([ts])=>ts<=tS).reduce((a,[,f])=>a+f,0);
const gain=s1-s0+xw(F.cur,tS)+fees,base=F.base;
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
const live={cur:F.cur,gain:Math.round(gain),base:Math.round(base),roi:base?gain/base:null,at:Date.now(),keyok,compare:cmp};
fs.writeFileSync('out/live.json',JSON.stringify(live));
console.log(`${F.cur} so far: ${(live.roi*100).toFixed(3)}%`);
