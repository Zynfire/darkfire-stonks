// "Withdraw everything": the button shows the exact amount to send; sending it and pasting the trade line empties the account,
// the sell fee is the investor's, this month's gains stay in the fund (lowest-balance rule), and nobody else pays for it. Run: node qa/wdall.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8799,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors/p'),{recursive:true});STATE.repo=repo;initPrices();STATE.holdings={ELT:9e8,LSC:3e8,IIL:1.4e9};
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
const ym=new Date().toISOString().slice(0,7),ROI=0.012;
const rec={v:1,cur:ym,months:[['2026-11',570e9,5.7e9,1]],residual:'Darkfire',family:{'39th':true,NDG:true,Darkfire:true},hist:{'39th':[['2026-11',396e9,400e9],[ym,400e9,null]],NDG:[['2026-11',148.5e9,150e9],[ym,150e9,null]],Darkfire:[['2026-11',24.75e9,25e9],[ym,25e9,null]]},tx:[],updated:Date.now()-3600e3,settings:{}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  if(u.host==='raw.githubusercontent.com'&&u.pathname.endsWith('/live/live.json'))return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({cur:ym,roi:ROI,gain:0,base:1,v:1,at:Date.now(),keyok:true})});
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});
await page.goto(BASE+'/repo/dashboard/index.html#investors');await page.waitForFunction(()=>document.querySelector('tr[data-inv="NDG"]')&&__qa.IM,null,{timeout:120000});await page.waitForTimeout(2000);
const open=async n=>{await page.evaluate(n=>document.querySelector(`tr[data-inv="${n}"]`).click(),n);await page.waitForTimeout(500)};
await open('Darkfire');ok(await page.isHidden('#invWdAll'),'no Withdraw everything button on your own Darkfire account');
await open('NDG');ok(await page.isVisible('#invWdAll'),'NDG has a Withdraw everything button');
const bal=await page.evaluate(()=>__qa.IM.people.find(p=>p.n==='NDG').bal);
await page.click('#invWdAll');await page.waitForTimeout(300);
const box=await page.evaluate(()=>({amt:document.querySelector('#invWdAmt')?.textContent,txt:document.querySelector('#invWdBox').innerText.replace(/\s+/g,' ')}));
const send=+box.amt.replace(/[$,]/g,'');console.log('box:',box.txt);
ok(send===Math.floor(150e9*.999),`amount to send is his money minus the 0.1% sell fee: ${box.amt} (balance shown ${(bal/1e9).toFixed(2)}b includes ${((bal-150e9)/1e9).toFixed(2)}b of gains so far)`);
ok(/gains so far .* stay in the fund/.test(box.txt)&&/lowest balance/.test(box.txt),'it says this month\'s gains stay in the fund (lowest-balance rule)');
await page.click('#invWdClose');await page.waitForTimeout(200);ok(await page.isHidden('#invWdBox'),'Close hides it');
// you send it and paste the trade line
const d=new Date(),line=`${String(d.getUTCHours()).padStart(2,'0')}:00:00 - ${String(d.getUTCDate()).padStart(2,'0')}/${String(d.getUTCMonth()+1).padStart(2,'0')}/${String(d.getUTCFullYear()).slice(2)} You traded $${send.toLocaleString('en-US')} to NDG [view]`;
await page.fill('#recText',line);await page.click('#recParse');await page.waitForTimeout(400);await page.click('#recApply');await page.waitForTimeout(1200);
const st=await page.evaluate(()=>{const t=__qa.DATA.tx.filter(x=>x.name==='NDG'),p=__qa.IM.people.find(p=>p.n==='NDG');return{t,bal:p.bal,active:p.active,btn:wdAllAmt(p)!==null,o:p.o&&{s:p.o.start,d1:p.o.dep1,d:p.o.dep,wd:p.o.wd,fee:p.o.fee},sel:document.querySelector('#invName').textContent,detail:!document.querySelector('#invDetailP').hidden}});console.log('after:',JSON.stringify(st));
const tot=st.t.reduce((a,x)=>a+x.amt+x.fee,0);
ok(st.t.length===1&&Math.abs(tot-150e9)<=2,`recorded ${st.t.map(x=>'$'+x.amt.toLocaleString('en-US')+' + fee $'+x.fee.toLocaleString('en-US')).join(', ')} = all of his ${150}b`);
ok(st.bal<1e6&&!st.active,'NDG\'s balance is now zero: '+st.bal);
ok(!st.btn,'nothing left to withdraw, so NDG gets no button');
// month end: stocks earn ROI on everything, but his 150b (plus the fee) left mid-month
const D=await page.evaluate(()=>JSON.parse(JSON.stringify(__qa.DATA)));
const r1=ROI,V=(575e9*(1+r1/2)-150e9)*(1+r1)/(1+r1/2);  // up r1/2 when he left, r1 over the month
const b=FC.monthState(D,null).work,g=V-b;FC.closeMonth(D,g/b,g,V);
const nx=Object.values(D.hist).flatMap(h=>h.map(r=>r[0])).sort().at(-1),e=n=>(D.hist[n].find(r=>r[0]===nx)||[0,0])[1];
console.log(`month end: NDG ${e('NDG')}, 39th ${(e('39th')/1e9).toFixed(3)}b, Darkfire ${(e('Darkfire')/1e9).toFixed(3)}b, fund ${(V/1e9).toFixed(3)}b`);
ok(e('NDG')===0,'NDG ends the month at zero, not owed anything and not owing');
ok(Math.abs(e('39th')+e('Darkfire')-V)<2&&e('39th')>=400e9*(1+r1)-1&&e('Darkfire')>=25e9*(1+r1)-1,'everyone else gets at least the full month\'s return: nobody pays his fee');
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
