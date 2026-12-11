// Evan's spare change: when he buys more than he sells, the extra is his own cash and goes to his Darkfire account (a top-up), not the
// fund's return. Checks the cash-book rules, the live job reading real share changes, and the dashboard. Run: node qa/spare.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';import {execFile} from 'child_process';import {promisify} from 'util';const run=promisify(execFile);
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8801,BASE=`http://127.0.0.1:${PORT}`;
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};const B=v=>(v/1e9).toFixed(3)+'b';
// ---- 1. the rules, on a 425b fund (39th 400b, Darkfire 25b), prices flat ----
const ym=new Date().toISOString().slice(0,7),M0=Date.UTC(+ym.slice(0,4),+ym.slice(5)-1,1)/1e3,day=k=>M0+k*86400;
const mkD=()=>({v:1,cur:ym,months:[],residual:'Darkfire',family:{'39th':true,Darkfire:true},hist:{'39th':[[ym,400e9,null]],Darkfire:[[ym,25e9,null]]},tx:[]});
const book=(D,flows,now,tx=[])=>{D.tx.push(...tx);const FL={start:M0,cash0:0,flows};const r=FC.cashBook(D,FL,now);D.autoTx=r.tx;return r};
const top=r=>r.tx.reduce((a,t)=>a+t.amt,0);
{const D=mkD(),r=book(D,[[day(2)+3600,99.9e9],[day(2)+3700,-100.01e9]],day(5));  // sold 100b of A (99.9b after fee), bought 100.01b of B
 ok(Math.abs(top(r)-110e6)<2&&r.tx[0].name==='Darkfire'&&r.cash===0,`spare change: sold 100b, bought 100.01b: ${B(top(r))} top-up to Darkfire`);
 const MS=FC.monthState(D,null),V=425e9-100e9+100.01e9+r.cash;  // shares now worth: 425 - 100 sold + 100.01 bought
 ok(Math.abs(MS.work-(425e9+110e6))<2,`  the money in the fund goes up by the top-up: ${B(MS.work)}`);
 ok(Math.abs((V-MS.work)+100e6)<2,`  no fake gain from it: the only change is the 100m sell fee, a real cost (${B(V-MS.work)})`)}
{const D=mkD(),r=book(D,[[day(3)+3600,-1e9]],day(5),[{id:'d',ts:day(3)+7200,ym,name:'NDG',type:'dep',amt:1e9,fee:0}]);
 ok(top(r)===0,'investor deposit recorded after the buy it paid for (same day): no top-up')}
{const D=mkD(),r=book(D,[[day(3)+3600,-1e9]],day(5),[{id:'d',ts:day(3)-60,ym,name:'NDG',type:'dep',amt:1e9,fee:0}]);
 ok(top(r)===0&&r.cash===0,'investor deposit, then the buy: no top-up, no cash left')}
{const D=mkD(),r=book(D,[[day(3)+7200,10e9]],day(5),[{id:'w',ts:day(3)+3600,ym,name:'39th',type:'wd',amt:10e9,fee:10e6}]);
 ok(top(r)===0&&r.cash===0,'payout sent first, shares sold after (same day): no top-up')}
{const D=mkD(),r=book(D,[[day(3)+3600,50e9]],day(5));ok(top(r)===0&&Math.abs(r.cash-50e9)<1,`sold and not reinvested: the cash (${B(r.cash)}) stays the fund's`)}
{const D=mkD(),r=book(D,[[day(1)+3600,-5e6],[day(2)+3600,-7e6],[day(3)+3600,20e9],[day(3)+3700,-20e9]],day(5));
 ok(r.tx.length===2&&Math.abs(top(r)-12e6)<2,`two days of spare change: ${r.tx.map(t=>B(t.amt)).join(' + ')}; a later even switch adds none`)}
// month end locks them in, once
{const D=mkD();const r=book(D,[[day(2)+3600,-30e6]],day(40));const n0=D.tx.length;
 const mine=r.tx.filter(t=>t.ym===ym);FC.closeMonth(D,0.01,4.25e9,425e9*1.01+30e6);
 const locked=D.tx.filter(t=>t.auto);ok(locked.length===mine.length&&locked.every(t=>t.ym===ym),'month end: that month\'s top-ups are saved into the records');
 const r2=FC.cashBook(D,{start:M0,cash0:0,flows:[[day(2)+3600,-30e6]]},day(40));D.autoTx=r2.tx;
 const MS=FC.monthState(D,null);ok(!Object.values(MS.rows).some(o=>o.tx.some(t=>t.auto&&t.ym!==D.cur)),'and next month doesn\'t count them again');
 FC.closeMonth(D,0,0,D.hist.Darkfire.at(-1)[1]+D.hist['39th'].at(-1)[1]);ok(D.tx.filter(t=>t.auto).length===locked.length,'closing again doesn\'t duplicate them')}
