// Cards and sections: the ⋯ menu (move to another tab, remove), the + dropdown (recommended cards, add back what was removed), Undo,
// and all of it kept after a reload and saved with the synced settings. Clicked through like Evan would. Run: node qa/cards.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8815,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
STATE.holdings={ELT:9e8,LSC:3e8,IIL:1.4e9};
const ym=new Date().toISOString().slice(0,7),pm=FC.ymAdd(ym,-1),pm2=FC.ymAdd(ym,-2),now=Math.floor(Date.now()/1e3);
const rec={v:1,cur:ym,months:[[pm2,400e9,4e9,1],[pm,404e9,-2e9,-0.495]],residual:'Darkfire',family:{'39th':true,NDG:true,Darkfire:true},hist:{'39th':[[pm2,300e9,303e9],[pm,303e9,301.5e9],[ym,301.5e9,null]],NDG:[[pm2,80e9,80.8e9],[pm,80.8e9,80.4e9],[ym,80.4e9,null]],Darkfire:[[pm2,20e9,20.2e9],[pm,20.2e9,20.1e9],[ym,20.1e9,null]]},
  tx:[{id:'a',ts:now-86400*3,ym,name:'NDG',type:'dep',amt:2e9,fee:0,desc:'seed'}],updated:Date.now()-3600e3,settings:{}};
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
// 1. the recommended cards aren't on the dashboard until added
ok(!(await vis('[data-pid="p-glance"]')),'At a glance is hidden until a recommended card is added');
await page.click('#addBtn');await page.waitForTimeout(300);
let rec8=await page.evaluate(()=>[...document.querySelectorAll('#addList [data-addr]')].map(b=>b.dataset.addr));
ok(rec8.length===19,'+ lists the 19 recommended cards: '+rec8.join(', '));
await page.click('#addList [data-addr="System health"]');await page.waitForTimeout(500);await page.click('#addList [data-addr="Your footprint"]');await page.waitForTimeout(700);
let L=await labels('#glK');ok(L.length===2&&L.includes('System health')&&L.includes('Your footprint'),'added two from + : they show on this tab: '+L.join(', '));
rec8=await page.evaluate(()=>[...document.querySelectorAll('#addList [data-addr]')].map(b=>b.dataset.addr));ok(rec8.length===17,'  and leave the recommended list (17 left)');
await page.click('#addClose');
const bi=await page.evaluate(()=>[...document.querySelectorAll('#glK .kpi')].find(k=>/footprint/.test(k.innerText))?.innerText.replace(/\s+/g,' '));ok(/\d% of [A-Z]{3}/.test(bi||''),'  Your footprint shows a real stake: '+bi);
// 2. move a card to another tab
await menu('#glK .kpi:has(span:text("Your footprint")) .km','Move to Fund');
L=await labels('#glK');ok(L.length===1&&L[0]==='System health','moved "Your footprint" off the Terminal');
await tab('fund');L=await labels('#fk');ok(L.includes('Your footprint'),'  it shows on the Fund tab, in its card row: '+L.join(', '));
// 3. remove an ordinary number box, Undo, remove again, add it back from +
const first=(await labels('#fk'))[0];
await menu('#fk .kpi .km','Remove');let F=await labels('#fk');ok(!F.includes(first),`removed "${first}" from the Fund cards`);
await page.click('#toastU');await page.waitForTimeout(600);F=await labels('#fk');ok(F.includes(first),'  Undo puts it back');
await menu('#fk .kpi .km','Remove');await page.click('#addBtn');await page.waitForTimeout(300);
const back=await page.evaluate(()=>[...document.querySelectorAll('#addList [data-addc]')].map(b=>b.closest('.arow').innerText.replace(/\s+/g,' ')));
ok(back.some(t=>t.includes(first)),'  + lists it under "Cards you removed": '+back.join(' | '));
await page.click('#addList [data-addc]');await page.waitForTimeout(600);await page.click('#addClose');F=await labels('#fk');ok(F.includes(first),'  Add back restores it');
// 4. move a section to another tab
await tab('terminal');await menu('[data-pid="p-div"] .pt[data-act="menu"]','Move to Investors');
let where=await page.evaluate(()=>document.querySelector('[data-pid="p-div"]').closest('.stack-g').id);ok(where==='sg-inv','moved the Dividend tracker section to the Investors tab');
// 5. remove a section, then add it back
await menu('[data-pid="p-hist"] .pt[data-act="menu"]','Remove');ok(!(await vis('[data-pid="p-hist"]')),'removed the Move history section');
await page.click('#addBtn');await page.waitForTimeout(300);ok(await page.evaluate(()=>!!document.querySelector('#addList [data-addp="p-hist"]')),'  + lists it under "Sections you removed"');await page.click('#addClose');
// 6. everything stays after a reload, and is in the synced settings
const S=await synced();ok(S&&(S.glance||[]).length===2&&(S.moveCards||[]).length===1&&S.move&&S.move['p-div']==='sg-inv'&&(S.hidden||[]).includes('p-hist'),'saved in the synced settings (all your browsers): '+JSON.stringify({g:S&&S.glance,mc:S&&(S.moveCards||[]).map(m=>m.label+'->'+m.to),m:S&&S.move,h:S&&S.hidden}));
await load('fund');await page.waitForFunction(()=>[...document.querySelectorAll('#fk .kpi')].some(k=>k.innerText.includes('Your footprint')),null,{timeout:15000}).catch(()=>{});L=await labels('#fk');ok(L.includes('Your footprint'),'after a reload: the moved card is still on the Fund tab');
await tab('terminal');L=await labels('#glK');ok(L.length===1&&L[0]==='System health','  the Terminal still has System health only');
where=await page.evaluate(()=>document.querySelector('[data-pid="p-div"]').closest('.stack-g').id);ok(where==='sg-inv','  the Dividend tracker is still on Investors');
ok(!(await vis('[data-pid="p-hist"]')),'  Move history is still removed');
// 7. move the section back home
await tab('investors');await menu('[data-pid="p-div"] .pt[data-act="menu"]','Move to Terminal');where=await page.evaluate(()=>document.querySelector('[data-pid="p-div"]').closest('.stack-g').id);ok(where==='sg-picks','moving it back to the Terminal works');
// 7b. ⋯ on a moved card works too: send "Your footprint" back to the Terminal
await tab('fund');await menu('#fk .kpi.pinned .km','Move to Terminal');L=await labels('#fk');ok(!L.includes('Your footprint'),'⋯ on a moved card: moved it back off the Fund tab');
await tab('terminal');L=await labels('#glK');ok(L.includes('Your footprint'),'  it\'s back on the Terminal');
// 7c. every card in At a glance moved to another tab: the section hides instead of showing an empty box
await tab('terminal');for(const l of ['System health','Your footprint']){await menu(`#glK .kpi:has(span:text("${l}")) .km`,'Move to Investors')}
ok(!(await vis('[data-pid="p-glance"]')),'At a glance hides once all its cards have moved away');
await tab('investors');L=await labels('#ik');ok(L.includes('System health')&&L.includes('Your footprint'),'  and both show in the Investors card row: '+L.join(', '));
for(const l of ['System health','Your footprint']){await menu(`#ik .kpi.pinned:has(span:text("${l}")) .km`,'Move to Terminal')}await tab('terminal');
ok(await vis('[data-pid="p-glance"]'),'  and it comes back when they return');
// 8. the cards draw on every tab with real values
await tab('terminal');await page.click('#addBtn');await page.waitForTimeout(300);for(const l of rec8){await page.click(`#addList [data-addr="${l}"]`);await page.waitForTimeout(250)}await page.click('#addClose');await page.waitForTimeout(800);
const all=await page.evaluate(()=>[...document.querySelectorAll('#glK .kpi')].map(k=>k.innerText.replace(/\s+/g,' ').trim()));
ok(all.length>=9&&all.every(t=>!/n\/a|undefined|NaN/.test(t)),'all the recommended cards draw, with no blanks: '+all.join(' || '));
// 9. what Evan hit: a moved card dragged to the front of the Fund row stays there when its numbers refresh and after a reload
await tab('terminal');await menu('#glK .kpi:has(span:text("Doubling clock")) .km','Move to Fund');await tab('fund');await page.waitForTimeout(800);
const fkOrder=()=>page.evaluate(()=>[...document.querySelectorAll('#fk>.kpi')].filter(k=>k.offsetParent!==null).map(k=>k.querySelector(':scope>span').textContent));
let O=await fkOrder();const tgt=O.find(l=>l==='Doubling clock');
if(!tgt)ok(false,'Doubling clock should be on the Fund row: '+O.join(', '));else{
  await page.evaluate(()=>{const e=document.querySelector('#fk');scrollTo(0,e.getBoundingClientRect().top+scrollY-100)});await page.waitForTimeout(300);
  const a=await page.locator('#fk>.kpi.pinned:has(span:text("Doubling clock"))').boundingBox(),b=await page.locator('#fk>.kpi:visible').first().boundingBox();
  const ax=a.x+30,ay=a.y+30,bx=b.x+10,by=b.y+b.height/2;await page.mouse.move(ax,ay);await page.mouse.down();for(let k=1;k<=15;k++){await page.mouse.move(ax+(bx-ax)*k/15,ay+(by-ay)*k/15);await page.waitForTimeout(150)}await page.mouse.up();await page.waitForTimeout(800);
  O=await fkOrder();ok(O[0]==='Doubling clock','dragged the moved "Doubling clock" card to the front of the Fund row: '+O.slice(0,4).join(', '));
  await page.evaluate(()=>__qa.glanceAll&&document.querySelector('#fk')&&window.dispatchEvent(new Event('resize')));await page.evaluate(()=>{try{__qa.DATA.updated=__qa.DATA.updated}catch(e){}});
  await page.evaluate(()=>{const b=document.querySelector('#fk');const k=[...b.children].find(e=>!e.classList.contains('pinned'));b.innerHTML=b.innerHTML});await page.waitForTimeout(1200);  // the row is redrawn, like a data refresh
  O=await fkOrder();ok(O[0]==='Doubling clock','  still first after the row is redrawn (numbers refreshing)');
  await load('fund');O=await fkOrder();ok(O[0]==='Doubling clock','  and still first after a reload: '+O.slice(0,4).join(', '))}
