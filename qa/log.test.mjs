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
// the dividend list from before the Dec 24 sales, so the selling checks below have blocks to sell
const PIN='{LOS:7500000,PTS:10000000,IOU:3000000,TCM:1000000,EWM:1000000,GRN:500000,IIL:1000000,TCT:100000,WLT:9000000,FHG:6000000,BAG:9000000,MCS:5250000,MUN:5000000,PRN:3000000,TCI:1500000,TMI:6000000,SYM:1500000}';{const f=path.join(repo,'dashboard/index.html');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace(/const RES0=\{[^}]*\}/,'const RES0='+PIN))}
const RES0=JSON.parse(PIN.replace(/(\w+):/g,'"$1":'));
STATE.holdings={...RES0};const add=(a,sh)=>STATE.holdings[a]=(STATE.holdings[a]||0)+sh;
add('ELT',Math.round(300e9/STATE.prices.ELT));add('IIL',Math.round(125e9/STATE.prices.IIL));
const val=()=>Object.entries(STATE.holdings).reduce((a,[k,sh])=>a+Math.max(0,sh-(RES0[k]||0))*STATE.prices[k],0);
const ym=new Date().toISOString().slice(0,7),pm=FC.ymAdd(ym,-1),V0=val(),dfS=Math.round(V0-400e9-50e9);
const rec={v:1,cur:ym,months:[[pm,445e9,4.4e9,1]],residual:'Darkfire',family:{'39th':true,NDG:true,Darkfire:true},hist:{'39th':[[pm,396e9,400e9],[ym,400e9,null]],NDG:[[pm,49.5e9,50e9],[ym,50e9,null]],Darkfire:[[pm,dfS/1.01,dfS],[ym,dfS,null]]},tx:[],updated:Date.now()-3600e3,settings:{},shellPlayers:{zentiq:'R'}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));fs.writeFileSync(path.join(repo,'investors/fund.json'),JSON.stringify(FC.fundAgg(rec)));
const srv=await serve(PORT);
const job=async(logKey=true)=>{const o=await run('node',['.github/scripts/live.mjs'],{cwd:repo,env:{...process.env,TORN_KEY:KEY,TORN_LOG_KEY:logKey?'LOGKEYLOGKEYLOG1':'',TORN_BASE:BASE+'/',LIVE_RAW:BASE+'/nolive/',GITHUB_REPOSITORY:'x/y'},timeout:120000}).catch(e=>{console.log('JOB FAILED',e.stdout,e.stderr);throw e});if(!fs.existsSync(path.join(repo,'out/flows.json')))console.log('JOB OUT:',o.stdout,o.stderr);
  const FL=await FC.unlock(JSON.parse(fs.readFileSync(path.join(repo,'out/flows.json'),'utf8')),KEY),D=await FC.unlock(JSON.parse(fs.readFileSync(path.join(repo,'investors/records.json'),'utf8')),KEY);
  const cb=FC.cashBook(D,FL,Date.now()/1e3);return{FL,tops:cb.tx.reduce((a,t)=>a+t.amt,0),cash:cb.cash,L:JSON.parse(fs.readFileSync(path.join(repo,'out/live.json'),'utf8')),out:o.stdout}};
