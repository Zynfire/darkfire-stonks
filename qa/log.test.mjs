// The Torn log (Full Access key): exact cash book, trades and fees, money to confirm, dividends received. Log entries use Torn's real v2 shapes
// (checked against Evan's log on Dec 13), with made-up values. Run: node qa/log.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';import {execFile} from 'child_process';import {promisify} from 'util';const run=promisify(execFile);
import {STATE,initPrices,serve,handle,logAdd,trade,idOf} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8807,BASE=`http://127.0.0.1:${PORT}`;
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};const B=v=>(v/1e9).toFixed(3)+'b';
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));
for(const f of ['dashboard/index.html','.github/scripts/fundcore.js','.github/scripts/live.mjs'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors/p'),{recursive:true});STATE.repo=repo;initPrices();
const RES0=JSON.parse(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
STATE.holdings={...RES0};const add=(a,sh)=>STATE.holdings[a]=(STATE.holdings[a]||0)+sh;
add('ELT',Math.round(300e9/STATE.prices.ELT));add('IIL',Math.round(125e9/STATE.prices.IIL));
const val=()=>Object.entries(STATE.holdings).reduce((a,[k,sh])=>a+Math.max(0,sh-(RES0[k]||0))*STATE.prices[k],0);
const ym=new Date().toISOString().slice(0,7),pm=FC.ymAdd(ym,-1),V0=val(),dfS=Math.round(V0-400e9-50e9);
const rec={v:1,cur:ym,months:[[pm,445e9,4.4e9,1]],residual:'Darkfire',family:{'39th':true,NDG:true,Darkfire:true},hist:{'39th':[[pm,396e9,400e9],[ym,400e9,null]],NDG:[[pm,49.5e9,50e9],[ym,50e9,null]],Darkfire:[[pm,dfS/1.01,dfS],[ym,dfS,null]]},tx:[],updated:Date.now()-3600e3,settings:{},shellPlayers:{zentiq:'R'}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));fs.writeFileSync(path.join(repo,'investors/fund.json'),JSON.stringify(FC.fundAgg(rec)));
const srv=await serve(PORT);
const job=async(logKey=true)=>{const o=await run('node',['.github/scripts/live.mjs'],{cwd:repo,env:{...process.env,TORN_KEY:KEY,TORN_LOG_KEY:logKey?'LOGKEYLOGKEYLOG1':'',TORN_BASE:BASE+'/',LIVE_RAW:BASE+'/nolive/',GITHUB_REPOSITORY:'x/y'},timeout:120000});
  const FL=await FC.unlock(JSON.parse(fs.readFileSync(path.join(repo,'out/flows.json'),'utf8')),KEY),D=await FC.unlock(JSON.parse(fs.readFileSync(path.join(repo,'investors/records.json'),'utf8')),KEY);
  const cb=FC.cashBook(D,FL,Date.now()/1e3);return{FL,tops:cb.tx.reduce((a,t)=>a+t.amt,0),cash:cb.cash,L:JSON.parse(fs.readFileSync(path.join(repo,'out/live.json'),'utf8')),out:o.stdout}};
let J=await job();ok(J.FL.start>0&&J.tops===0,'first round: starts the cash book');
// 1. a switch at the trade's real prices; by the job's next round the market has moved 2%: the cash book must use the log's prices, not the minute's
const now=Math.floor(Date.now()/1e3),se=Math.round(50e9/STATE.prices.ELT);
const got=trade(false,'ELT',se,now),feeE=Math.round(got*.001),nb=Math.round((got-feeE+3e9)/STATE.prices.IIL),cost=trade(true,'IIL',nb,now+1);
const exact=cost-(got-feeE);STATE.prices.ELT*=1.02;STATE.prices.IIL*=0.98;J=await job();
ok(Math.abs(J.tops-exact)<2,`switch with ~3b of his own: top-up ${B(J.tops)} = exactly what the log says (${B(exact)}), not the moved prices`);
ok(/exact, from the log/.test(J.out),'  the job says it used the log');
ok(J.FL.trades&&J.FL.trades.length===2&&J.FL.trades.some(t=>t[1]==='ELT'&&t[2]===-1&&t[5]===feeE)&&J.FL.trades.some(t=>t[1]==='IIL'&&t[2]===1),'  both trades kept, with the exact sell fee: '+JSON.stringify(J.FL.trades&&J.FL.trades.map(t=>t.slice(1))));
// 2. buying dividend shares up to the kept amount isn't fund money
const dv=Object.keys(RES0).find(a=>RES0[a]>1e5&&STATE.prices[a]);STATE.holdings[dv]-=100000;let t0=J.tops;J=await job();
trade(true,dv,100000,Math.floor(Date.now()/1e3)-5);J=await job();ok(Math.abs(J.tops-t0)<1,`buying back ${dv} dividend shares (up to the kept amount) is not fund money: top-ups still ${B(J.tops)}`);
// 3. money in and out, and dividends
const ts=Math.floor(Date.now()/1e3);STATE.names={2029519:'JDWV',2199593:'NDG',3426956:'Busy',777:'Zentiq'};
logAdd(4441,'Trade money incoming',{money:1000000000,parsed_trade_id:1,trade_id:'[view]',user:2029519},ts-40);
logAdd(4810,'Money receive',{money:3000000000,sender:2199593,message:'NotDatStonks'},ts-35);
logAdd(4441,'Trade money incoming',{money:7378943458,parsed_trade_id:2,trade_id:'[view]',user:3426956},ts-30);
logAdd(4800,'Money send',{anonymous:0,message:'stonk fund balance',money:86000000,receiver:777},ts-25);
logAdd(4810,'Money receive',{money:48345,sender:777,message:''},ts-20);
logAdd(5531,'Stock special money',{money:12000000,stock:idOf('TCT')||5},ts-15);logAdd(5530,'Stock special item',{item:{364:1},stock:idOf('FHG')||19},ts-10);
J=await job();
ok(J.FL.money&&J.FL.money.length===5&&J.FL.money.filter(m=>m.dir>0).length===4,`money in/out kept: ${J.FL.money&&J.FL.money.map(m=>(m.dir>0?'+':'-')+B(m.amt)+' '+m.via).join(', ')}`);
ok(J.FL.names&&J.FL.names[2029519]==='JDWV'&&J.FL.names[2199593]==='NDG','  player names looked up: '+JSON.stringify(J.FL.names));
ok(J.FL.divs&&J.FL.divs.length===2&&J.FL.divs.some(d=>d.money===12000000),'  dividends kept: '+JSON.stringify(J.FL.divs));
J=await job();ok(J.FL.money.length===5&&J.FL.trades.length===3&&J.FL.divs.length===2,`a second round doesn't count anything twice (${J.FL.money.length} money, ${J.FL.trades.length} trades, ${J.FL.divs.length} dividends)`);
// 4. without the log key the job still works (minute prices)
const J2=await job(false);ok(J2.L&&J2.L.roi!=null,'no log key: the job still runs and publishes');
// ---- the dashboard ----
fs.writeFileSync(path.join(repo,'investors/records.json'),fs.readFileSync(path.join(repo,'investors/records.json')));
const flowsBody=fs.readFileSync(path.join(repo,'out/flows.json'),'utf8');
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  if(u.host==='raw.githubusercontent.com'&&u.pathname.endsWith('/live/flows.json'))return r.fulfill({status:200,contentType:'application/json',body:flowsBody});
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});
await page.goto(BASE+'/repo/dashboard/index.html#picks');await page.waitForFunction(()=>window.__qa&&__qa.IM&&document.querySelector('#costK .kpi'),null,{timeout:60000}).catch(e=>{console.log('page errors:',errs.join(' | '));throw e});await page.waitForTimeout(1500);
const c=await page.evaluate(()=>({k:[...document.querySelectorAll('#costK .kpi')].map(x=>x.innerText.replace(/\s+/g,' ')),rows:document.querySelectorAll('#costT tbody tr').length,note:document.querySelector('#costNote').textContent}));
ok(c.k[0]&&c.k[0].includes(B(feeE).replace(/0+b$/,'').slice(0,4))||c.k[0]&&/Sell fees this month \$[\d.]+m 1 sale/.test(c.k[0]),'Trades and fees: '+c.k.join(' | '));
{const f=c.k[0].match(/\$([\d.]+)([mb])/),fv=f?+f[1]*(f[2]==='b'?1e9:1e6):0;ok(Math.abs(fv-feeE)/feeE<0.01,`  shows the exact sell fee from the log (${(feeE/1e6).toFixed(1)}m)`)}
ok(c.rows>=1&&/exact sell fee/.test(c.note),'  by-day table and note: '+c.note.slice(0,80));
const tg=await page.evaluate(()=>({cashBox:!!document.querySelector('#cash'),h:document.querySelector('[data-pid="p-trades"] h2').textContent}));
ok(!tg.cashBox&&tg.h==="Today's targets",'Today\'s targets: no "Cash to invest" box to fill in');
await page.goto(BASE+'/repo/dashboard/index.html#investors');await page.waitForFunction(()=>document.querySelector('#logInbox table'),null,{timeout:60000});
let ib=await page.evaluate(()=>[...document.querySelectorAll('#logInbox tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')));
ok(ib.length===4&&!ib.some(r=>/48/.test(r)&&/k/.test(r)),'From your Torn log: 4 unrecorded (the tiny 48k payment left out): '+ib.join(' || '));
// add JDWV's 1b trade as a deposit
await page.evaluate(()=>[...document.querySelectorAll('#logInbox tr')].find(r=>/JDWV/.test(r.innerText)).querySelector('[data-logadd]').click());await page.waitForTimeout(500);
const pv=await page.evaluate(()=>({txt:document.querySelector('#recText').value,rows:[...document.querySelectorAll('#recPrev tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')+' '+[...r.querySelectorAll('input')].map(i=>i.value).join(' '))}));
ok(/JDWV traded \$1,000,000,000 to you/.test(pv.txt)&&pv.rows.some(r=>/Trade from JDWV/.test(r)&&/1,000,000,000|1000000000|1\.00b/.test(r)),'Add deposit fills the Record panel with the trade line: '+pv.rows.join(' | '));
await page.click('#recApply');await page.waitForTimeout(1200);
ib=await page.evaluate(()=>[...document.querySelectorAll('#logInbox tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')));
const rec2=await page.evaluate(()=>__qa.DATA.tx.filter(t=>!t.auto).map(t=>t.type+' '+t.amt+' '+t.name));
ok(ib.length===3&&!ib.some(r=>/JDWV/.test(r))&&rec2.some(t=>/^dep 1000000000 /.test(t)),'after adding, it\'s recorded and leaves the list: '+rec2.join(', '));
await page.evaluate(()=>[...document.querySelectorAll('#logInbox tr')].find(r=>/Busy/.test(r.innerText)).querySelector('[data-logignwho]').click());await page.waitForTimeout(300);
ib=await page.evaluate(()=>[...document.querySelectorAll('#logInbox tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')));
ok(ib.length===2&&!ib.some(r=>/Busy/.test(r)),'Ignore a player hides their money: '+ib.join(' || '));
const ign=await page.evaluate(()=>JSON.parse(localStorage.getItem('tst_logIgnore')));ok(ign&&ign.who.includes(3426956),'  and that choice is saved (synced like other settings)');
// Money in = net deposits, the same on the table and the detail
const mi=await page.evaluate(()=>{const p=__qa.IM.people.find(p=>p.n==='NDG');return{netIn:p.netIn,dep:p.dep,wd:p.wd}});ok(Math.abs(mi.netIn-(mi.dep-mi.wd))<1,'investors table Money in = net deposits');
// dividends received
await page.goto(BASE+'/repo/dashboard/index.html#picks');await page.waitForFunction(()=>document.querySelector('#divK .kpi'),null,{timeout:60000});await page.waitForTimeout(800);
const dk=await page.evaluate(()=>[...document.querySelectorAll('#divK .kpi')].map(x=>x.innerText.replace(/\s+/g,' ')).find(t=>/Received this month/.test(t))||'');
ok(/Received this month \$12\.0m plus 1 item or point payout/.test(dk),'Dividend tracker: what you actually received: '+dk);
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
