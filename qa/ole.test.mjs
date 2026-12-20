// You vs Ole's bots panel and the newer + cards, with a made-up Ultimata snapshot in the real shape. Run: node qa/ole.test.mjs
// (was: Cards and sections: the ⋯ menu (move to another tab, remove), the + dropdown (recommended cards, add back what was removed), Undo,
// and all of it kept after a reload and saved with the synced settings. Clicked through like Evan would. Run: node qa/cards.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8817,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
STATE.holdings={ELT:9e8,LSC:3e8,IIL:1.4e9};
const ym=new Date().toISOString().slice(0,7),pm=FC.ymAdd(ym,-1),pm2=FC.ymAdd(ym,-2),now=Math.floor(Date.now()/1e3);
const rec={v:1,cur:ym,months:[[pm2,400e9,4e9,1],[pm,404e9,-2e9,-0.495]],residual:'Darkfire',family:{'39th':true,NDG:true,Darkfire:true},hist:{'39th':[[pm2,300e9,303e9],[pm,303e9,301.5e9],[ym,301.5e9,null]],NDG:[[pm2,80e9,80.8e9],[pm,80.8e9,80.4e9],[ym,80.4e9,null]],Darkfire:[[pm2,20e9,20.2e9],[pm,20.2e9,20.1e9],[ym,20.1e9,null]]},
  tx:[{id:'a',ts:now-86400*3,ym,name:'NDG',type:'dep',amt:2e9,fee:0,desc:'seed'}],updated:Date.now()-3600e3,settings:{},ole:{"at": "2026-12-17T05:39:41.966Z", "bots": [{"name": "Alpha", "desc": "made-up test bot", "live0": "2026-04-27", "months": [["2025-01", 1.943, 3, 0], ["2025-02", 2.369, 2, 0], ["2025-03", 0.435, 6, 0], ["2025-04", 0.565, 6, 0], ["2025-05", 0.348, 6, 0], ["2025-06", 1.288, 2, 0], ["2025-07", 2.602, 2, 0], ["2025-08", 1.444, 6, 0], ["2025-09", 2.547, 8, 0], ["2025-10", 3.393, 3, 0], ["2025-11", 3.784, 6, 0], ["2025-12", 5.686, 6, 0], ["2026-01", 3.513, 2, 0], ["2026-02", 5.858, 2, 0], ["2026-03", 3.34, 3, 0], ["2026-04", 1.738, 3, 0], ["2026-05", 1.785, 6, 1], ["2026-06", 0.159, 8, 1], ["2026-07", 2.774, 2, 1], ["2026-08", 2.071, 7, 1], ["2026-09", -0.685, 2, 1], ["2026-10", 1.834, 2, 1], ["2026-11", 1.951, 6, 1], ["2026-12", -0.558, 7, 1]], "liveN": 30, "liveWin": 70.0, "liveAvg": 0.3, "liveBest": 1.5, "liveWorst": -1.2, "liveTot": 10.0, "liveDD": -2.5, "allDD": -2.5, "medHold": 120, "stocks": [["ABC", 3]], "exits": [["target", 20]], "open": [["XYZ", 0.42, 50]], "d30": 2.0, "d90": 5.0, "sim": {"pm": 2.5, "dd": -3.0, "match": 70}, "last": [["ABC", "11-01", "11-05", 0.5]]}, {"name": "Bravo", "desc": "made-up test bot", "live0": "2026-04-27", "months": [["2025-01", 3.19, 8, 0], ["2025-02", 1.885, 6, 0], ["2025-03", 5.541, 4, 0], ["2025-04", 1.799, 8, 0], ["2025-05", 1.079, 8, 0], ["2025-06", 1.465, 6, 0], ["2025-07", 1.801, 5, 0], ["2025-08", 5.251, 7, 0], ["2025-09", 2.693, 6, 0], ["2025-10", 5.881, 2, 0], ["2025-11", 3.072, 3, 0], ["2025-12", 4.543, 3, 0], ["2026-01", 5.6, 5, 0], ["2026-02", 0.235, 7, 0], ["2026-03", 0.466, 6, 0], ["2026-04", 3.438, 8, 0], ["2026-05", 0.196, 7, 1], ["2026-06", 0.451, 5, 1], ["2026-07", 2.059, 5, 1], ["2026-08", -1.519, 2, 1], ["2026-09", 4.613, 5, 1], ["2026-10", 2.879, 2, 1], ["2026-11", -1.575, 7, 1], ["2026-12", 0.167, 6, 1]], "liveN": 31, "liveWin": 70.0, "liveAvg": 0.3, "liveBest": 1.5, "liveWorst": -1.2, "liveTot": 10.0, "liveDD": -2.5, "allDD": -2.5, "medHold": 130, "stocks": [["ABC", 3]], "exits": [["target", 20]], "open": [], "d30": 2.0, "d90": 5.0, "sim": {"pm": 2.5, "dd": -3.0, "match": 70}, "last": [["ABC", "11-01", "11-05", 0.5]]}, {"name": "Charlie", "desc": "made-up test bot", "live0": "2026-04-27", "months": [["2025-01", 5.959, 8, 0], ["2025-02", 2.674, 7, 0], ["2025-03", 2.315, 7, 0], ["2025-04", 2.082, 5, 0], ["2025-05", 2.133, 6, 0], ["2025-06", 0.703, 2, 0], ["2025-07", 1.309, 4, 0], ["2025-08", 0.776, 3, 0], ["2025-09", 2.387, 8, 0], ["2025-10", 2.979, 3, 0], ["2025-11", 2.695, 6, 0], ["2025-12", 1.667, 3, 0], ["2026-01", 4.916, 8, 0], ["2026-02", 3.301, 7, 0], ["2026-03", 2.492, 4, 0], ["2026-04", 4.096, 5, 0], ["2026-05", 4.704, 3, 1], ["2026-06", -1.419, 3, 1], ["2026-07", -0.376, 3, 1], ["2026-08", -1.916, 8, 1], ["2026-09", 2.124, 4, 1], ["2026-10", -0.026, 3, 1], ["2026-11", 0.933, 4, 1], ["2026-12", 2.269, 4, 1]], "liveN": 32, "liveWin": 70.0, "liveAvg": 0.3, "liveBest": 1.5, "liveWorst": -1.2, "liveTot": 10.0, "liveDD": -2.5, "allDD": -2.5, "medHold": 140, "stocks": [["ABC", 3]], "exits": [["target", 20]], "open": [["XYZ", 0.42, 50]], "d30": 2.0, "d90": 5.0, "sim": {"pm": 2.5, "dd": -3.0, "match": 70}, "last": [["ABC", "11-01", "11-05", 0.5]]}, {"name": "Delta", "desc": "made-up test bot", "live0": "2026-04-27", "months": [["2025-01", 5.719, 7, 0], ["2025-02", 5.155, 6, 0], ["2025-03", 3.93, 7, 0], ["2025-04", 0.324, 8, 0], ["2025-05", 4.68, 8, 0], ["2025-06", 4.083, 6, 0], ["2025-07", 2.354, 5, 0], ["2025-08", 2.365, 5, 0], ["2025-09", 3.806, 2, 0], ["2025-10", 1.144, 3, 0], ["2025-11", 2.644, 2, 0], ["2025-12", 2.04, 2, 0], ["2026-01", 0.614, 6, 0], ["2026-02", 0.908, 2, 0], ["2026-03", 5.694, 6, 0], ["2026-04", 0.153, 8, 0], ["2026-05", -0.544, 5, 1], ["2026-06", -0.96, 4, 1], ["2026-07", 4.688, 6, 1], ["2026-08", 0.549, 2, 1], ["2026-09", -1.193, 5, 1], ["2026-10", 4.952, 5, 1], ["2026-11", 1.363, 4, 1], ["2026-12", -1.399, 2, 1]], "liveN": 33, "liveWin": 70.0, "liveAvg": 0.3, "liveBest": 1.5, "liveWorst": -1.2, "liveTot": 10.0, "liveDD": -2.5, "allDD": -2.5, "medHold": 150, "stocks": [["ABC", 3]], "exits": [["target", 20]], "open": [], "d30": 2.0, "d90": 5.0, "sim": {"pm": 2.5, "dd": -3.0, "match": 70}, "last": [["ABC", "11-01", "11-05", 0.5]]}]}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});