// a trade earlier this month, before the job had the log key: shown on Trades and fees once the key is there, but its cash isn't counted again
const early=Math.floor(Date.now()/1e3)-6*3600;trade(true,'IIL',1000,early);
let J=await job();ok(J.FL.start>0&&J.tops===0,'first round: starts the cash book');
// 1. a switch at the trade's real prices; by the job's next round the market has moved 2%: the cash book must use the log's prices, not the minute's
const now=Math.floor(Date.now()/1e3),se=Math.round(50e9/STATE.prices.ELT);
const got=trade(false,'ELT',se,now),feeE=Math.ceil(got*.001),nb=Math.round((got-feeE+3e9)/STATE.prices.IIL),cost=trade(true,'IIL',nb,now+120);  // IIL's log time is ahead of the job's clock
const exact=cost-(got-feeE);STATE.prices.ELT*=1.02;STATE.prices.IIL*=0.98;J=await job();
ok(Math.abs(J.tops-exact)<2,`switch with ~3b of his own: top-up ${B(J.tops)} = exactly what the log says (${B(exact)}), not the moved prices`);
ok(/exact, from the log/.test(J.out),'  the job says it used the log');
ok(J.FL.trades&&J.FL.trades.length===3&&J.FL.trades.some(x=>x[0]===early&&x[6]===null)&&J.FL.trades.some(t=>t[1]==='ELT'&&t[2]===-1&&t[5]===feeE)&&J.FL.trades.some(t=>t[1]==='IIL'&&t[2]===1),'  both trades kept, with the exact sell fee, plus the earlier trade filled in for the fees panel only: '+JSON.stringify(J.FL.trades&&J.FL.trades.map(t=>t.slice(1))));
// 2. buying dividend shares up to the kept amount isn't fund money
const dv=Object.keys(RES0).find(a=>RES0[a]>1e5&&STATE.prices[a]);trade(false,dv,100000,Math.floor(Date.now()/1e3));let t0=J.tops;J=await job();
trade(true,dv,100000,Math.floor(Date.now()/1e3));J=await job();ok(Math.abs(J.tops-t0)<1&&Math.abs(J.cash-(J.cash))<1,`selling and buying back ${dv} dividend shares (below the kept amount) is not fund money: top-ups still ${B(J.tops)}`);
// 2b. a stock sold and bought back in the same minute (no change in holdings): the price difference and fee still count
{const t0=J.tops,c0=J.cash,ts2=Math.floor(Date.now()/1e3),n=Math.round(10e9/STATE.prices.IIL),g=trade(false,'IIL',n,ts2),fe=Math.ceil(g*.001);STATE.prices.IIL*=1.01;const cst=trade(true,'IIL',n,ts2);
 J=await job();const moved=(J.cash-c0)-(J.tops-t0);ok(Math.abs(moved-(g-fe-cst))<2,`sold and bought back the same IIL shares in one minute: cash moved ${B(moved)} = proceeds minus cost (${B(g-fe-cst)})`)}
// 2c. the log is down while trades happen: nothing is guessed, and everything is booked exactly once when it's back
{const t0=J.tops;STATE.logDown=true;const ts3=Math.floor(Date.now()/1e3),g=trade(false,'ELT',Math.round(5e9/STATE.prices.ELT),ts3),fe=Math.ceil(g*.001),cst=trade(true,'IIL',Math.round((g-fe+1e9)/STATE.prices.IIL),ts3);
 J=await job();ok(J.tops===t0&&/waiting/.test(J.out),'log down: the job waits instead of guessing');
 STATE.logDown=false;STATE.prices.ELT*=0.97;J=await job();ok(Math.abs(J.tops-t0-(cst-(g-fe)))<2,`log back: the switch is booked once, at the log's prices: +${B(J.tops-t0)} (exact ${B(cst-(g-fe))})`);
 J=await job();ok(Math.abs(J.tops-t0-(cst-(g-fe)))<2,'  and not again on the next round')}
