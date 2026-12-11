// Dashboard drag test on a fake account: Fund-tab cards (mouse, and real touch via Chrome's touch input), order survives sync pulls and reloads.
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8792,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();
const FUNDCORE=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
const RES0=JSON.parse(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
STATE.holdings={...RES0,ELT:9e8,LSC:3e8,IIL:1.4e9};
// published records with an older synced layout, like another device left it
const rec={v:1,cur:new Date().toISOString().slice(0,7),months:[],hist:{},tx:[],updated:Date.now()-3600e3,settings:{tst_layout:{v:{order:{},hidden:[],collapsed:[]},t:1000}}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FUNDCORE.lock(rec,KEY)));
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const br=await chromium.launch();
for(const touch of [false,true]){
  const ctx=await br.newContext(touch?{hasTouch:true,isMobile:true,viewport:{width:390,height:844}}:{viewport:{width:1300,height:900}});
  await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
    if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
    else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
    if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
  const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text()+' @'+(m.location().lineNumber||''))});const cdp=touch?await ctx.newCDPSession(page):null;
  const open=async()=>{await page.goto(BASE+'/repo/dashboard/index.html?'+Math.random()+'#fund');await page.waitForFunction(()=>document.querySelectorAll('#fk>.kpi').length>=6,null,{timeout:120000});await page.waitForTimeout(6000)};
  const order=()=>page.evaluate(()=>[...document.querySelectorAll('#fk>.kpi span')].map(s=>s.textContent.trim()));
  await open();const before=await order();
  await page.evaluate(()=>{const e=document.querySelector('#fk>.kpi:nth-child(1)');scrollTo(0,e.getBoundingClientRect().top+scrollY-100)});await page.waitForTimeout(300);
  const a=await page.locator('#fk>.kpi:nth-child(1)').boundingBox(),b=await page.locator('#fk>.kpi:nth-child(3)').boundingBox();
  const ax=a.x+30,ay=a.y+30,bx=b.x+b.width/2,by=b.y+b.height/2;
  if(!touch){await page.mouse.move(ax,ay);await page.mouse.down();for(let k=1;k<=15;k++){await page.mouse.move(ax+(bx-ax)*k/15,ay+(by-ay)*k/15);await page.waitForTimeout(150)}await page.mouse.up()} // slow drag, over 2 seconds
  else{const T=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});await T('touchStart',ax,ay);await page.waitForTimeout(600);for(let k=1;k<=15;k++){await T('touchMove',ax+(bx-ax)*k/15,ay+(by-ay)*k/15);await page.waitForTimeout(120)}await T('touchEnd')}
  await page.waitForTimeout(500);const sy=await page.evaluate(()=>scrollY);const after=await order();
  ok(after[0]!==before[0]&&after.indexOf(before[0])>=1,`${touch?'touch':'mouse'}: card moved (${before.slice(0,3).join(' / ')} -> ${after.slice(0,3).join(' / ')})`);
  ok(new Set(await page.evaluate(()=>(JSON.parse(localStorage.getItem('tst_layout')).cards||{}).fk||[])).size===after.length,`${touch?'touch':'mouse'}: every card saved with its own key`);
  await page.waitForTimeout(18000);ok(JSON.stringify(await order())===JSON.stringify(after),`${touch?'touch':'mouse'}: order kept through a sync check`);
  await open();ok(JSON.stringify(await order())===JSON.stringify(after),`${touch?'touch':'mouse'}: order kept after refresh`);
  await open();ok(JSON.stringify(await order())===JSON.stringify(after),`${touch?'touch':'mouse'}: order kept after a second refresh`);
  if(touch){const y0=await page.evaluate(()=>scrollY),c=await page.locator('#fk>.kpi:nth-child(2)').boundingBox();const T=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
    await T('touchStart',c.x+40,c.y+40);for(let k=1;k<=8;k++){await T('touchMove',c.x+40,c.y+40-k*20);await page.waitForTimeout(16)}await T('touchEnd');await page.waitForTimeout(300);
    ok(JSON.stringify(await order())===JSON.stringify(after),'touch: a quick swipe scrolls instead of moving cards')}
  ok(errs.length===0,`${touch?'touch':'mouse'}: no page errors ${errs.slice(0,2).join(' | ')}`);await ctx.close()}
await br.close();srv.close();fs.rmSync(repo,{recursive:true,force:true});console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
