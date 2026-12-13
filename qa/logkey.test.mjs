// Trade log key: a second key in the API key dialog; checks it against Torn's log and never touches the main key. Run: node qa/logkey.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',LOGKEY='LOGKEYLOGKEYLOG1',PORT=8805,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();STATE.holdings={ELT:9e8};
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};const logCalls=[];
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com'&&u.pathname==='/v2/user/log'){const k=u.searchParams.get('key');logCalls.push(k);
    return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(k===LOGKEY?{log:[{id:'a',timestamp:1,details:{id:5511,title:'Stock market sell',category:'Stock market'},data:{}},{id:'b',timestamp:2,details:{id:1,title:'Gym train',category:'Gym'},data:{}}]}:{error:{code:16,error:'Access level of this key is not high enough'}})})}
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});
await page.goto(BASE+'/repo/dashboard/index.html#picks');await page.waitForSelector('#keyBtn');await page.waitForTimeout(1500);
await page.click('#keyBtn');ok(await page.isVisible('#logKeyIn'),'the API key dialog has a Trade log key box');
await page.fill('#logKeyIn','BADKEYBADKEYBAD1');await page.click('#logSave');await page.waitForFunction(()=>!/Checking/.test(document.querySelector('#logMsg').textContent));
ok(/Access level/.test(await page.textContent('#logMsg'))&&!((await page.evaluate(()=>localStorage.getItem('tst_logkey')||''))).includes('BAD'),'a key that can\'t read the log is refused, with Torn\'s reason, and not saved: '+await page.textContent('#logMsg'));
await page.fill('#logKeyIn',LOGKEY);await page.click('#logSave');await page.waitForFunction(()=>!/Checking/.test(document.querySelector('#logMsg').textContent));
const st=await page.evaluate(()=>({msg:document.querySelector('#logMsg').textContent,log:JSON.parse(localStorage.getItem('tst_logkey')),main:JSON.parse(localStorage.getItem('tst_key')),shown:document.querySelector('#logKeyIn').value}));
ok(/Works\. Read 2 recent log entries, 1 of them stock trades/.test(st.msg),'a working key: '+st.msg);
ok(st.log===LOGKEY&&st.main===KEY,'saved as its own key; the main key is unchanged');
ok(!st.shown.includes(LOGKEY),'the key is hidden after saving');
await page.click('#logClear');ok(await page.evaluate(()=>localStorage.getItem('tst_logkey'))==='""','Forget it removes it');
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