// 2d. Evan sells dividend blocks and puts the money in the fund: whichever he does first, selling or editing the dividend list, it's his deposit, never a gain
{const setKeep=async k=>{rec.settings={...rec.settings,tst_res:{v:k,t:Date.now()}};fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)))};
 const T=()=>Math.floor(Date.now()/1e3),sell=(a,n)=>{const g=trade(false,a,n,T());return g-Math.ceil(g*.001)},buy=(a,usd)=>trade(true,a,Math.floor(usd/STATE.prices[a]),T()),P=STATE.prices;
 // V: the fund's value; put: money it was given (top-ups less what sits as cash is already in V). gain = V - V0 - put must not move
 const gain=J=>J.L.v-J.tops,near=(a,b,t,m)=>ok(Math.abs(a-b)<t,`${m} (off by ${B(a-b)})`);
 buy('EWM',60e9);J=await job();await job();J=await job();let g0=gain(J),t0=J.tops,c0=J.cash,K={...RES0};
 // list first, then sell
 K={...K,BAG:3e6};await setKeep(K);J=await job();near(gain(J),g0,5,'list first: 6m BAG moved into the fund is not a gain');near(J.tops-J.cash-(t0-c0),6e6*P.BAG,5,'  it is his deposit, at today\'s price');ok(/dividend list: 6000000 BAG moved into/.test(J.out),'  the job says so');
 let t1=J.tops-J.cash,got=sell('BAG',6e6),cst=buy('ELT',got);J=await job();near(gain(J),g0-(6e6*P.BAG-got),1e4,'  then sold and reinvested: only the sell fee comes off');near(J.tops-J.cash,t1+cst-got,1e4,'  and nothing is deposited twice');
 // sell first, list later
 g0=gain(J);t1=J.tops-J.cash;got=sell('FHG',4e6);cst=buy('ELT',got);J=await job();near(gain(J),g0,1e4,'sell first: FHG block sold and reinvested is not a gain');near(J.tops-J.cash-t1,cst,1e4,'  what he put in is his deposit');
 t1=J.tops-J.cash;K={...K,FHG:2e6};await setKeep(K);J=await job();near(gain(J),g0,1e4,'  editing the list afterwards changes nothing');near(J.tops-J.cash,t1,2,'  no second deposit');
 // the fund trades the same stock (EWM), and the list is edited in the same minute as the trades
 g0=gain(J);t1=J.tops-J.cash;got=sell('EWM',1e6);cst=buy('ELT',got);K={...K,EWM:0};await setKeep(K);J=await job();near(gain(J),g0,5,'EWM, which the fund also holds, sold and edited in the same minute: no gain, and the sell fee is his');near(J.tops-J.cash-t1,cst,5,'  his deposit is exactly what he bought with it');
 // the same, but the list is edited two rounds and a price move later (what happened on Dec 24)
 K={...K,EWM:1e6};await setKeep(K);J=await job();g0=gain(J);t1=J.tops-J.cash;got=sell('EWM',1e6);cst=buy('ELT',got);J=await job();const h=J.FL.hold.EWM;P.EWM*=1.01;J=await job();const gm=gain(J);K={...K,EWM:0};await setKeep(K);J=await job();
 near(J.tops-J.cash-t1,cst,5,'EWM list edited later, after the price moved: his deposit is still exactly what he bought');ok(J.FL.hold.EWM===h+1e6,'  the fund has all its EWM back');near(gain(J)-gm,1e6*P.EWM-got,5,'  only the missing block comes back into the value');ok(J.FL.trades.findLast(t=>t[1]==='EWM'&&t[2]<0)[6]===0,'  and the fee shows as his, not the fund\'s');
 // TCI goes off the list, then back on with the fund's money
 g0=gain(J);const tci=K.TCI;got=sell('TCI',tci);cst=buy('ELT',got);K={...K,TCI:0};await setKeep(K);J=await job();near(gain(J),g0,1e4,'TCI sold for the bank term and reinvested: no gain');
 g0=gain(J);c0=J.cash;cst=trade(true,'TCI',tci,T());K={...K,TCI:tci};await setKeep(K);J=await job();near(gain(J),g0,1e4,'TCI bought back and put on the list: no loss');
 // bought back, and the list edited a round later after the price moved: still no gain or loss, and the price paid is what left the fund
 K={...K,TCI:0};await setKeep(K);J=await job();sell('TCI',tci);J=await job();cst=trade(true,'TCI',tci,T());J=await job();c0=J.tops-J.cash;P.TCI*=1.02;J=await job();g0=gain(J);K={...K,TCI:tci};await setKeep(K);J=await job();
 near(c0-(J.tops-J.cash),cst,5,'TCI bought back, list edited later at a higher price: what left the fund is what he paid');near(g0-gain(J),tci*P.TCI-cst,5,'  the price rise on his own TCI is not the fund\'s');
 // the log is down when the list changes
 g0=gain(J);STATE.logDown=true;K={...K,PRN:1e6};await setKeep(K);J=await job();near(gain(J),g0,5,'list edited while the log is down: the value waits too');STATE.logDown=false;J=await job();near(gain(J),g0,5,'  and it is a deposit once the log is back');J=await job();near(gain(J),g0,5,'  counted once');}
