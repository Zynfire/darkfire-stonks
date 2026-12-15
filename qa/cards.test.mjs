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
const load=async h=>{await page.goto(BASE+'/repo/dashboard/index.html#'+h);await page.waitForFunction(()=>window.__qa&&__qa.IM&&document.querySelector('#fk .kpi'),null,{timeout:60000});await page.waitForTimeout(1500)};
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
ok(rec8.length===8,'+ lists the 8 recommended cards: '+rec8.join(', '));
await page.click('#addList [data-addr="System health"]');await page.waitForTimeout(500);await page.click('#addList [data-addr="Biggest investors"]');await page.waitForTimeout(700);
let L=await labels('#glK');ok(L.length===2&&L.includes('System health')&&L.includes('Biggest investors'),'added two from + : they show on this tab: '+L.join(', '));
rec8=await page.evaluate(()=>[...document.querySelectorAll('#addList [data-addr]')].map(b=>b.dataset.addr));ok(rec8.length===6,'  and leave the recommended list (6 left)');
await page.click('#addClose');
const bi=await page.evaluate(()=>[...document.querySelectorAll('#glK .kpi')].find(k=>/Biggest/.test(k.innerText))?.innerText.replace(/\s+/g,' '));ok(/39th \d+%/.test(bi||''),'  Biggest investors shows real shares: '+bi);
// 2. move a card to another tab
await menu('#glK .kpi:has(span:text("Biggest investors")) .km','Move to Fund');
L=await labels('#glK');ok(L.length===1&&L[0]==='System health','moved "Biggest investors" off the Terminal');
await tab('fund');L=await labels('#fk');ok(L.includes('Biggest investors'),'  it shows on the Fund tab, in its card row: '+L.join(', '));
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
await load('fund');L=await labels('#fk');ok(L.includes('Biggest investors'),'after a reload: the moved card is still on the Fund tab');
await tab('terminal');L=await labels('#glK');ok(L.length===1&&L[0]==='System health','  the Terminal still has System health only');
where=await page.evaluate(()=>document.querySelector('[data-pid="p-div"]').closest('.stack-g').id);ok(where==='sg-inv','  the Dividend tracker is still on Investors');
ok(!(await vis('[data-pid="p-hist"]')),'  Move history is still removed');
// 7. move the section back home
await tab('investors');await menu('[data-pid="p-div"] .pt[data-act="menu"]','Move to Terminal');where=await page.evaluate(()=>document.querySelector('[data-pid="p-div"]').closest('.stack-g').id);ok(where==='sg-picks','moving it back to the Terminal works');
// 7b. ⋯ on a moved card works too: send "Biggest investors" back to the Terminal
await tab('fund');await menu('#fk .kpi.pinned .km','Move to Terminal');L=await labels('#fk');ok(!L.includes('Biggest investors'),'⋯ on a moved card: moved it back off the Fund tab');
await tab('terminal');L=await labels('#glK');ok(L.includes('Biggest investors'),'  it\'s back on the Terminal');
// 7c. every card in At a glance moved to another tab: the section hides instead of showing an empty box
await tab('terminal');for(const l of ['System health','Biggest investors']){await menu(`#glK .kpi:has(span:text("${l}")) .km`,'Move to Investors')}
ok(!(await vis('[data-pid="p-glance"]')),'At a glance hides once all its cards have moved away');
await tab('investors');L=await labels('#ik');ok(L.includes('System health')&&L.includes('Biggest investors'),'  and both show in the Investors card row: '+L.join(', '));
for(const l of ['System health','Biggest investors']){await menu(`#ik .kpi.pinned:has(span:text("${l}")) .km`,'Move to Terminal')}await tab('terminal');
ok(await vis('[data-pid="p-glance"]'),'  and it comes back when they return');
// 8. the cards draw on every tab with real values
await tab('terminal');await page.click('#addBtn');await page.waitForTimeout(300);for(const l of rec8){await page.click(`#addList [data-addr="${l}"]`);await page.waitForTimeout(250)}await page.click('#addClose');await page.waitForTimeout(800);
const all=await page.evaluate(()=>[...document.querySelectorAll('#glK .kpi')].map(k=>k.innerText.replace(/\s+/g,' ').trim()));
ok(all.length===8&&all.every(t=>!/n\/a|undefined|NaN/.test(t)),'all the recommended cards draw, with no blanks: '+all.join(' || '));
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