const load=async h=>{await page.goto('about:blank');await page.goto(BASE+'/repo/dashboard/index.html#'+h);await page.waitForFunction(()=>window.__qa&&__qa.IM&&document.querySelector('#fk .kpi'),null,{timeout:60000});await page.waitForTimeout(1500)};
const tab=async h=>{await page.evaluate(h=>{location.hash=h},h);await page.waitForTimeout(600)};
const vis=sel=>page.evaluate(s=>{const e=document.querySelector(s);return!!e&&e.offsetParent!==null},sel);
const labels=sel=>page.evaluate(s=>[...document.querySelectorAll(s+' .kpi')].filter(k=>k.offsetParent!==null).map(k=>k.querySelector(':scope>span').textContent),sel);
const lay=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tst_layout')||'{}'));
const synced=()=>page.evaluate(()=>{const s=__qa.DATA.settings&&__qa.DATA.settings.tst_layout;return s&&s.v});
const menu=async(btnSel,item)=>{await page.locator(btnSel).first().click({force:true});await page.waitForTimeout(200);await page.locator('#cmenu button',{hasText:item}).click();await page.waitForTimeout(700)};

await load('terminal');
// 1. the panel is on the Terminal, with its numbers
ok(await vis('[data-pid="p-ole"]'),"You vs Ole's bots shows on the Terminal");
await page.waitForFunction(()=>document.querySelectorAll('#oleK .kpi').length===5&&document.querySelectorAll('#oleT tbody tr').length>2&&!/Your model –/.test(document.querySelector('#oleK').innerText),null,{timeout:90000}).catch(()=>{});
const K=await page.evaluate(()=>[...document.querySelectorAll('#oleK .kpi')].map(k=>k.innerText.replace(/\s+/g,' ')));
ok(K.length===5,'5 summary cards: '+K.map(k=>k.slice(0,40)).join(' | '));
ok(!K.join(' ').match(/NaN|undefined|Infinity/),'  no NaN, undefined or Infinity in them');
const rows=await page.evaluate(()=>[...document.querySelectorAll('#oleT tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')));
ok(rows.length===6&&/Your model/.test(rows[0])&&/Your fund/.test(rows[1]),'table: your model, your fund, then the 4 bots ('+rows.length+' rows)');
ok(!rows.join(' ').match(/NaN|undefined|Infinity/),'  no NaN in the table');
ok(rows.some(r=>/XYZ \+0\.42%/.test(r))&&rows.some(r=>/\bcash\b/.test(r)),'  shows what each bot holds now (or cash)');
const heat=await page.evaluate(()=>({h:[...document.querySelectorAll('#oleM thead th')].length,r:document.querySelectorAll('#oleM tbody tr').length,faded:document.querySelectorAll('#oleM td[style*="italic"]').length}));
ok(heat.r===6&&heat.h>=10&&heat.faded>0,'month-by-month table: 6 rows, '+(heat.h-1)+' months, backtest months faded ('+heat.faded+')');
const ch=await page.evaluate(()=>({p:document.querySelectorAll('#oleChart polyline').length,leg:document.querySelector('#oleLeg').innerText.replace(/\s+/g,' ')}));
ok(ch.p===7,'chart: 7 lines (model, fund, best bot, average, 3 other bots): '+ch.p);ok(/Your model/.test(ch.leg)&&/best bot/.test(ch.leg),'  legend: '+ch.leg);
const note=await page.evaluate(()=>document.querySelector('#oleNote').textContent);ok(/paper bots/.test(note)&&!/NaN|undefined/.test(note),'note explains what the bots are');
// hover the chart
await page.locator('#oleChart').scrollIntoViewIfNeeded();await page.waitForTimeout(300);const bb=await page.locator('#oleChart').boundingBox();await page.mouse.move(bb.x+bb.width*.6,bb.y+bb.height/2);await page.waitForTimeout(200);
await page.mouse.move(bb.x+bb.width*.62,bb.y+bb.height/2+3);await page.waitForTimeout(300);const tip=await page.evaluate(()=>{const t=document.querySelector('.tip');return t?(t.hidden?'[hidden]':'')+t.innerText:'(none)'});ok(/Your model/.test(tip),'  hovering the chart shows the figures: '+tip.replace(/\s+/g,' ').slice(0,120));
// 1b. Strategy track record: this month so far, as a card and a table column
{await page.waitForFunction(()=>/so far/.test(document.querySelector('#pk .kpi')?.innerText||''),null,{timeout:60000}).catch(()=>{});
 const r=await page.evaluate(()=>({k:document.querySelector('#pk .kpi')?.innerText.replace(/\s+/g,' ').replace(/^⋯ /,''),h:[...document.querySelectorAll('#nCmp thead th')].map(x=>x.innerText),c:[...document.querySelectorAll('#nCmp tbody tr')].map(r=>r.children[1]?.innerText)}));
 ok(/so far/i.test(r.k||'')&&/Typical by this day/.test(r.k)&&/Holding every stock/.test(r.k)&&!/NaN|undefined/.test(r.k),'Strategy track record opens with this month so far: '+r.k);
 ok(/so far/.test(r.h[1]||'')&&r.c.length===5&&r.c.every(x=>/^[+-]?\d+\.\d\d%$/.test(x)),'  table has a this-month column for 1 to 5 stocks: '+r.h[1]+' '+r.c.join(', '))}
