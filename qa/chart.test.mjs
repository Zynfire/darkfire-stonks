// 1H chart: one point per minute (like Torn's own charts), for the whole fund and for one stock; 1D stays every 5 minutes. Run: node qa/chart.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8803,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();STATE.holdings={ELT:9e8,IIL:1.4e9,PTS:3e9};
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const NOWM=Math.floor(Date.now()/6e4)*60,asked=[];
const minuteFeed=(ac,iv,limit)=>{const step={m1:60,m5:300,h1:3600,h4:14400,w1:604800}[iv]||86400,n=Math.min(+limit||1000,2000),p=STATE.prices[ac.toUpperCase()]||100;
  // rows exactly as tornsy sends them: m1 is [time, "price", shares]; other intervals are [time, "open", "high", "low", "close", shares]
  return{data:Array.from({length:n},(_,i)=>{const t=NOWM-(n-1-i)*step,v=(p*(1+0.002*Math.sin(i/37)+0.001*Math.sin(i/5))).toFixed(2);return iv==='m1'?[t,v,3.08e11]:[t,v,v,v,v,3.08e11]})}};
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='tornsy.com'){const iv=u.searchParams.get('interval');if(iv&&iv!=='d1'){asked.push(iv+':'+u.searchParams.get('limit'));return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(minuteFeed(u.pathname.split('/').pop(),iv,u.searchParams.get('limit')))})}
    p='/tornsy/'+u.pathname.split('/').pop()+u.search}
  else if(u.host==='api.torn.com')p=u.pathname+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});
const H8=h=>h/8;const pts=()=>page.evaluate(()=>{const ps=[...document.querySelectorAll('#chart path')].map(p=>(p.getAttribute('d')||'').split(/[ML]/).length-1);return Math.max(0,...ps)});
await page.goto(BASE+'/repo/dashboard/index.html#fund');
await page.waitForFunction(()=>document.querySelector('#win button')&&document.querySelectorAll('#chart path').length,null,{timeout:120000});
await page.evaluate(()=>[...document.querySelectorAll('#win button')].find(b=>b.textContent.trim()==='1H').click());await page.waitForTimeout(2500);
ok(asked.some(a=>a==='m1:60'),'1H asks tornsy for one-minute points, the last 60 ('+[...new Set(asked)].join(', ')+')');
ok((await page.$$eval('#win button',b=>b.map(x=>x.textContent.trim()))).join(' ')==='1H 1D 1W 1M 1Y All','range buttons: 1H 1D 1W 1M 1Y All');
const seen=()=>page.evaluate(()=>{const s=document.querySelector('#chart'),H=s.clientHeight,ps=[...s.querySelectorAll('path')].map(p=>p.getAttribute('d')||'').filter(d=>d.split(/[ML]/).length>40);
  const ys=ps.flatMap(d=>[...d.matchAll(/[ML]\s*([-\d.]+)[ ,]([-\d.NaInfity]+)/g)].map(m=>+m[2]));const bad=[...s.querySelectorAll('*')].filter(e=>[...e.attributes].some(a=>/NaN|Infinity/.test(a.value))).length;
  return{n:ys.length,bad,inside:ys.length>0&&ys.every(y=>isFinite(y)&&y>=0&&y<=H),spread:ys.length?Math.max(...ys)-Math.min(...ys):0,H}});
let v=await seen();ok(v.inside&&!v.bad&&v.spread>H8(v.H),`whole fund, 1H: line is on the chart with real values (${v.n} points, ${Math.round(v.spread)}px tall of ${v.H})`);
let n=await pts();ok(n>=60&&n<70,`whole fund, 1H: ${n} points drawn (one a minute)`);
await page.evaluate(()=>document.querySelector('tbody tr.click[data-id]').click());await page.waitForTimeout(2500);
v=await seen();ok(v.inside&&!v.bad&&v.spread>H8(v.H),`one stock, 1H: line is on the chart with real values (${v.n} points, ${Math.round(v.spread)}px tall)`);
n=await pts();const title=await page.textContent('#cTitle');ok(n>=60&&n<70&&!/Pick/.test(title),`one stock (${title.trim()}), 1H: ${n} points drawn`);
const box=await page.locator('#chart').boundingBox();await page.mouse.move(box.x+box.width*.5,box.y+box.height*.5);await page.waitForTimeout(300);
const tip=await page.evaluate(()=>{const t=document.querySelector('.tip, #tip, [class*=tip]');return t?t.innerText.replace(/\s+/g,' '):''});
ok(/\d{1,2}:\d{2}/.test(tip),'hover shows the minute: '+tip.slice(0,60));
await page.evaluate(()=>[...document.querySelectorAll('#win button')].find(b=>b.textContent.trim()==='1D').click());await page.waitForTimeout(1500);n=await pts();ok(asked.some(a=>a==='m5:288')&&n>=288&&n<300,`1D stays every 5 minutes (${n} points)`);
for(const w of ['1W','1M']){await page.evaluate(w=>[...document.querySelectorAll('#win button')].find(b=>b.textContent.trim()===w).click(),w);await page.waitForTimeout(1500);n=await pts();ok(n>=100,`${w} still draws (${n} points)`)}
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
