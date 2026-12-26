// Full-day test of the dashboard's Moves table against a fake Torn account. Run: node /home/claude/qa/moves.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';import {execFile} from 'child_process';import {promisify} from 'util';const run=promisify(execFile);
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8787,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));
for(const f of ['dashboard/index.html','.github/scripts/fundcore.js','.github/scripts/moves.mjs','.github/scripts/history.mjs','CNAME'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;
const FUNDCORE=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
const RES0=JSON.parse(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
initPrices();
// starting account: reserve shares for dividends plus a trading position like Evan's
STATE.holdings={...RES0};const add=(a,sh)=>STATE.holdings[a]=(STATE.holdings[a]||0)+sh;
add('ELT',906046913);add('LSC',322509446);add('IIL',1403607224);
const srv=await serve(PORT);
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
// 1. the daily job writes today's plan
{const o=await run('node',['.github/scripts/moves.mjs'],{cwd:repo,env:{...process.env,TORN_KEY:KEY,TORN_BASE:BASE+'/',TORNSY_BASE:BASE+'/tornsy/'},timeout:300000});console.log('job:',o.stdout.trim())}
const H=await FUNDCORE.unlock(JSON.parse(fs.readFileSync(path.join(repo,'investors/moves.json'),'utf8')),KEY),plan=H.days.at(-1);
console.log('plan:',plan.tr.map(t=>`${t.act} ${t.acr} ${t.sh}`).join(', ')||'none');
ok(plan.pol==='p60'&&plan.day===new Date(Math.floor(Date.now()/864e5)*864e5).toISOString().slice(0,10),'daily job logged today\'s plan with the new model');
const trading=a=>Math.max(0,(STATE.holdings[a]||0)-(RES0[a]||0));
const expected=()=>{const out={};for(const t of plan.tr){const h0=plan.hold[t.acr]||0,cur=trading(t.acr),px=STATE.prices[t.acr],min=Math.max(5e7,t.v*.01);
  if(t.act==='SELL'){const left=cur-Math.max(0,h0-t.sh);if(left>0&&left*px>=min)out['SELL '+t.acr]=left}else{const left=h0+t.sh-cur;if(left>0&&left*px>=min)out['BUY '+t.acr]=left}}
  // sells only fund the buys that are left
  const P=k=>STATE.prices[k.split(' ')[1]],need=Object.entries(out).filter(([k])=>k.startsWith('BUY')).reduce((a,[k,v])=>a+v*P(k),0),S=Object.entries(out).filter(([k])=>k.startsWith('SELL')).reduce((a,[k,v])=>a+v*P(k)*.999,0);
  if(S>need+1)for(const k of Object.keys(out))if(k.startsWith('SELL')){const c=Math.floor(out[k]*need/S),t=plan.tr.find(t=>'SELL '+t.acr===k);if(need&&(plan.hold[t.acr]||0)-t.sh<1&&(out[k]-c)*P(k)<Math.max(5e7,plan.pool*.002))continue;out[k]=c;if(out[k]<=0||out[k]*P(k)<5e7)delete out[k]}
  return out};
const exec=(act,a,sh)=>{STATE.holdings[a]=(STATE.holdings[a]||0)+(act==='BUY'?sh:-sh)};
// 2. the browser
let FLBODY=null;  // the live job's cash book, when a test wants the fund to hold cash
const br=await chromium.launch();const ctx=await br.newContext();
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;
  if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='raw.githubusercontent.com'&&u.pathname.endsWith('/live/flows.json'))return FLBODY?r.fulfill({status:200,contentType:'application/json',body:FLBODY}):r.fulfill({status:404,body:''});
  if(u.host==='api.torn.com')p=u.pathname+u.search;
  else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text()+' @'+(m.location().lineNumber||''))});
const rows=()=>page.evaluate(()=>{const t=document.querySelector('#trades');if(!t)return null;const tr=[...t.querySelectorAll('tbody tr')];if(tr.length===1&&tr[0].cells.length===1)return{msg:tr[0].innerText.trim()};return{rows:Object.fromEntries(tr.map(r=>[r.cells[0].innerText.trim()+' '+r.cells[1].innerText.trim(),+r.cells[2].innerText.replace(/,/g,'')]))}});
let nav=0;async function load(label){const seen=[];await page.goto(BASE+'/repo/dashboard/index.html?n='+(++nav)+'#picks');
  const t0=Date.now();let last=null;while(Date.now()-t0<120000){const r=await rows();const s=JSON.stringify(r);if(s!==JSON.stringify(seen.at(-1)))seen.push(r);last=r;
    const ready=await page.evaluate(()=>typeof MH!=='undefined'&&MH!==null&&!!document.querySelector('#targets .card'));if(ready&&r&&!(r.msg||'').startsWith('Loading'))break;await page.waitForTimeout(250)}
  await page.waitForTimeout(1500);last=await rows();
  const early=seen.filter(x=>x&&x.rows&&Object.keys(x.rows).length&&JSON.stringify(x.rows)!==JSON.stringify(last.rows));ok(early.length===0,`${label}: no other moves flashed while loading`+(early.length?' '+JSON.stringify(early).slice(0,400):''));return last}
