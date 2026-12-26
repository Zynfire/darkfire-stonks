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
const T=await page.evaluate(()=>({rows:[...document.querySelectorAll('#trades tbody tr')].map(r=>[...r.cells].map(c=>c.dataset.sh||c.innerText.trim())),cap:document.querySelector('#planNote')?.innerText||''}));
console.log('dashboard:',JSON.stringify(T.rows.map(r=>r.slice(0,4))));
ok(!T.rows.some(r=>r[1]===X),'dashboard leaves the buy-back of '+X+' out of today\'s list');
ok(new RegExp('buying '+X).test(T.cap),'and says why: '+T.cap);
const num=t=>{const m=t.replace(/,/g,'').match(/([0-9.]+)([kmbt]?)/);return m?+m[1]*({'':1,k:1e3,m:1e6,b:1e9,t:1e12}[m[2]]):0};
const oldBuys=OLD.tr.filter(t=>t.act==='BUY').reduce((a,t)=>a+t.v,0),shown=T.rows.filter(r=>r[0]==='BUY').reduce((a,r)=>a+num(r[3]),0);
ok(Math.abs(shown-oldBuys)<oldBuys*.02,`its cash goes to the other buys: buys shown ${(shown/1e9).toFixed(1)}b of the plan's ${(oldBuys/1e9).toFixed(1)}b`);
// 4. new money put into a stock the plan holds steady. The plan listed a sell of the extra; the list dropped that sell but still asked for the buy it would
// have paid for, so it kept asking after everything was done. (Made-up holdings: this repo is public, never put real ones here.)
{const[St,C1,C2,G]=['TGP','SYS','MSG','LAG'],n=(a,usd)=>Math.round(usd/px[a]),day=k=>new Date((Math.floor(Date.now()/864e5)-k)*864e5).toISOString().slice(0,10),base={[St]:n(St,200e9),[C1]:n(C1,40e9),[C2]:n(C2,80e9),[G]:n(G,80e9)},ex=n(St,5e9),
 t=(acr,act,sh)=>({acr,act,sh,v:sh*px[acr],exp:.004}),D1={day:day(1),at:Date.now()-864e5,pol:'p60',pool:400e9,hold:base,px,tr:[],tw:{[St]:.5,[C1]:.1,[C2]:.2,[G]:.2}},H2={...base,[St]:base[St]+ex},
 s1=base[C1],s2=n(C2,40e9),paid=(s1*px[C1]+s2*px[C2])*.999,all=paid+ex*px[St]*.999,D2={day:day(0),at:Date.now(),pol:'p60',pool:405e9,hold:H2,px,tr:[t(C1,'SELL',s1),t(C2,'SELL',s2),t(St,'SELL',ex),t(G,'BUY',Math.floor(all/px[G]))],tw:{[St]:.49383,[C2]:.09877,[G]:.4074}};
 await write({v:1,days:[D1,D2]});for(const a in px)STATE.prices[a]=px[a];
 const show=async(h,label)=>{STATE.holdings={...RES0};for(const a in h)add(a,h[a]);await page.goto(BASE+'/repo/dashboard/index.html?'+label+'#picks');await page.waitForFunction(()=>typeof MH!=='undefined'&&MH!==null&&!!document.querySelector('#targets .card')&&document.querySelector('#trades tbody')&&!/Loading/.test(document.querySelector('#trades').innerText),null,{timeout:120000});await page.waitForTimeout(2000);
  return page.evaluate(()=>({t:document.querySelector('#trades').innerText.replace(/\s+/g,' '),rows:[...document.querySelectorAll('#trades tbody tr')].map(r=>[...r.cells].slice(0,3).map(c=>c.dataset.sh||c.innerText.trim())),note:document.querySelector('#planNote')?.innerText||'',band:document.querySelector('#moveBand').hidden?'':document.querySelector('#moveTxt').innerText}))};
 let q=await show(H2,'before');const m=Object.fromEntries(q.rows.map(r=>[r[0]+' '+r[1],+(r[2]||'0').replace(/,/g,'')])),want=paid/px[G];
 ok(!('SELL '+St in m)&&Math.abs(m['SELL '+C1]-s1)<3&&Math.abs(m['SELL '+C2]-s2)<3&&Math.abs(m['BUY '+G]-want)<want*.001,'extra in a steady stock: its sell is left out and the buy is smaller to match: '+JSON.stringify(m));
 ok(new RegExp('selling '+St).test(q.note)&&/smaller to match/.test(q.note),'  and it says so: '+q.note);
 q=await show({[St]:base[St]+ex,[C2]:base[C2]-s2,[G]:base[G]+Math.floor(want)},'after');ok(/Nothing to trade today/.test(q.t)&&!q.band,'after making those trades: nothing left to do, no alert ('+q.t.slice(0,90)+')')}