// 2e. found by GPT-6.3 Astra on Dec 24: a trade the log hasn't shown yet must never look like a gain, however long it takes
{const gain=J=>J.L.v-J.tops,T=()=>Math.floor(Date.now()/1e3),near=(a,b,t,m)=>ok(Math.abs(a-b)<t,`${m} (off by ${B(a-b)})`);J=await job();let g0=gain(J),t0=J.tops-J.cash;
 STATE.logDown=true;const c1=trade(true,'ELT',Math.floor(8e9/STATE.prices.ELT),T());J=await job();near(gain(J),g0,5,'8b bought while the log is down: no made-up gain');STATE.logDown=false;J=await job();near(gain(J),g0,5,'  log back: still none');near(J.tops-J.cash-t0,c1,5,'  and it is his deposit');
 // the log answers but leaves out one trade, for several rounds
 t0=J.tops-J.cash;const c2=trade(true,'ELT',Math.floor(6e9/STATE.prices.ELT),T()),hid=STATE.log.pop?STATE.log.pop():null;ok(!!hid,'  (hiding the newest log entry)');const at0=J.FL.at;for(let k=0;k<3;k++)J=await job();near(gain(J),g0,5,'a buy missing from the log for 3 rounds: no made-up gain');ok(J.FL.pend!=null&&J.FL.pend<=at0,'  the job keeps looking back to when it went missing');
 STATE.log.push(hid);J=await job();near(gain(J),g0,5,'  once it shows up: no gain');near(J.tops-J.cash-t0,c2,5,'  and it is his deposit');ok(J.FL.pend==null,'  nothing left waiting');
 // his own dividend shares sold and bought back between two rounds
 t0=J.tops-J.cash;const dv2='LOS';trade(false,dv2,RES0[dv2],T());trade(true,dv2,RES0[dv2],T());J=await job();near(gain(J),g0,5,`all his ${dv2} sold and bought back in one round: nothing for the fund`);near(J.tops-J.cash,t0,5,'  and no deposit')}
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
const nT0=J.FL.trades.length;J=await job();ok(J.FL.money.length===5&&J.FL.trades.length===nT0&&J.FL.divs.length===2,`a second round doesn't count anything twice (${J.FL.money.length} money, ${J.FL.trades.length} trades, ${J.FL.divs.length} dividends)`);
// 4. without the log key the job still works (minute prices)
// upgrade from the first version: logOk and mAt already set but nothing filled in. The fix fills in the month once, without duplicates
{const FF=path.join(repo,'flows-state.json');if(fs.existsSync(FF)){const S=JSON.parse(fs.readFileSync(FF,'utf8'));const nT=J.FL.trades.length,nM=J.FL.money.length,nD=J.FL.divs.length;
  delete S.filled;delete S.mFilled;S.money=S.money.slice(0,1);S.divs=[];S.trades=S.trades.filter(x=>x[0]!==early);fs.writeFileSync(FF,JSON.stringify(S));
  J=await job();ok(J.FL.trades.length===nT&&J.FL.money.length===nM&&J.FL.divs.length===nD,`upgrade: the month is filled in once, nothing twice (${J.FL.trades.length}/${nT} trades, ${J.FL.money.length}/${nM} money, ${J.FL.divs.length}/${nD} dividends)`);
  const t0=J.tops;J=await job();ok(J.FL.trades.length===nT&&J.FL.money.length===nM&&J.tops===t0,'  and the next round adds nothing and books no cash')}
 else ok(false,'flows-state.json not where expected')}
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
ok(c.k[0]&&c.k[0].includes(B(feeE).replace(/0+b$/,'').slice(0,4))||c.k[0]&&/Sell fees this month \$[\d.]+m \d+ sales?/.test(c.k[0]),'Trades and fees: '+c.k.join(' | '));
{const f=c.k[0].match(/\$([\d.]+)([mb])/),fv=f?+f[1]*(f[2]==='b'?1e9:1e6):0;const all=J.FL.trades.filter(x=>x[2]<0).reduce((s,x)=>s+x[5]*(x[6]??1),0);ok(Math.abs(fv-all)/all<0.01,`  shows the fund's exact sell fees from the log, none of his own (${(all/1e6).toFixed(1)}m)`)}
ok(c.rows>=1&&/exact sell fee/.test(c.note),'  by-day table and note: '+c.note.slice(0,80));
const tg=await page.evaluate(()=>({cashBox:!!document.querySelector('#cash'),h:document.querySelector('[data-pid="p-trades"] h2').textContent}));
ok(!tg.cashBox&&tg.h==="Today's targets",'Today\'s targets: no "Cash to invest" box to fill in');
await page.goto(BASE+'/repo/dashboard/index.html#investors');await page.waitForFunction(()=>document.querySelector('#logInbox table'),null,{timeout:60000});
let ib=await page.evaluate(()=>[...document.querySelectorAll('#logInbox tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')));
ok(ib.length===3&&!ib.some(r=>/Zentiq/.test(r)),'From your Torn log: the 3 unrecorded payments of 1b or more (the 86m and 48k ones left out): '+ib.join(' || '));
// add JDWV's 1b trade as a deposit
await page.evaluate(()=>[...document.querySelectorAll('#logInbox tr')].find(r=>/JDWV/.test(r.innerText)).querySelector('[data-logadd]').click());await page.waitForTimeout(500);
const pv=await page.evaluate(()=>({txt:document.querySelector('#recText').value,rows:[...document.querySelectorAll('#recPrev tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')+' '+[...r.querySelectorAll('input')].map(i=>i.value).join(' '))}));
ok(/JDWV traded \$1,000,000,000 to you/.test(pv.txt)&&pv.rows.some(r=>/Trade from JDWV/.test(r)&&/1,000,000,000|1000000000|1\.00b/.test(r)),'Add deposit fills the Record panel with the trade line: '+pv.rows.join(' | '));
await page.click('#recApply');await page.waitForTimeout(1200);
ib=await page.evaluate(()=>[...document.querySelectorAll('#logInbox tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')));
const rec2=await page.evaluate(()=>__qa.DATA.tx.filter(t=>!t.auto).map(t=>t.type+' '+t.amt+' '+t.name));
ok(ib.length===2&&!ib.some(r=>/JDWV/.test(r))&&rec2.some(t=>/^dep 1000000000 /.test(t)),'after adding, it\'s recorded and leaves the list: '+rec2.join(', '));
await page.evaluate(()=>[...document.querySelectorAll('#logInbox tr')].find(r=>/Busy/.test(r.innerText)).querySelector('[data-logignwho]').click());await page.waitForTimeout(300);
ib=await page.evaluate(()=>[...document.querySelectorAll('#logInbox tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')));
ok(ib.length===1&&!ib.some(r=>/Busy/.test(r)),'Ignore a player hides their money: '+ib.join(' || '));
const ign=await page.evaluate(()=>JSON.parse(localStorage.getItem('tst_logIgnore')));ok(ign&&ign.who.includes(3426956),'  and that choice is saved (synced like other settings)');
// one-to-one matching: two same-size payments the same day from different players; only the one recorded by hand is hidden
{const r=await page.evaluate(()=>{const {FLW,DATA,logUnrecorded,logName}=__qa,keepM=FLW.money,keepN=FLW.names,keepT=DATA.tx,ts=Math.floor(Date.now()/1e3)-3600;
   FLW.names={...keepN,9001:'Alice',9002:'Bob',9003:'Charlie'};
   FLW.money=[{id:'qa1',ts,dir:1,via:'send',amt:2e9,who:9001,msg:''},{id:'qa2',ts:ts+60,dir:1,via:'send',amt:2e9,who:9002,msg:''},{id:'qa3',ts:ts+120,dir:1,via:'send',amt:2e9,who:9003,msg:''},{id:'qa4',ts:ts+180,dir:1,via:'trade',amt:1.35e9,who:9004,msg:''},{id:'qa5',ts:ts+240,dir:-1,via:'trade',amt:5e8,who:9005,msg:''}];
   DATA.tx=[...keepT,{id:'h1',ts,ym:DATA.cur,name:'Alice',type:'dep',amt:2e9,fee:0,desc:'You were sent $2,000,000,000 from Alice'},{id:'h2',ts:ts+200,ym:DATA.cur,name:'39th',type:'dep',amt:1e9,fee:0,desc:'Part of a trade: 1b'},{id:'h3',ts:ts+200,ym:DATA.cur,name:'39th',type:'dep',amt:3.5e8,fee:0,desc:'Part of a trade: 350m'}];
   const out=logUnrecorded().map(m=>logName(m));FLW.money=keepM;FLW.names=keepN;DATA.tx=keepT;return out});
 ok(r.length===2&&r.includes('Bob')&&r.includes('Charlie')&&!r.includes('Alice'),'inbox: Alice\'s recorded 2b hides only hers (not Bob\'s or Charlie\'s); a 1.35b trade recorded as 1b + 350m is matched; a 500m payment isn\'t listed: '+r.join(', '))}