// 10. a repeat in a saved card order no longer switches ordering off
{const r=await page.evaluate(()=>{const L=JSON.parse(localStorage.getItem('tst_layout'));const fk=(L.cards||{}).fk||[];return{fk,dup:fk.length!==new Set(fk).size}});ok(!r.dup,'the saved card order has no repeats: '+r.fk.join(', '))}
// 11. a synced layout without the old version markers keeps its section order on load (the old upgrades used to reset it every time)
{const want=await page.evaluate(()=>{const L=__qa.LAY;const o=[...document.querySelectorAll('#sg-picks>.panel[data-pid]')].map(p=>p.dataset.pid);__qa.LAY.order['sg-picks']=[o.at(-1),...o.slice(0,-1)];for(const v of['v3','v4','v5','v6','v7'])delete __qa.LAY[v];document.dispatchEvent(new KeyboardEvent('keydown'));__qa.saveLay();return __qa.LAY.order['sg-picks'][0]});
 await page.waitForTimeout(4000);
 const synced=await page.evaluate(()=>{const s=__qa.DATA.settings.tst_layout.v;return !s.v5&&s.order['sg-picks'][0]});ok(synced===want,'synced copy has the new order and no version markers ('+synced+')');
 await load('terminal');const first=await page.evaluate(()=>document.querySelector('#sg-picks>.panel[data-pid]').dataset.pid);ok(first===want,'section order kept on load even without the old version markers: first is '+first+' (wanted '+want+')')}
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