// 5. selling out of a stock: a small price change must not leave a crumb of it behind (made-up holdings)
{const[K,O,G]=['TGP','SYS','LAG'],n=(a,usd)=>Math.round(usd/px[a]),day=k=>new Date((Math.floor(Date.now()/864e5)-k)*864e5).toISOString().slice(0,10),base={[K]:n(K,200e9),[O]:n(O,40e9),[G]:n(G,80e9)},t=(acr,act,sh)=>({acr,act,sh,v:sh*px[acr],exp:.004}),
 D1={day:day(1),at:Date.now()-864e5,pol:'p60',pool:320e9,hold:base,px,tr:[],tw:{[K]:.625,[O]:.125,[G]:.25}},sk=n(K,50e9),b=Math.floor((base[O]*px[O]+sk*px[K])*.999/px[G]),D2={day:day(0),at:Date.now(),pol:'p60',pool:320e9,hold:base,px,tr:[t(K,'SELL',sk),t(O,'SELL',base[O]),t(G,'BUY',b)],tw:{[K]:.46875,[G]:.53125}};
 await write({v:1,days:[D1,D2]});for(const a in px)STATE.prices[a]=px[a];STATE.prices[G]=px[G]*.999;
 const run=async(h,l)=>{STATE.holdings={...RES0};for(const a in h)add(a,h[a]);await page.goto(BASE+'/repo/dashboard/index.html?'+l+'#picks');await page.waitForFunction(()=>typeof MH!=='undefined'&&MH!==null&&!!document.querySelector('#targets .card')&&document.querySelector('#trades tbody')&&!/Loading/.test(document.querySelector('#trades').innerText),null,{timeout:120000});await page.waitForTimeout(2000);
  return page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#trades tbody tr')].map(r=>[...r.cells].slice(0,3).map(c=>c.dataset.sh||c.innerText.trim())).map(r=>[r[0]+' '+r[1],+(r[2]||'0').replace(/,/g,'')])))};
 let m=await run(base,'crumb1');ok(m['SELL '+O]===base[O]&&m['SELL '+K]<sk,'selling out: every share is listed when prices drift a little, no crumb left '+JSON.stringify(m)+' (hold '+base[O]+')');
 const cell=ac=>page.evaluate(ac=>[...document.querySelectorAll('#trades tbody tr')].find(r=>r.cells[1].innerText.trim()===ac).cells[2].innerText.replace(/\s+/g,' '),ac),band=()=>page.evaluate(()=>document.querySelector('#moveTxt').innerText),N=x=>x.toLocaleString('en-US');
 {const keep=RES0[O]||0,c=await cell(O),k=await cell(K);ok(c===(keep?`All except dividend blocks ${N(base[O])}, keep ${N(keep)}`:`All ${N(base[O])}`)&&!/All/.test(k),'  selling out says All, with the share count; a partial sell is just the number: '+c+' | '+k);ok(new RegExp('Sell all '+O).test(await band())&&!new RegExp('Sell all '+K).test(await band()),'  and the banner: '+await band());
  await page.evaluate(ac=>{const r=JSON.parse(localStorage.getItem('tst_res')||'null')||{};r[ac]=1000000;localStorage.setItem('tst_res',JSON.stringify(r))},O);const S0=RES0[O];RES0[O]=1e6;await run(base,'keepdiv');const q=await cell(O);ok(q===`All except dividend blocks ${N(base[O])}, keep 1,000,000`,'  with dividend shares in that stock it says to keep them: '+q);
  await page.evaluate(()=>localStorage.removeItem('tst_res'));if(S0==null)delete RES0[O];else RES0[O]=S0}
 m=await run({...base,[G]:base[G]+Math.floor(b/2)},'crumb2');ok(m['SELL '+O]>0&&m['SELL '+O]<base[O]*.6,'  but if half the buy was paid another way, that sell still shrinks '+JSON.stringify(m));STATE.prices[G]=px[G]}
{const E=new Function(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/const ENGINE=\(\(\)=>\{[\s\S]*?partial,anchor,follow\};\s*\}\)\(\);/)[0]+'\nreturn ENGINE;')();
 let o=E.follow([.51,.09,.06,.1],[.51,.04,0,.45],[.522,.31-.22,.06,.328]);ok(o[0]===.522&&Math.abs(o.reduce((a,v)=>a+v,0)-1)<1e-9,'tonight\'s plan leaves a small extra in a steady stock alone, and the buys fit the cash: '+o.map(v=>v.toFixed(3)));
 o=E.follow([.51,.1,.39],[.51,.2,.29],[.7,.05,.25]);ok(Math.abs(o[0]-.51)<1e-9,'  but a big extra (12% of the fund or more) is still sold down')
 o=E.follow([.5,.5,0],[.5,.5,0],[.47,.47,.06]);ok(o[2]===0,'  and a stock that was never in the plan (bought early, then dropped off the list) is sold, not kept')}
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