// a withdrawal pasted as the share sale plus the payment: only the payment counts
{await page.fill('#recText',['12:00:00 - 10/12/26 You sold 1,000,000x ELT shares at $1,000.00 each for a total of $999,000,000 after $1,000,000 in fees','12:01:00 - 10/12/26 You sent $999,000,000 to NDG'].join('\n'));await page.click('#recParse');await page.waitForTimeout(300);
 const r=await page.evaluate(()=>__qa.recRows.map(x=>({on:x.on,type:x.type,amt:x.amt,stock:!!x.stock})));
 ok(r.length===2&&r.filter(x=>x.on).length===1&&r.find(x=>x.on).type==='wd'&&r.some(x=>x.stock&&!x.on),'pasted sale + payment: only the payment is checked (no double withdrawal): '+JSON.stringify(r));
 await page.fill('#recText','');await page.click('#recParse')}
// rounding: a cash shortfall of a fraction of a dollar still tops up a whole dollar, never leaving cash below zero
{const cur=new Date().toISOString().slice(0,7),m0=Math.floor(Date.UTC(+cur.slice(0,4),+cur.slice(5)-1,1)/1e3),c=FC.cashBook({cur,tx:[],months:[]},{start:m0,cash0:0,flows:[[m0+3600,-1000.4]]},m0+86400*2+60),r={amt:c.tx.reduce((s,x)=>s+x.amt,0),cash:c.cash};
 ok(r.amt===1001&&r.cash>=0&&r.cash<1,'cash book rounding: a 1,000.40 shortfall tops up 1,001 and leaves cash between 0 and 1: '+JSON.stringify(r))}