const same=(got,exp,label)=>{const g=got.rows||{},ks=new Set([...Object.keys(g),...Object.keys(exp)]);let good=true;for(const k of ks){if(!(k in g)||!(k in exp)||Math.abs(g[k]-exp[k])>Math.max(2,exp[k]*.002))good=false}
  ok(good,`${label}: shows ${JSON.stringify(g)} expected ${JSON.stringify(exp)}`)};
// fresh day

const netChk=(sel)=>page.evaluate(s=>{const T=document.querySelector(s);if(!T)return{err:'no table'};const H=[...T.querySelectorAll('thead th')].map(t=>t.innerText.trim()),gi=H.indexOf('Net gain'),ri=H.indexOf('Net ROI');
  const num=t=>{const m=t.replace(/,/g,'').match(/([+-]?)\$?([0-9.]+)([kmbt]?)/);return m?(m[1]==='-'?-1:1)*+m[2]*({'':1,k:1e3,m:1e6,b:1e9,t:1e12}[m[3]]):null};
  const HL=holdings(),out=[];let bad=[];
  for(const r of T.querySelectorAll('tbody tr')){if(r.cells.length<3)continue;const act=r.cells[0].innerText.trim(),acr=r.cells[1].innerText.trim(),sh=+r.cells[2].innerText.replace(/,/g,''),g=r.cells[gi].innerText.trim(),ro=r.cells[ri].innerText.trim();
    if(act==='BUY'){if(g||ro)bad.push('buy has net '+acr);continue}
    const h=HL.find(y=>y.ac===acr),px=h.px,exp=sh*px*.999-sh*h.avg,got=num(g),er=exp/(sh*h.avg);
    out.push({acr,got,exp,ro,er});if(got==null||Math.abs(got-exp)>Math.max(Math.abs(exp)*.02,2e6))bad.push(`${acr} net ${g} expected ${exp}`);
    if(Math.abs(parseFloat(ro)-er*100)>0.06)bad.push(`${acr} roi ${ro} expected ${(er*100).toFixed(2)}%`)}
  const f=T.querySelector('tfoot tr');const tot=f?num(f.cells[1].innerText):null,sum=out.reduce((a,x)=>a+x.exp,0);
  if(out.length&&(tot==null||Math.abs(tot-sum)>Math.max(Math.abs(sum)*.02,2e6)))bad.push(`total ${f&&f.innerText} expected ${sum}`);
  if(f&&f.cells.length+3!==T.querySelector('thead tr').cells.length)bad.push('total row cells '+f.cells.length);
  return{gi,ri,sells:out.length,bad}},sel);
