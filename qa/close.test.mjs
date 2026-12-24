// Month close when the live job was down over midnight (no value saved in the 30 minutes before): the month must close at the fund's
// value AT midnight, rebuilt from the log and Tornsy's 5-minute prices, not at the value when the job comes back. If a price can't be
// read, the close waits. Made-up values in Torn's real log shapes. Run: node qa/close.test.mjs
import fs from 'fs';import os from 'os';import path from 'path';import {execFile} from 'child_process';import {promisify} from 'util';const run=promisify(execFile);
import {STATE,initPrices,serve,trade,logAdd} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8811,BASE=`http://127.0.0.1:${PORT}`;
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};const B=v=>(v/1e9).toFixed(3)+'b';
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));
for(const f of ['dashboard/index.html','.github/scripts/fundcore.js','.github/scripts/live.mjs'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors/p'),{recursive:true});STATE.repo=repo;initPrices();
const RES0=JSON.parse(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
STATE.holdings={...RES0};const add=(a,sh)=>STATE.holdings[a]=(STATE.holdings[a]||0)+sh;
add('ELT',Math.round(300e9/STATE.prices.ELT));add('IIL',Math.round(125e9/STATE.prices.IIL));
const val=()=>Object.entries(STATE.holdings).reduce((a,[k,sh])=>a+Math.max(0,sh-(RES0[k]||0))*STATE.prices[k],0);
// a month that ends at e (made-up dates: December 2027, so nothing real is touched)
const ym='2027-12',pm='2027-11',e=Date.UTC(2028,0,1)/1e3,V0=val(),dfS=Math.round(V0-400e9-50e9);
const rec={v:1,cur:ym,months:[[pm,445e9,4.4e9,1]],residual:'Darkfire',family:{'39th':true,NDG:true,Darkfire:true},hist:{'39th':[[pm,396e9,400e9],[ym,400e9,null]],NDG:[[pm,49.5e9,50e9],[ym,50e9,null]],Darkfire:[[pm,dfS/1.01,dfS],[ym,dfS,null]]},tx:[],updated:Date.now()-3600e3,settings:{}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));fs.writeFileSync(path.join(repo,'investors/fund.json'),JSON.stringify(FC.fundAgg(rec)));
const srv=await serve(PORT);
const job=async at=>{const o=await run('node',['.github/scripts/live.mjs'],{cwd:repo,env:{...process.env,QA_NOW:String(at*1e3),TORN_KEY:KEY,TORN_LOG_KEY:'LOGKEYLOGKEYLOG1',TORN_BASE:BASE+'/',TORNSY_BASE:BASE+'/tornsy/',LIVE_RAW:BASE+'/nolive/',GITHUB_REPOSITORY:'x/y'},timeout:120000}).catch(err=>{console.log(err.stdout,err.stderr);throw err});
  const D=await FC.unlock(JSON.parse(fs.readFileSync(path.join(repo,'investors/records.json'),'utf8')),KEY);return{D,out:o.stdout}};
// the job runs until 8 PM on the last day, then is down until after midnight
await job(e-4*3600);await job(e-4*3600+60);
// 10 PM: a sale (its cash isn't booked yet when the job is down); 12:30 AM: a buy, next month's business
const n=Math.round(20e9/STATE.prices.ELT),gross=trade(false,'ELT',n,e-7200),proceeds=gross-Math.ceil(gross*.001);
const P0={...STATE.prices},held0={...STATE.holdings};
trade(true,'IIL',Math.round(10e9/STATE.prices.IIL),e+1800);
const expect=Object.entries(held0).reduce((a,[k,sh])=>a+Math.max(0,sh-(RES0[k]||0))*P0[k],0)+proceeds;  // at midnight: the shares then, at midnight prices, plus the sale's cash
// prices move after midnight
for(const k of Object.keys(STATE.prices))STATE.prices[k]*=k==='ELT'?1.05:0.92;
// 1. Tornsy has no 5-minute prices yet: the close waits
STATE.m5={};let J=await job(e+3600+120);
ok(J.D.cur===ym&&/the close waits/.test(J.out),'no midnight prices yet: the month stays open and the close waits');
// 2. prices readable, but a 3b payment came in at 11 PM that isn't recorded or ignored yet: the close waits for it, and says so
STATE.m5={};for(const k of Object.keys(P0))STATE.m5[k]=[[e-600,P0[k]*1.01,P0[k]*1.02,P0[k]*.99,P0[k]*1.003,5],[e-300,P0[k],P0[k],P0[k],P0[k],7],[e+300,STATE.prices[k],STATE.prices[k],STATE.prices[k],STATE.prices[k],3]];
logAdd(4810,'Money receive',{money:3e9,sender:555,message:'deposit'},e-3600);STATE.names[555]='LateGuy';
J=await job(e+3600+150);const L1=JSON.parse(fs.readFileSync(path.join(repo,'out/live.json'),'utf8'));
ok(J.D.cur===ym&&/closes once 1 payment of 1b or more is recorded or ignored/.test(J.out)&&L1.closeWait&&L1.closeWait.n===1,'an unrecorded 3b payment from 11 PM: the month waits for it, and the dashboard is told: '+JSON.stringify(L1.closeWait));
{const F=JSON.parse(fs.readFileSync(path.join(repo,'flows-state.json'),'utf8')),m=F.money.find(x=>x.amt===3e9);
 ok(m&&FC.unrecorded(J.D,F.money,F.names,Date.UTC(2027,11,1)/1e3).length===1,'  the shared check lists it');
 const D2=JSON.parse(JSON.stringify(J.D));D2.settings={tst_logIgnore:{v:{ids:[m.id],who:[]},t:Date.now()}};
 ok(FC.unrecorded(D2,F.money,F.names,Date.UTC(2027,11,1)/1e3).length===0,'  ignoring it on the dashboard (a synced setting) clears it');
 const D3=JSON.parse(JSON.stringify(J.D));D3.tx.push({id:'z',ts:e-3500,ym,name:'NDG',type:'dep',amt:3e9,fee:0,desc:'You were sent $3,000,000,000 from LateGuy',logId:m.id});
 ok(FC.unrecorded(D3,F.money,F.names,Date.UTC(2027,11,1)/1e3).length===0,'  and so does recording it')}
// 48 hours after the month ended it closes anyway, at the value at midnight
J=await job(e+48*3600+60);
const m=J.out.match(/Closing 2027-12 at (\d+) \(([^)]+)\)/),got=m?+m[1]:null;
ok(J.D.cur==='2028-01'&&m&&/rebuilt from the log/.test(m[2]),'48 hours on, it closes anyway, rebuilt from the log: '+(m?m[0]:J.out.slice(-300)));
ok(got!=null&&Math.abs(got-expect)<2,`  at the value at midnight: ${B(got||0)} (expected ${B(expect)}; the value now would be ${B(val())})`);
const g=J.D.months.find(x=>x[0]===ym);ok(g&&Math.abs(g[2]-(expect-450e9))<2,`  December's gain = midnight value minus the money in it: ${B(g?g[2]:0)} (expected ${B(expect-450e9)})`);
// 3. next round: January carries on from that value, and the 12:30 AM buy is January's business
J=await job(e+48*3600+120);
ok(J.D.cur==='2028-01'&&!/Closing/.test(J.out),'next round: nothing closes twice');
// 4. found by GPT-6.3 Astra on Dec 24, 2026: just before midnight he sells his own dividend shares and buys fund stock with the money, while the log is down.
// The value saved then must not hand that money out as January's gain, and it must be his in February.
{const e2=Date.UTC(2028,1,1)/1e3,live=()=>JSON.parse(fs.readFileSync(path.join(repo,'out/live.json'),'utf8')),setM5=()=>{for(const k of Object.keys(STATE.prices))STATE.m5[k]=[[e2-300,STATE.prices[k],STATE.prices[k],STATE.prices[k],STATE.prices[k],7]]};setM5();
 for(const how of ['log down at the last save','job down from 11:40 PM']){
  if(how[0]==='j'){fs.cpSync(path.join(repo,'..','keep-'+path.basename(repo)),repo,{recursive:true,force:true});STATE.holdings={...STATE.k.h};STATE.log=STATE.k.l.slice()}
  else{await job(e2-1300);await job(e2-1200);STATE.k={h:{...STATE.holdings},l:STATE.log.slice()};fs.cpSync(repo,path.join(repo,'..','keep-'+path.basename(repo)),{recursive:true})}
  const g0=live().gain,c0=live().cash,dk=RES0.WLT;trade(false,'WLT',dk,e2-900);const cost=trade(true,'ELT',Math.floor(25e9/STATE.prices.ELT),e2-880);
  if(how[0]==='l'){STATE.logDown=true;await job(e2-600);ok(Math.abs(live().gain-g0)<5,how+': the saved value has no made-up gain');STATE.logDown=false}
  const R=await job(e2+3700),jan=R.D.months.find(x=>x[0]==='2028-01'),dep=R.D.tx.filter(t=>t.ym==='2028-01'&&t.auto&&t.ts>e2-86400).reduce((q,t)=>q+t.amt,0),feb=Object.values(R.D.hist).reduce((q,h)=>q+((h.find(x=>x[0]==='2028-02')||[])[1]||0),0);
  ok(R.D.cur==='2028-02'&&jan&&Math.abs(jan[2]-g0)<5,`${how}: January closes with the same gain as before his 25b went in (${B(jan?jan[2]:0)}, want ${B(g0)})`);
  ok(Math.abs(dep-(cost-c0))<5&&Math.abs(feb-val())<5e6,`  his ${B(dep)} is a deposit, and February starts with the whole fund (${B(feb)}, worth ${B(val())})`)}
 fs.rmSync(path.join(repo,'..','keep-'+path.basename(repo)),{recursive:true,force:true})}
srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