// 2. the new + cards all work
await page.click('#addBtn');await page.waitForTimeout(300);
const NEW=["Ole's bots",'Month-end odds','Money clock','Fee meter','Beating the bank','Signal strength','Opportunity meter','Concentration','Model report card','Snapback watch','Trillion countdown','Star and dud'];
const have=await page.evaluate(()=>[...document.querySelectorAll('#addList [data-addr]')].map(b=>b.dataset.addr));
ok(NEW.every(n=>have.includes(n)),'+ lists the new cards: '+NEW.filter(n=>have.includes(n)).length+' of '+NEW.length);
for(const n of NEW){await page.locator(`#addList [data-addr="${n}"]`).click();await page.waitForTimeout(250)}
await page.click('#addClose');await page.waitForTimeout(800);
const G=await page.evaluate(()=>[...document.querySelectorAll('#glK .kpi')].map(k=>k.innerText.replace(/\s+/g,' ').replace(/^⋯\s*/,'')));
for(const n of NEW){const c=G.find(g=>g.startsWith(n.toUpperCase())||g.toLowerCase().startsWith(n.toLowerCase()));ok(!!c&&!/NaN|undefined|Infinity/.test(c),`  ${n}: ${c?c.slice(0,140):'(not shown)'}`)}
{const fm=await page.evaluate(()=>{const n=Math.floor(Date.now()/1e3)-3600;__qa.FLW={...(__qa.FLW||{}),trades:[[n,'ELT',1,1e8,3.2e10,0,null],[n,'LSC',-1,5e7,2.4975e10,2.5e7,null],[n,'IIL',-1,1e7,1e9,1e6,0]]};const c=__qa.glanceAll().find(k=>k[0]==='Fee meter');return c&&c.join(' | ')});
 ok(/\$25(\.0)?m/.test(fm||'')&&/\$25\.0b sold/.test(fm||'')&&/\$32\.0b bought/.test(fm||''),'  Fee meter with trades: counts only the fund\'s share: '+fm)}
