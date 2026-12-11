// Record deposits: pasting Torn log lines (incl. trade lines) reads them straight away; dropping a screenshot anywhere on the panel starts reading it.
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8795,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();
const FUNDCORE=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
STATE.holdings={ELT:9e8,LSC:3e8,IIL:1.4e9};
const ym=new Date().toISOString().slice(0,7),now=Math.floor(Date.now()/1e3);
const rec={v:1,cur:ym,months:[],hist:{'39th':[],NDG:[]},tx:[{id:'a',ts:now-86400*3,ym,name:'39th',type:'dep',amt:5e9,fee:0,desc:'seed'},{id:'b',ts:now-86400*3,ym,name:'NDG',type:'dep',amt:2e9,fee:0,desc:'seed'}],shellPlayers:{jdwv:'H'},updated:Date.now()-3600e3,settings:{}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FUNDCORE.lock(rec,KEY)));
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message+' @ '+(e.stack||'').split('\n').slice(1,3).join(' ')));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text()+' @'+(m.location().lineNumber||''))});
await page.goto(BASE+'/repo/dashboard/index.html#investors');try{await page.waitForFunction(()=>document.querySelectorAll('#recInv option').length>=2,null,{timeout:60000})}catch(e){console.log('DEBUG',errs,await page.evaluate(()=>({opts:document.querySelector('#recInv')?.outerHTML.slice(0,200),msg:document.body.innerText.slice(0,300)})));throw e}await page.waitForTimeout(2000);
const rows=()=>page.evaluate(()=>[...document.querySelectorAll('#recPrev tbody tr')].map(r=>(r.innerText+' '+[...r.querySelectorAll('input,select')].map(i=>i.type==='checkbox'?(i.checked?'on':'off'):i.value).join(' ')).replace(/\s+/g,' ').trim()));
// paste the exact line from the Torn log
await page.locator('#recText').focus();
await page.evaluate(()=>{const t=document.querySelector('#recText'),dt=new DataTransfer();dt.setData('text/plain','19:14:39 - 08/12/26 JDWV traded $1,000,000,000 to you [view]');const e=new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true});if(t.dispatchEvent(e)){t.value='19:14:39 - 08/12/26 JDWV traded $1,000,000,000 to you [view]'}});
await page.waitForTimeout(800);let R=await rows();const msg=await page.evaluate(()=>document.querySelector('#recMsg').textContent);
ok(R.length===1&&/1\.00b|1,000,000,000/.test(R[0])&&/JDWV/.test(R[0]),'pasted trade line is read straight away: '+JSON.stringify(R)+' / '+msg);
const sel=await page.evaluate(()=>({inv:document.querySelector('#recInv').value,shell:document.querySelector('#recShell').value}));
ok(sel.inv==='39th'&&sel.shell==='H','known player goes to 39th with their shell (Healers): '+JSON.stringify(sel));
// other log lines
await page.fill('#recText','19:20:00 - 08/12/26 You were sent $500,000,000 from NDG\n19:21:00 - 08/12/26 You traded $250,000,000 to NDG [view]');await page.click('#recParse');await page.waitForTimeout(400);R=await rows();
ok(R.length===2&&/DEPOSIT|Deposit/i.test(R[0])&&/WITHDRAW|Withdraw/i.test(R[1]),'sent-money and trade-out lines read as a deposit and a withdrawal: '+JSON.stringify(R));
// drop a screenshot on the text box (not just the small drop zone)
const png=fs.readFileSync(process.env.PNG||'/home/claude/darkfire-stonks/icons/icon-512.png').toString('base64');
await page.evaluate(async b64=>{const bin=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)),f=new File([bin],'trade.png',{type:'image/png'}),dt=new DataTransfer();dt.items.add(f);
  const t=document.querySelector('#recText');for(const ty of ['dragenter','dragover','drop'])t.dispatchEvent(new DragEvent(ty,{dataTransfer:dt,bubbles:true,cancelable:true}))},png);
await page.waitForTimeout(1500);const shot=await page.evaluate(()=>({img:!document.querySelector('#recShotImg').hidden,msg:document.querySelector('#recShotMsg').textContent}));
ok(shot.img,'screenshot dropped on the text box is taken: '+shot.msg.slice(0,80));
ok(errs.length===0,'no page errors '+errs.slice(0,2).join(' | '));
await br.close();srv.close();fs.rmSync(repo,{recursive:true,force:true});console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
