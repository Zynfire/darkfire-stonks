// Dec 10 bug: yesterday's plan trimmed a stock, Evan sold all of it, and tonight's plan said to buy it back.
// A stock the plan is cutting must never be bought, and one it's adding to must never be sold. Run: node qa/cut.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';import {execFile} from 'child_process';import {promisify} from 'util';const run=promisify(execFile);
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8795,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));
for(const f of ['dashboard/index.html','.github/scripts/fundcore.js','.github/scripts/moves.mjs','.github/scripts/history.mjs','CNAME'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.writeFileSync(path.join(repo,'.github/scripts/moves-old.mjs'),fs.readFileSync(path.join(SRC,'qa/fixtures/moves-before-follow.mjs'),'utf8').replace('partial,anchor};','partial,anchor,follow};'));  // the old job's logic, reading today's engine
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
const RES0=JSON.parse(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
initPrices();STATE.holdings={...RES0};const add=(a,sh)=>STATE.holdings[a]=(STATE.holdings[a]||0)+sh;add('ELT',906046913);add('IIL',1403607224);add('PTS',3e9);
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const env={...process.env,TORN_KEY:KEY,TORN_BASE:BASE+'/',TORNSY_BASE:BASE+'/tornsy/'};
const job=async f=>{const o=await run('node',['.github/scripts/'+f],{cwd:repo,env,timeout:300000});return o.stdout.trim()};
const read=async()=>FC.unlock(JSON.parse(fs.readFileSync(path.join(repo,'investors/moves.json'),'utf8')),KEY);
const write=async H=>fs.writeFileSync(path.join(repo,'investors/moves.json'),JSON.stringify(await FC.lock(H,KEY)));
const trading=a=>Math.max(0,(STATE.holdings[a]||0)-(RES0[a]||0));
// 1. a normal plan, to find a stock the model doesn't want
await job('moves.mjs');const P1=(await read()).days.at(-1),px=P1.px;
const X=Object.keys(px).filter(a=>!(a in P1.tw)&&px[a]>1&&!(a in RES0)).sort()[0];
const pool=Object.keys(P1.hold).reduce((s,a)=>s+P1.hold[a]*px[a],0),xs=Math.round(pool*.12/px[X]);
console.log('cut stock:',X,'pool',(pool/1e9).toFixed(0)+'b');
// 2. yesterday's plan left you with 12% in X; you sold it all (X isn't in your holdings)
const yest=new Date((Math.floor(Date.now()/864e5)-1)*864e5).toISOString().slice(0,10);
const prev={day:yest,at:Date.now()-864e5,pol:'p60',pool:Math.round(pool+xs*px[X]),hold:{...P1.hold,[X]:xs},px,tw:{...P1.tw,[X]:.12},tr:[],sent:false};
await write({v:1,days:[prev]});console.log('old job:',await job('moves-old.mjs'));const OLD=(await read()).days.at(-1);
ok(OLD.tr.some(t=>t.act==='BUY'&&t.acr===X),'control: the old job buys back '+X+' ('+OLD.tr.map(t=>t.act+' '+t.acr).join(', ')+')');
await write({v:1,days:[prev]});console.log('new job:',await job('moves.mjs'));const NEW=(await read()).days.at(-1);
ok(!NEW.tr.some(t=>t.acr===X),'tonight\'s plan never buys back '+X+': '+NEW.tr.map(t=>t.act+' '+t.acr).join(', '));
const dir=a=>(NEW.tw[a]||0)-((prev.hold[a]||0)*px[a]/prev.pool);
ok(NEW.tr.every(t=>t.act==='BUY'?dir(t.acr)>=-1e-6:dir(t.acr)<=1e-6),'every move goes the same way as the plan (buys only on stocks it adds to, sells only on stocks it cuts)');
const sells=NEW.tr.filter(t=>t.act==='SELL').reduce((a,t)=>a+t.v,0),buys=NEW.tr.filter(t=>t.act==='BUY').reduce((a,t)=>a+t.v,0);
ok(!sells||buys>=sells*.999*.97,`the cash isn't left idle: sells ${(sells/1e9).toFixed(1)}b, buys ${(buys/1e9).toFixed(1)}b`);
// 3. the dashboard, with today's plan logged by the old job (like Dec 10): it must leave the buy-back out and give its cash to the other buys
await write({v:1,days:[prev,OLD]});
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text()+' @'+(m.location().lineNumber||''))});
await page.goto(BASE+'/repo/dashboard/index.html#picks');
await page.waitForFunction(()=>typeof MH!=='undefined'&&MH!==null&&!!document.querySelector('#targets .card')&&document.querySelector('#trades tbody')&&!/Loading/.test(document.querySelector('#trades').innerText),null,{timeout:120000});await page.waitForTimeout(2000);
const T=await page.evaluate(()=>({rows:[...document.querySelectorAll('#trades tbody tr')].map(r=>[...r.cells].map(c=>c.innerText.trim())),cap:document.querySelector('#trades caption')?.innerText||''}));
console.log('dashboard:',JSON.stringify(T.rows.map(r=>r.slice(0,4))));
ok(!T.rows.some(r=>r[1]===X),'dashboard leaves the buy-back of '+X+' out of today\'s list');
ok(new RegExp('buying '+X).test(T.cap),'and says why: '+T.cap);
const num=t=>{const m=t.replace(/,/g,'').match(/([0-9.]+)([kmbt]?)/);return m?+m[1]*({'':1,k:1e3,m:1e6,b:1e9,t:1e12}[m[2]]):0};
const oldBuys=OLD.tr.filter(t=>t.act==='BUY').reduce((a,t)=>a+t.v,0),shown=T.rows.filter(r=>r[0]==='BUY').reduce((a,r)=>a+num(r[3]),0);
ok(Math.abs(shown-oldBuys)<oldBuys*.02,`its cash goes to the other buys: buys shown ${(shown/1e9).toFixed(1)}b of the plan's ${(oldBuys/1e9).toFixed(1)}b`);
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
