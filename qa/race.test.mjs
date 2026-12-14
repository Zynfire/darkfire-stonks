// Two saves at once: the dashboard saving the records while the job closes the month (or another device saves). A small fake of
// GitHub's commit API lets the other save land in the middle of the dashboard's save. The dashboard must not write its copy over it.
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8813,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
STATE.holdings={ELT:9e8,LSC:3e8,IIL:1.4e9};
const ym=new Date().toISOString().slice(0,7),now=Math.floor(Date.now()/1e3);
const rec={v:1,cur:ym,months:[],residual:'Darkfire',hist:{'39th':[],NDG:[],Darkfire:[]},tx:[{id:'a',ts:now-86400*3,ym,name:'39th',type:'dep',amt:5e9,fee:0,desc:'seed'},{id:'b',ts:now-86400*3,ym,name:'NDG',type:'dep',amt:2e9,fee:0,desc:'seed'}],updated:Date.now()-3600e3,settings:{}};
let REMOTE=JSON.stringify(await FC.lock(rec,KEY));fs.writeFileSync(path.join(repo,'investors/records.json'),REMOTE);
// fake GitHub: one branch, commits apply the files they carry; a ref update must be a fast-forward
let HEAD='c0',n=0,race=null;const commits={c0:{tree:'t0',files:{}}},trees={};
const gh=async(r,u)=>{const p=u.pathname.replace('/repos/Zynfire/darkfire-stonks',''),m=r.request().method(),body=r.request().postData()?JSON.parse(r.request().postData()):null;const J=(o,st=200)=>r.fulfill({status:st,contentType:'application/json',body:JSON.stringify(o)});
  if(p==='/contents/investors/records.json')return r.fulfill({status:200,contentType:'application/json',body:REMOTE});
  if(p==='/git/ref/heads/main')return J({object:{sha:HEAD}});
  if(p.startsWith('/git/commits/'))return J({tree:{sha:commits[p.split('/').pop()].tree}});
  if(p.startsWith('/git/trees/'))return J({tree:[]});
  if(p==='/git/trees'&&m==='POST'){const id='t'+(++n);trees[id]=body.tree;if(race){const f=race;race=null;await f()}return J({sha:id})}
  if(p==='/git/commits'&&m==='POST'){const id='c'+(++n);commits[id]={tree:body.tree,parent:body.parents[0]};return J({sha:id})}
  if(p==='/git/refs/heads/main'&&m==='PATCH'){const c=commits[body.sha];if(c.parent!==HEAD)return J({message:'Update is not a fast forward'},422);HEAD=body.sha;const f=trees[c.tree].find(x=>x.path==='investors/records.json');if(f)REMOTE=f.content;return J({object:{sha:HEAD}})}
  return J({message:'not faked: '+m+' '+p},404)};
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k));if(!localStorage.getItem('tst_gh'))localStorage.setItem('tst_gh',JSON.stringify('ghp_fake'))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.github.com')return gh(r,u);
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});
await page.goto(BASE+'/repo/dashboard/index.html#investors');await page.waitForFunction(()=>window.__qa&&__qa.DATA&&!__qa.DATA.empty&&__qa.DATA.tx&&__qa.DATA.tx.length>=2,null,{timeout:60000});await page.waitForTimeout(2500);
const remote=async()=>FC.unlock(JSON.parse(REMOTE),KEY);
// 1. a plain save goes through
await page.evaluate(()=>{__qa.DATA.tx.push({id:'u1',ts:Math.floor(Date.now()/1e3),ym:__qa.DATA.cur,name:'NDG',type:'dep',amt:1e9,fee:0,desc:'first change'});__qa.DATA.updated=Date.now();__qa.saveData();localStorage.setItem('tst_recDirty','true')});
let res=await page.evaluate(()=>__qa.publishNow('test 1'));let R=await remote();
ok(res===true&&R.tx.some(t=>t.id==='u1'),'a save with nobody else saving goes through');
// 2. another save (the job, or another device) lands in the middle of this browser's save: both are kept
await page.evaluate(()=>{__qa.DATA.tx.push({id:'u2',ts:Math.floor(Date.now()/1e3),ym:__qa.DATA.cur,name:'NDG',type:'dep',amt:2e9,fee:0,desc:'second change'});__qa.DATA.tx=__qa.DATA.tx.filter(t=>t.id!=='a');__qa.DATA.updated=Date.now();__qa.saveData();localStorage.setItem('tst_recDirty','true')});
race=async()=>{const D=await remote();D.tx.push({id:'job',ts:Math.floor(Date.now()/1e3),ym:D.cur,name:'Darkfire',type:'dep',amt:3e9,fee:0,desc:'saved by the job or another device'});D.updated=Date.now()+5000;REMOTE=JSON.stringify(await FC.lock(D,KEY));const id='c'+(++n);commits[id]={tree:'tj',parent:HEAD};HEAD=id};
res=await page.evaluate(()=>__qa.publishNow('test 2'));R=await remote();let msg=await page.evaluate(()=>__qa.pubMsg);
ok(R.tx.some(t=>t.id==='job'),'a save that lands mid-save is not written over');
ok(R.tx.some(t=>t.id==='u2')&&!R.tx.some(t=>t.id==='a'),'  and this browser\'s new entry and its deletion are saved on top of it: '+R.tx.map(t=>t.id).join(','));
for(let i=0;i<20&&!/kept and added/.test(msg);i++){await page.waitForTimeout(500);msg=await page.evaluate(()=>__qa.pubMsg)}
ok(res===true&&/kept and added/.test(msg),'  and it says so: '+msg);