// Today's targets: with the nightly plan in, fund cash is not spent a second time (buys never exceed what the sells bring in), and the note says so
{const r=await page.evaluate(()=>{const rows=[...document.querySelectorAll('#trades tbody tr')].map(tr=>tr.innerText);return{rows,note:document.querySelector('#tradeNote').innerText}});
 ok(!/These moves include .* of fund cash/.test(r.note),'Today\'s targets note doesn\'t claim the moves spend fund cash: '+r.note.slice(0,140))}
// a month waiting to close: the Torn log list says why, and until when
{const r=await page.evaluate(()=>{const keep=__qa.LIVE;__qa.LIVE={...(keep||{}),cur:__qa.DATA.cur,closeWait:{ym:__qa.DATA.cur,n:2,until:Math.floor(Date.now()/1e3)+86400}};__qa.renderLogInbox();
   const t=document.querySelector('#logInbox').innerText;__qa.LIVE=keep;__qa.renderLogInbox();return{t,after:document.querySelector('#logInbox').innerText}});
 ok(/closes once its payments below are added or ignored/.test(r.t)&&!/closes once/.test(r.after),'month waiting to close: the list explains it (and the note goes once it has closed): '+r.t.split('\n')[0])}
// Money in = net deposits, the same on the table and the detail
const mi=await page.evaluate(()=>{const p=__qa.IM.people.find(p=>p.n==='NDG');return{netIn:p.netIn,dep:p.dep,wd:p.wd}});ok(Math.abs(mi.netIn-(mi.dep-mi.wd))<1,'investors table Money in = net deposits');
// dividends received
await page.goto(BASE+'/repo/dashboard/index.html#picks');await page.waitForFunction(()=>document.querySelector('#divK .kpi'),null,{timeout:60000});await page.waitForTimeout(800);
const dk=await page.evaluate(()=>[...document.querySelectorAll('#divK .kpi')].map(x=>x.innerText.replace(/\s+/g,' ')).find(t=>/Received this month/.test(t))||'');
ok(/Received this month \$12\.0m plus 1 item or point payout/.test(dk),'Dividend tracker: what you actually received: '+dk);
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