let r=await load('fresh day');same(r,expected(),'fresh day');
{const n=await netChk('#trades');ok(n.gi>0&&n.ri>0&&!n.bad.length,'moves: Net gain and Net ROI on each sell, matching cost basis, with a total: '+JSON.stringify(n))}
// fund cash sitting idle (20b from a sale that wasn't reinvested): the plan's moves stay exactly the same, no extra buys from it
{const cur=new Date().toISOString().slice(0,7),m0=Math.floor(Date.UTC(+cur.slice(0,4),+cur.slice(5)-1,1)/1e3);
 FLBODY=JSON.stringify(await FUNDCORE.lock({start:m0,cash0:0,flows:[[Math.floor(Date.now()/1e3)-600,20e9]]},KEY));
 const recF=path.join(repo,'investors/records.json'),hadRec=fs.existsSync(recF);  // a small ledger, so the fund has an account to hold the cash in
 if(!hadRec)fs.writeFileSync(recF,JSON.stringify(await FUNDCORE.lock({v:1,cur,months:[],residual:'Darkfire',hist:{Darkfire:[],NDG:[]},tx:[{id:'a',ts:m0+60,ym:cur,name:'NDG',type:'dep',amt:5e9,fee:0,desc:'seed'}],updated:Date.now()-3600e3,settings:{}},KEY)));
 const r2=await load('20b of idle fund cash');same(r2,expected(),'20b of idle fund cash: same moves as the plan, nothing extra bought');
const note=await page.evaluate(()=>document.querySelector('#tradeNote').innerText);ok(/isn't in stocks yet/.test(note)&&/don't spend it/.test(note),'  and the note says the cash is idle and where it goes: '+note.slice(0,160));
 for(const[amt,show]of[[62,false],[99e6,false],[150e6,true]]){FLBODY=JSON.stringify(await FUNDCORE.lock({start:m0,cash0:0,flows:[[Math.floor(Date.now()/1e3)-600,amt-(hadRec?0:5e9)]]},KEY));await load('$'+amt+' of leftover cash');const t=await page.evaluate(()=>document.querySelector('#tradeNote').innerText);ok(/isn't in stocks yet/.test(t)===show&&/Sells first/.test(t),`  $${amt.toLocaleString()} left over: ${show?'worth a warning':'spare change, no warning'}`)}
 FLBODY=null;if(!hadRec)fs.unlinkSync(recF)}
const dot=()=>page.evaluate(()=>document.querySelector('nav a[data-v="picks"]')?.classList.contains('alert'));
ok(await dot(),'fresh day: Terminal dot is on for new moves');
// Dec 11: the buys get paid for another way (Evan sold a stock that wasn't in the plan, or new cash came in) before the plan's sells
{const snap={...STATE.holdings};const buys=plan.tr.filter(t=>t.act==='BUY'),sells=plan.tr.filter(t=>t.act==='SELL');
  if(buys.length&&sells.length){
    for(const t of buys)exec('BUY',t.acr,Math.floor(t.sh/2));
    r=await load('half the buys paid another way');same(r,expected(),'half the buys paid another way: sells shrink to what the buys still need');
    const sv=Object.entries(r.rows||{}).filter(([k])=>k.startsWith('SELL')).reduce((a,[k,v])=>a+v*STATE.prices[k.split(' ')[1]],0),bv=Object.entries(r.rows||{}).filter(([k])=>k.startsWith('BUY')).reduce((a,[k,v])=>a+v*STATE.prices[k.split(' ')[1]],0);
    ok(sv*.999<=bv*1.01,`  sells ${(sv/1e9).toFixed(1)}b only fund the buys left ${(bv/1e9).toFixed(1)}b`);
    for(const t of buys)exec('BUY',t.acr,t.sh-Math.floor(t.sh/2));
    r=await load('all buys paid another way');ok(!r.rows,`all buys paid another way: no sells left to do (${r.msg||JSON.stringify(r.rows)})`);
  }else ok(false,'plan needs a buy and a sell for this check: '+plan.tr.map(t=>t.act+' '+t.acr).join(', '));
  STATE.holdings=snap}
// half the sells only
for(const t of plan.tr)if(t.act==='SELL')exec('SELL',t.acr,Math.floor(t.sh/2));
r=await load('half the sells done');same(r,expected(),'half the sells done (buys still listed in full)');
// all sells, half the buys
for(const t of plan.tr)if(t.act==='SELL')exec('SELL',t.acr,t.sh-Math.floor(t.sh/2));for(const t of plan.tr)if(t.act==='BUY')exec('BUY',t.acr,Math.floor(t.sh/2));
r=await load('all sells and half the buys');same(r,expected(),'all sells and half the buys');
// everything
for(const t of plan.tr)if(t.act==='BUY')exec('BUY',t.acr,t.sh-Math.floor(t.sh/2));
for(let k=1;k<=3;k++){r=await load('all done, refresh '+k);ok(!r.rows&&/Nothing to trade/.test(r.msg||''),`all done, refresh ${k}: ${r.msg||JSON.stringify(r.rows)}`)}
// prices drift 2% either way
for(const a of Object.keys(STATE.prices))STATE.prices[a]*=1+(Math.random()-.5)*.04;
r=await load('prices drift');ok(!r.rows,`prices drift ±2%: ${r.msg||JSON.stringify(r.rows)}`);
// overshoot: sell more than planned of one stock, buy more than planned of another
const s1=plan.tr.find(t=>t.act==='SELL'),b1=plan.tr.find(t=>t.act==='BUY');if(s1)exec('SELL',s1.acr,Math.floor(trading(s1.acr)*.2));if(b1)exec('BUY',b1.acr,Math.floor(b1.sh*.2));
r=await load('overshoot');ok(!r.rows,`went past the targets: nothing bought or sold back (${r.msg||JSON.stringify(r.rows)})`);
ok(!(await dot()),'all done: Terminal dot is off');
ok(errs.length===0,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
await br.close();srv.close();fs.rmSync(repo,{recursive:true,force:true});
console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