// 3. the background sync finds a newer save (another device added an entry and deleted one) while this browser has an unsaved entry
await page.evaluate(()=>{__qa.DATA.tx.push({id:'u3',ts:Math.floor(Date.now()/1e3),ym:__qa.DATA.cur,name:'NDG',type:'dep',amt:4e9,fee:0,desc:'third change'});__qa.DATA.updated=Date.now();__qa.saveData();localStorage.setItem('tst_recDirty','true');localStorage.setItem('tst_pubDirty','true')});
{const D=await remote();D.tx=D.tx.filter(t=>t.id!=='b');D.tx.push({id:'dev2',ts:Math.floor(Date.now()/1e3),ym:D.cur,name:'NDG',type:'dep',amt:5e9,fee:0,desc:'from another device'});D.updated=Date.now()+60000;REMOTE=JSON.stringify(await FC.lock(D,KEY));HEAD='c'+(++n);commits[HEAD]={tree:'tj',parent:'x'}}
await page.waitForFunction(()=>__qa.DATA.tx.some(t=>t.id==='dev2'),null,{timeout:40000}).catch(()=>{});
const L=await page.evaluate(()=>__qa.DATA.tx.map(t=>t.id));
ok(L.includes('u3')&&L.includes('dev2')&&!L.includes('b'),'background sync: the unsaved entry stays, the other device\'s entry arrives, its deletion is respected: '+L.join(','));
await page.waitForTimeout(6000);R=await remote();
ok(R.tx.some(t=>t.id==='u3')&&R.tx.some(t=>t.id==='dev2')&&!R.tx.some(t=>t.id==='b'),'  and it all gets saved: '+R.tx.map(t=>t.id).join(','));
// 4. merging rules on their own
{const C=new Function(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/function mergeMine[\s\S]*?\n  return n\}/)[0]+';return mergeMine')();
 const tx=(id,amt,ym='2027-01')=>({id,ts:1,ym,name:'X',type:'dep',amt,fee:0});
 let base={tx:[tx('p',1),tx('q',2)]},mine={tx:[tx('p',10),tx('q',2),tx('new',3,'2026-12')]},rem={cur:'2027-01',tx:[tx('p',1),tx('q',20)]};C(rem,mine,base);
 ok(rem.tx.find(t=>t.id==='p').amt===10&&rem.tx.find(t=>t.id==='q').amt===20&&rem.tx.find(t=>t.id==='new').ym==='2027-01','merge: my edit applies, the other save\'s edit stays, a new entry from a closed month goes into the current one');
 base={tx:[tx('p',1)]};mine={tx:[]};rem={cur:'2027-01',tx:[tx('p',5)]};C(rem,mine,base);ok(rem.tx.length===1,'merge: deleting an entry the other save just changed keeps their version');
 base={tx:[tx('p',1)],family:{A:true}};mine={tx:[tx('p',1)],family:{A:false,B:true}};rem={cur:'2027-01',tx:[tx('p',1)],family:{A:true,C:true}};C(rem,mine,base);ok(rem.family.A===false&&rem.family.B===true&&rem.family.C===true,'merge: 39th family ticks merge both ways')}
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