// 2b. a long card headline moved to another tab still fits its card (Month-end odds moved to the Fund tab overflowed on Dec 20)
{const mv=page.locator('#glK .kpi').filter({hasText:'Month-end odds'}).first();await mv.locator('.km').click();await page.waitForTimeout(250);
 await page.locator('button,[role=menuitem]').filter({hasText:/Fund/}).first().click();await page.waitForTimeout(800);
 for(const[w,h]of[[1280,900],[390,844]]){await page.setViewportSize({width:w,height:h});for(const tb of['fund','terminal']){await tab(tb);await page.waitForTimeout(900);
   const over=await page.evaluate(()=>[...document.querySelectorAll('.kpi')].filter(k=>k.offsetParent).map(k=>{const s=k.querySelector('strong');return s&&s.scrollWidth>s.clientWidth+1?k.querySelector('span').innerText+' ('+s.scrollWidth+'>'+s.clientWidth+')':null}).filter(Boolean));
   ok(over.length===0,`  ${w}px ${tb} tab: every card's big number fits${over.length?': '+over.join(', '):''}`)}}
 await page.setViewportSize({width:1280,height:900})}
// 3. still there after a reload, and the snapshot stays in the records
await load('terminal');ok(await page.evaluate(()=>!!(__qa.DATA.ole&&__qa.DATA.ole.bots.length===4)),'after a reload: the bot snapshot is still in the records');
// 4. narrow screen: no sideways scroll of the page
await page.setViewportSize({width:390,height:844});await page.waitForTimeout(800);
ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'phone width: the page does not scroll sideways');
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
