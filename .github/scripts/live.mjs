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
let F=exists('investors/fund.json')?JSON.parse(fs.readFileSync('investors/fund.json','utf8')):exists('investors/data.json')?FUNDCORE.fundAgg(JSON.parse(fs.readFileSync('investors/data.json','utf8'))):null;
if(!F){console.log('No fund records published yet.');process.exit(0)}
let closed=false;
// close any month that has ended (waiting an hour so Torn's end-of-month figures are final)
if(now>=monthTs(ymAdd(F.cur,1))+3600){
  if(!exists('investors/records.json')){console.log('Month ended but the locked records are not published yet.');process.exit(0)}
  const D=await FUNDCORE.unlock(JSON.parse(fs.readFileSync('investors/records.json','utf8')),KEY).catch(()=>{throw new Error('The fund records are locked with a different Torn key than the TORN_KEY secret.')});
  while(now>=monthTs(ymAdd(D.cur,1))+3600){
    const s=monthTs(D.cur),e=monthTs(ymAdd(D.cur,1));
    const g=(await net(e-86400))-(await net(s-86400))+xw(D.cur,e),b=FUNDCORE.monthState(D,null).base;
    console.log(`Closing ${D.cur}`);FUNDCORE.closeMonth(D,b?g/b:0,g);closed=true;
  }
  const files=await FUNDCORE.publishFiles(D,KEY);files['investors/records.json']=await FUNDCORE.lock(D,KEY);
  if(exists('investors/p'))for(const f of fs.readdirSync('investors/p'))if(!files['investors/p/'+f])fs.unlinkSync('investors/p/'+f);
  fs.mkdirSync('investors/p',{recursive:true});for(const[f,c]of Object.entries(files))fs.writeFileSync(f,JSON.stringify(c));
  F=files['investors/fund.json'];
}
// this month so far: Torn's figures for a date are the totals at the END of that day, so start from the last day of last month
const s0=await net(monthTs(F.cur)-86400),s1=await net(0),gain=s1-s0+xw(F.cur,now),base=F.base;
// can this job open the locked records? (needed to close the month)
let keyok=null;if(exists('investors/records.json')){try{await FUNDCORE.unlock(JSON.parse(fs.readFileSync('investors/records.json','utf8')),KEY);keyok=true}catch(e){keyok=false;console.log('TORN_KEY cannot open the locked records')}}
const live={cur:F.cur,gain:Math.round(gain),base:Math.round(base),roi:base?gain/base:null,at:Date.now(),keyok};
fs.mkdirSync('out',{recursive:true});fs.writeFileSync('out/live.json',JSON.stringify(live));
if(closed)fs.writeFileSync('out/closed','1');
console.log(`${F.cur} so far: ${(live.roi*100).toFixed(3)}%`);
