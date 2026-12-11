// Private-investor fee on screen: existing investors become 39th family, a new investor recorded without the box ticked is a private investor
// (Management fee card, box unticked), ticking the box makes them family, and a private link shows the fee and the statement line.
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8797,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors/p'),{recursive:true});STATE.repo=repo;initPrices();STATE.holdings={ELT:9e8,LSC:3e8,IIL:1.4e9};
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
const ym=new Date().toISOString().slice(0,7),now=Math.floor(Date.now()/1e3);
const rec={v:1,cur:ym,months:[['2026-11',570e9,5.7e9,1]],residual:'Darkfire',hist:{'39th':[['2026-11',396e9,400e9],[ym,400e9,null]],NDG:[['2026-11',148.5e9,150e9],[ym,150e9,null]],Darkfire:[['2026-11',24.75e9,25e9],[ym,25e9,null]]},tx:[],updated:Date.now()-3600e3,settings:{}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));
// a private investor's link, after a month with a fee
const P={v:1,cur:ym,months:[['2026-11',600e9,12e9,2]],residual:'Darkfire',family:{'39th':true,Darkfire:true},hist:{Newbie:[['2026-11',10e9,10.18e9,20e6],[ym,10.18e9,null]]},tx:[]};const tok='testtoken123';
fs.writeFileSync(path.join(repo,`investors/p/${await FC.fileId(tok)}.json`),JSON.stringify(await FC.lock(FC.personal(P,'Newbie'),tok)));
fs.writeFileSync(path.join(repo,'investors/fund.json'),JSON.stringify(FC.fundAgg(P)));
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(location.pathname.includes('/dashboard/')&&!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  if(u.host==='raw.githubusercontent.com'&&u.pathname.endsWith('/live/live.json'))return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({cur:'2026-12',roi:0.012,gain:0,base:1,v:1,at:Date.now(),keyok:true})});
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message+' @ '+(e.stack||'').split('\n').slice(1,3).join(' ')));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text()+' @'+JSON.stringify(m.location()))});
await page.goto(BASE+'/repo/dashboard/index.html#investors');await page.waitForFunction(()=>document.querySelectorAll('#recInv option').length>=2,null,{timeout:120000});await page.waitForTimeout(2500);
let fam=await page.evaluate(()=>__qa.DATA.family);ok(fam&&fam['39th']===true&&fam.NDG===true,'everyone already in the fund is marked 39th family: '+JSON.stringify(fam));
// record a new private investor
await page.fill('#recNew','Newbie');await page.fill('#recText','19:20:00 - 09/12/26 You were sent $10,000,000,000 from Newbie');await page.click('#recParse');await page.waitForTimeout(300);
ok(!(await page.isChecked('#recFam')),'the 39th family box starts unticked for a new investor');await page.click('#recApply');await page.waitForTimeout(800);await page.waitForFunction(()=>document.querySelector('tr[data-inv="Newbie"]'),null,{timeout:20000}).catch(async()=>console.log('no Newbie row:',JSON.stringify(await page.evaluate(()=>({people:__qa.IM&&__qa.IM.people.map(p=>p.n+':'+Math.round(p.bal/1e9)),rows:[...document.querySelectorAll('tr[data-inv]')].map(t=>t.dataset.inv),tx:__qa.DATA.tx.map(t=>t.name+' '+t.type+' '+t.amt+' '+t.ym)})))));
fam=await page.evaluate(()=>__qa.DATA.family);ok(fam.Newbie===false,'Newbie recorded as a private investor');
const card=async n=>{await page.evaluate(n=>{const t=document.querySelector(`tr[data-inv="${n}"]`);t&&t.click()},n);await page.waitForTimeout(600);return page.evaluate(()=>({k:[...document.querySelectorAll('#invDK .kpi')].map(k=>k.querySelector('span').textContent+': '+k.querySelector('strong').textContent).find(x=>/Management fee/.test(x)),box:document.querySelector('#invFam').checked,name:document.querySelector('#invName').textContent}))};
const famCol=await page.evaluate(()=>{const h=[...document.querySelectorAll('#invT thead th')].map(t=>t.textContent.replace(/[▲▼]/g,'').trim()),i=h.indexOf('39th Family');return{i,v:Object.fromEntries([...document.querySelectorAll('#invT tbody tr[data-inv]')].map(r=>[r.dataset.inv,i>=0&&r.cells[i]?r.cells[i].innerText.trim():null]))}});
ok(famCol.i>=0&&famCol.v['39th']==='Yes'&&famCol.v.Newbie==='No','investors table has a 39th Family column: '+JSON.stringify(famCol.v));
let c=await card('Newbie');ok(c.name==='Newbie'&&/10% of gains/.test(c.k||'')&&!c.box,'Newbie: '+JSON.stringify(c));
c=await card('39th');ok(/None/.test(c.k||'')&&c.box,'39th: '+JSON.stringify(c));
await card('Newbie');await page.click('#invFam');await page.waitForTimeout(600);c=await card('Newbie');fam=await page.evaluate(()=>__qa.DATA.family);
ok(fam.Newbie===true&&/None/.test(c.k||'')&&c.box,'ticking the box makes Newbie family: '+JSON.stringify(c));
// the private link
const p2=await ctx.newPage();p2.on('pageerror',e=>errs.push('link: '+e.message));await p2.goto(BASE+'/repo/index.html#'+tok);await p2.waitForFunction(()=>/account/i.test(document.querySelector('#invName')?.textContent||''),null,{timeout:60000});await p2.waitForTimeout(1500);
const L=await p2.evaluate(()=>({k:[...document.querySelectorAll('#invDK .kpi')].map(k=>k.innerText.replace(/\s+/g,' ')).find(x=>/Management fee/.test(x)),stmt:document.querySelector('#stmt')?.innerText.replace(/\s+/g,' ')}));
ok(/10% of gains/.test(L.k||'')&&/\$20\.0m/.test(L.k||''),'private link shows the fee and what was paid: '+L.k);
ok(/After the 10% management fee \(\$20\.0m\)/.test(L.stmt||''),'statement shows the fee line: '+(L.stmt||'').slice(0,160));
const join=async u=>{const q=await ctx.newPage();await q.goto(BASE+u);await q.waitForFunction(()=>document.querySelectorAll('#ik .kpi').length>=3,null,{timeout:60000});await q.waitForTimeout(800);const r=await q.evaluate(()=>({items:[...document.querySelectorAll('#howSec .intro-g li')].filter(l=>!l.hidden&&l.offsetParent).map(l=>l.innerText.replace(/\s+/g,' ').trim()),kpis:[...document.querySelectorAll('#ik .kpi')].map(k=>k.innerText)}));await q.close();return r};
const pub=await join('/repo/index.html');ok(!pub.items.some(x=>/How to join/i.test(x))&&!pub.kpis.some(x=>/How to join/i.test(x)),'public page: How to join is gone: '+pub.items.map(x=>x.slice(0,25)).join(' | '));
{const q=await ctx.newPage();await q.goto(BASE+'/repo/index.html');await q.waitForSelector('#howSec li');const d=await q.evaluate(()=>{const l=[...document.querySelectorAll('#howSec li')].find(x=>/Deposit or withdraw/.test(x.innerText));const a=l&&l.querySelector('a');return{t:l&&l.innerText.replace(/\s+/g,' '),href:a&&a.href,vis:!!(a&&a.offsetParent),col:a&&getComputedStyle(a).color}});await q.close();
{const q=await ctx.newPage();await q.goto(BASE+'/repo/index.html');await q.waitForSelector('#howSec li');const s=await q.evaluate(()=>([...document.querySelectorAll('#howSec li')].find(x=>/Same return for everyone/.test(x.innerText))||{}).innerText);await q.close();
ok(/by the same percentage\. Minimum balance of \$1 billion\.$/.test((s||'').replace(/\s+/g,' ').trim()),'public page: Same return card says the $1 billion minimum: '+s)}
ok(/Earnings are calculated based on your lowest monthly balance, the same way as the Cayman Bank\. Withdrawals are subject to Torn's 0\.1% sell fee\./.test(d.t||'')&&d.href==='https://wiki.torn.com/wiki/Cayman_Islands'&&d.vis,'public page: deposit card explains the Cayman rule and links the wiki: '+JSON.stringify(d))}
const sec=await join('/repo/index.html#'+tok);ok(!sec.items.some(x=>/How to join/i.test(x)),'private links leave How to join out');
{const q=await ctx.newPage();await q.goto(BASE+'/repo/index.html#'+tok);await q.waitForFunction(()=>document.querySelectorAll('#invDK .kpi').length>=4,null,{timeout:60000});await q.waitForTimeout(800);
const r=await q.evaluate(()=>({bal:document.querySelector('#invDK .kpi').innerText.replace(/\s+/g,' '),mo:[...document.querySelectorAll('#invFlows tbody tr')].map(t=>t.innerText.replace(/\s+/g,' '))[0]||''}));await q.close();
ok(/^Balance \$[\d.]+[kmbt]? ([+-]\$[\d.]+[kmbt]? net gain this month|This month's gain posts at month end)$/i.test(r.bal)&&!/of the fund/i.test(r.bal),'private link: Balance card shows this month\'s net gain: '+r.bal);
const g=(r.bal.match(/([+-]\$[\d.]+[kmbt]?) net gain/)||[])[1];ok(g==='+$110m','private link: live month takes the 10% fee for a non-family investor (10.18b x 1.2% = 122m gross, 110m net): '+g);ok(!!g&&r.mo.includes(g)||/at month end/.test(r.mo),'private link: Balance gain matches this month row ('+g+' vs '+r.mo+')');}
ok(errs.length===0,'no page errors '+errs.slice(0,3).join(' | '));
await br.close();srv.close();fs.rmSync(repo,{recursive:true,force:true});console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