// ---- 2. the live job, on a fake Torn account ----
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));
for(const f of ['dashboard/index.html','.github/scripts/fundcore.js','.github/scripts/live.mjs'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors/p'),{recursive:true});STATE.repo=repo;initPrices();
const RES0=JSON.parse(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
STATE.holdings={...RES0};const add=(a,sh)=>STATE.holdings[a]=(STATE.holdings[a]||0)+sh;
const val=()=>Object.entries(STATE.holdings).reduce((a,[k,sh])=>a+Math.max(0,sh-(RES0[k]||0))*STATE.prices[k],0);
add('ELT',Math.round(300e9/STATE.prices.ELT));add('IIL',Math.round(125e9/STATE.prices.IIL));
const V0=val(),rec=mkD(),pm=FC.ymAdd(ym,-1),dfS=Math.round(V0-400e9);rec.months=[[pm,420e9,4.2e9,1]];rec.hist['39th']=[[pm,396e9,400e9],[ym,400e9,null]];rec.hist.Darkfire=[[pm,dfS/1.01,dfS],[ym,dfS,null]];rec.updated=Date.now()-3600e3;rec.settings={};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));fs.writeFileSync(path.join(repo,'investors/fund.json'),JSON.stringify(FC.fundAgg(rec)));
const srv=await serve(PORT);
const job=async()=>{const o=await run('node',['.github/scripts/live.mjs'],{cwd:repo,env:{...process.env,TORN_KEY:KEY,TORN_BASE:BASE+'/',LIVE_RAW:BASE+'/nolive/',GITHUB_REPOSITORY:'x/y'},timeout:120000});
  const L=JSON.parse(fs.readFileSync(path.join(repo,'out/live.json'),'utf8')),FL=await FC.unlock(JSON.parse(fs.readFileSync(path.join(repo,'out/flows.json'),'utf8')),KEY);
  const D=await FC.unlock(JSON.parse(fs.readFileSync(path.join(repo,'investors/records.json'),'utf8')),KEY),cb=FC.cashBook(D,FL,Date.now()/1e3);
  return{L,FL,tops:top(cb),cash:cb.cash,out:o.stdout.trim()}};
let J=await job();const R0=J.L.roi;ok(J.FL.start>0&&!J.FL.flows.length&&J.tops===0,`job, first round: starts a cash book (return ${(R0*100).toFixed(4)}%, from the December CNC adjustment)`);
// Evan buys 10m of IIL with cash on hand
add('IIL',Math.round(10e6/STATE.prices.IIL));J=await job();
ok(Math.abs(J.tops-10e6)<STATE.prices.IIL+1&&Math.abs(J.L.roi-R0)<1e-6,`bought 10m with his own cash: top-up ${B(J.tops)}, fund return still ${(J.L.roi*100).toFixed(5)}%`);
// a switch: sell 50b of ELT, buy 50b of IIL with the proceeds plus 2b of his own
const se=Math.round(50e9/STATE.prices.ELT),got=se*STATE.prices.ELT*.999;add('ELT',-se);add('IIL',Math.round((got+2e9)/STATE.prices.IIL));J=await job();
ok(Math.abs(J.tops-(10e6+2e9))<5e5,`switch with 2b of his own on top: top-ups now ${B(J.tops)}`);
{const fee=se*STATE.prices.ELT*.001,exp=(J.L.gain-(R0*J.L.base));ok(Math.abs(J.L.gain-(R0*(J.L.base-2.01e9)-fee))<5e5,`  fund return moves only by the sell fee: gain ${B(J.L.gain)}, expected ${B(R0*(J.L.base-2.01e9)-fee)} (fee ${B(fee)})`)}
// sells 20b and hasn't bought yet: the cash still counts
// (the same Torn day, so his 2.01b from earlier today is netted against it: spare change is settled at the end of each day)
const s2=Math.round(20e9/STATE.prices.ELT);add('ELT',-s2);const g0=J.L.gain,tp0=J.tops;J=await job();
{const fee=s2*STATE.prices.ELT*.001,exp=s2*STATE.prices.ELT*.999-tp0;
 ok(Math.abs(J.cash-exp)<1e3&&J.tops===0&&J.L.cash>0,`sold 20b, not bought yet: ${B(J.cash)} cash counts in the fund (20b less fee, less today's ${B(tp0)} of his own, which it now covers)`);
 ok(Math.abs(J.L.gain-g0+fee)<1e5,`  the fund's gain moves only by that sale's fee: ${B(J.L.gain-g0)} (fee ${B(fee)})`)}
// then buys with it: no top-up
add('IIL',Math.round(J.cash/STATE.prices.IIL)-1);const t0=J.tops;J=await job();ok(Math.abs(J.tops-t0)<STATE.prices.IIL*2,`then buys with that cash: no new top-up (${B(J.tops)})`);
add('ELT',Math.round(30e6/STATE.prices.ELT));J=await job();ok(J.tops>29e6&&J.tops<31e6,`then 30m more of his own: top-up ${B(J.tops)}`);
const flowsBody=fs.readFileSync(path.join(repo,'out/flows.json'),'utf8');
// a new runner (no local copy) and nothing published: it leaves the cash book alone rather than starting over
const keep=fs.readFileSync(path.join(repo,'flows-state.json'),'utf8');fs.unlinkSync(path.join(repo,'flows-state.json'));fs.rmSync(path.join(repo,'out'),{recursive:true,force:true});fs.mkdirSync(path.join(repo,'out'));
await run('node',['.github/scripts/live.mjs'],{cwd:repo,env:{...process.env,TORN_KEY:KEY,TORN_BASE:BASE+'/',LIVE_RAW:'http://127.0.0.1:1/',GITHUB_REPOSITORY:'x/y'},timeout:120000});
ok(!fs.existsSync(path.join(repo,'flows-state.json'))&&!fs.existsSync(path.join(repo,'out/flows.json')),'published cash book unreachable: this round leaves it alone (doesn\'t start a new one)');
fs.writeFileSync(path.join(repo,'flows-state.json'),keep);
// ---- 3. the dashboard ----
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  if(u.host==='raw.githubusercontent.com'&&u.pathname.endsWith('/live/flows.json'))return r.fulfill({status:200,contentType:'application/json',body:flowsBody});
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});
await page.goto(BASE+'/repo/dashboard/index.html#investors');await page.waitForFunction(()=>__qa.IM&&__qa.mtd&&document.querySelector('tr[data-inv="Darkfire"]'),null,{timeout:60000}).catch(async e=>{console.log('dash state:',JSON.stringify(await page.evaluate(()=>({IM:!!__qa.IM,mtd:__qa.mtd,rows:[...document.querySelectorAll('tr[data-inv]')].map(r=>r.dataset.inv)}))),errs);throw e});await page.waitForTimeout(4000);
const d=await page.evaluate(()=>({auto:(__qa.DATA.autoTx||[]).map(t=>t.amt),saved:Object.keys(JSON.parse(JSON.stringify(__qa.DATA))).includes('autoTx'),roi:__qa.mtd.roi,
  rec:[...document.querySelectorAll('#recList tr, #recT tr, [data-pid="inv-rec"] table tbody tr')].map(r=>({t:r.innerText.replace(/\s+/g,' '),del:!!r.querySelector('[data-txdel]')})).filter(r=>/TOP-UP/.test(r.t))}));
ok(J.tops>0&&Math.abs(d.auto.reduce((a,b)=>a+b,0)-J.tops)<1,`dashboard: same top-ups as the job (${d.auto.map(B).join(', ')})`);
ok(Math.abs(d.roi-J.L.roi)<2e-4,`dashboard: same return as the job (${(d.roi*100).toFixed(4)}% vs ${(J.L.roi*100).toFixed(4)}%)`);
ok(!d.saved,'dashboard: automatic top-ups are never saved into the records mid-month');
ok(d.rec.length>=1&&d.rec.every(r=>!r.del&&/automatically/.test(r.t)),`dashboard: Record panel lists them as TOP-UP, with no delete button: ${JSON.stringify(d.rec).slice(0,200)}`);
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
