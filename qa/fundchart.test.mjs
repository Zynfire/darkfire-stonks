// The fund chart (1H, 1D, 1W, 1M) shows what the fund was really worth: the shares it held then at the prices then, plus cash, with money added marked and
// left out of the gain. Compared with a separate, slower calculation. Run: node qa/fundchart.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8831,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();STATE.holdings={};
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};

// two stocks whose prices are known at every moment: ELT falls all month until the fund buys it, then rises; PTS rises until the fund sells it
const NOW=Math.floor(Date.now()/1e3),LOG0=Date.UTC(2026,11,1)/1e3,day=86400,span=Math.min(10*day,NOW-LOG0-day);
const T1=NOW-Math.round(span*.6),T2=NOW-7200,P0={...STATE.prices};
const px=(a,t)=>a==='ELT'?P0.ELT*(t<T1?1.2-.2*(1-(T1-t)/(40*day)):1+.03*(t-T1)/(NOW-T1)):a==='PTS'?P0.PTS*(t<T1?1+.02*(1-(T1-t)/(40*day)):1.02):P0[a];
const N={PTS:Math.round(400e9/P0.PTS)},sellW=Math.round(N.PTS*px('PTS',T1)*.999),buyN=Math.floor(sellW/px('ELT',T1)),buyW=Math.round(buyN*px('ELT',T1)),addN=Math.floor(8e9/px('ELT',T2)),addW=Math.round(addN*px('ELT',T2));
STATE.prices.ELT=px('ELT',NOW);STATE.prices.PTS=px('PTS',NOW);STATE.holdings={ELT:buyN+addN};
const ownT=T2+600;  // his own dividend shares sold: not the fund's
const FLW={start:LOG0,cash0:0,at:NOW,res:'',flows:[[T1,sellW],[T1+60,-buyW],[T2,-addW]],trades:[[T1,'PTS',-1,N.PTS,sellW,1,1],[T1+60,'ELT',1,buyN,buyW,0,1],[T2,'ELT',1,addN,addW,0,1],[ownT,'BAG',-1,6e6,3e9,3e6,0]],hold:{ELT:buyN+addN},tot:{},money:[],divs:[],names:{}};
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
const ym=new Date().toISOString().slice(0,7),pm=FC.ymAdd(ym,-1),depT=T1+Math.round((T2-T1)/2),DEP=2e9;
const rec={v:1,cur:ym,months:[[pm,390e9,4e9,1.03]],residual:'Darkfire',family:{'39th':true,Darkfire:true},hist:{'39th':[[pm,290e9,293e9],[ym,293e9,null]],Darkfire:[[pm,100e9,101e9],[ym,101e9,null]]},tx:[{id:'d1',ts:depT,ym:new Date(depT*1e3).toISOString().slice(0,7),name:'39th',type:'dep',amt:DEP,fee:0,desc:'x'}],updated:Date.now()-3600e3,settings:{}};
// 39th's 2b arrives and buys nothing until his own 8b buy, which uses it: so his deposit is 8b less 2b
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));
const feed=(ac,iv,limit)=>{const step={m1:60,m5:300,h1:3600,h4:14400}[iv]||86400,n=+limit||500,e=Math.floor(NOW/step)*step;return{data:Array.from({length:n},(_,i)=>{const t=e-(n-1-i)*step,v=px(ac.toUpperCase(),iv==='m1'?t:Math.min(NOW,t+step)).toFixed(6);return iv==='m1'?[t,v,3e11]:[t,v,v,v,v,3e11]})}};
const truth=t=>{const h={PTS:0,ELT:0};let c=0;if(t<T1){h.PTS=N.PTS}else if(t<T1+60)c=sellW;else{h.ELT=buyN;c=sellW-buyW}if(t>=depT)c+=DEP;if(t>=T2){h.ELT+=addN;c=0}return h.PTS*px('PTS',t)+h.ELT*px('ELT',t)+c};
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='tornsy.com'){const iv=u.searchParams.get('interval');if(iv&&iv!=='d1'){return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(feed(u.pathname.split('/').pop(),iv,u.searchParams.get('limit')))})}
    p='/tornsy/'+u.pathname.split('/').pop()+u.search}
  else if(u.host==='api.torn.com')p=u.pathname+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});

await page.goto(BASE+'/repo/dashboard/index.html#fund');await page.waitForFunction(()=>window.__qa&&__qa.IM&&document.querySelector('#win button'),null,{timeout:120000});await page.waitForTimeout(1500);
ok(/because the trade log isn't loaded/.test(await page.textContent('#cNote')),'without the trade log it says what it is showing');
const go=async w=>{await page.evaluate(async([F,w])=>{__qa.FLW=F;[...document.querySelectorAll('#win button')].find(b=>b.textContent.trim()===w).click()},[FLW,w]);await page.waitForFunction(w=>__qa.intra&&__qa.intra.w===w&&__qa.intra.real&&__qa.intra.d.length&&/from your trade log/.test(document.querySelector('#cNote').textContent),w,{timeout:60000});await page.waitForTimeout(500);return page.evaluate(()=>({d:__qa.intra.d,real:!!__qa.intra.real,note:document.querySelector('#cNote').textContent,dep:document.querySelectorAll('#chart .dep').length,depT:[...document.querySelectorAll('#chart .depT')].map(x=>x.textContent),stroke:[...document.querySelectorAll('#chart path')].at(-1).getAttribute('stroke'),bad:/NaN|Infinity/.test(document.querySelector('#chart').innerHTML),out:[...document.querySelectorAll('#chart text')].filter(x=>{const b=x.getBoundingClientRect(),s=document.querySelector('#chart').getBoundingClientRect();return b.right>s.right+1||b.left<s.left-1}).length,all:document.querySelector('#chart').textContent}))};
const own=addW-(sellW-buyW)-DEP;
for(const w of ['1H','1D','1W','1M']){const v=await go(w);const off=Math.max(...v.d.filter(([t])=>Math.abs(t-T1)>120&&Math.abs(t-T2)>1).map(([t,x])=>Math.abs(x/truth(t)-1)));
 ok(v.real&&v.d.length>=(w==='1M'?20:50)&&off<2e-4,`${w}: every point is the fund's real value then (${v.d.length} points, worst off by ${(off*100).toFixed(4)}%)`);ok(!v.bad&&!v.out&&!/What you paid/.test(v.all),`  drawn cleanly, no "What you paid" line`);
 const inR=T2>v.d[0][0],t0=v.d[0][0],gain=truth(NOW)-truth(t0)-(inR?own:0)-(depT>t0?DEP:0),g=(v.note.match(/([+-])\$([\d.]+)(m|b) gained/)||[]),got=(g[1]==='-'?-1:1)*g[2]*(g[3]==='b'?1e9:1e6);
 ok(Math.abs(got-gain)<Math.max(1.5e8,Math.abs(gain)*.02),`  gain leaves out the money added: ${v.note.slice(0,150)} (want ${(gain/1e9).toFixed(2)}b)`);ok((v.stroke==='var(--up)')===(gain>=0),'  green when the fund gained, even with money added or taken out');
 if(w!=='1H')ok(v.dep>=1&&v.depT.some(x=>/added/.test(x)),`  money added is marked: ${v.depT.join(', ')}`)}
await page.setViewportSize({width:440,height:900});await page.waitForTimeout(600);const ph=await go('1M');ok(!ph.out&&!ph.bad,'phone: nothing runs off the chart: '+ph.depT.join(', '));
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
