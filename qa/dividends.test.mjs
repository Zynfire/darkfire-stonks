// Dividend tracker against a snapshot of the real account (Dec 8, 2026): shares worth counts only the shares kept for dividends,
// points payouts are valued, payouts from shares the fund is trading (LSC, extra EWM) are left out everywhere, and the totals add up.
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {serve,handle,STATE,initPrices} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8796,BASE=`http://127.0.0.1:${PORT}`;
const FX=JSON.parse(fs.readFileSync(new URL('./fixtures/dividends-2026-12-08.json',import.meta.url)));
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();
// the list as it was on Dec 8, the day of the snapshot
const PIN='{LOS:7500000,PTS:10000000,IOU:3000000,TCM:1000000,EWM:1000000,GRN:500000,IIL:1000000,TCT:100000,WLT:9000000,FHG:6000000,BAG:9000000,MCS:5250000,MUN:5000000,PRN:3000000,TCI:1500000,TMI:6000000,SYM:1500000}';{const f=path.join(repo,'dashboard/index.html');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace(/const RES0=\{[^}]*\}/,'const RES0='+PIN))}
const html=fs.readFileSync(path.join(repo,'dashboard/index.html'),'utf8'),RES0=JSON.parse(html.match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
const big=n=>{const a=Math.abs(n),s=n<0?'-$':'$';for(const[v,u]of[[1e12,'t'],[1e9,'b'],[1e6,'m'],[1e3,'k']]){const x=a/v;if(x>=1||(v>1e3&&x>=.9995))return s+x.toFixed(x>=99.95?0:x>=9.995?1:2)+u}return s+a.toFixed(0)};
// expected, worked out here independently
const mk=Object.values(FX.market),byA=Object.fromEntries(mk.map(m=>[m.acronym,m])),val=d=>{let m=d.match(/\$\s?([\d,]+)/);if(m)return+m[1].replace(/,/g,'');m=d.match(/^([\d,]+)\s+points?$/i);if(m)return+m[1]*FX.points;m=d.match(/^(\d+)\s*x\s+(.+)$/i);const v=m&&Object.entries(FX.items).find(([k])=>k.toLowerCase()===m[2].toLowerCase());return v?v[1]*+m[1]:null};
// the fund also trades EWM: 215m shares make Torn report 7 blocks, but only the 1m kept shares (1 block) are Evan's
{const e=FX.user[byA.EWM.stock_id];e.total_shares=215350088;e.dividend={...e.dividend,increment:7}}
const kept=(a,m,u)=>{let n=0,left=Math.min(u.total_shares,RES0[a]),c=m.benefit.requirement;while(left>=c){left-=c;c*=2;n++}return n};
let worth=0,yr=0;for(const[a,keep]of Object.entries(RES0)){const m=byA[a];if(!m)continue;const u=FX.user[m.stock_id];if(!u)continue;worth+=Math.min(u.total_shares,keep)*m.current_price;const dv=u.dividend;if(dv&&m.benefit.type!=='passive'){const v=val(m.benefit.description);if(v!=null)yr+=v*Math.min(dv.increment,kept(a,m,u))*365/m.benefit.frequency}}
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.host==='127.0.0.1:'+PORT)return r.continue();
  const J=o=>r.fulfill({status:200,body:JSON.stringify(o),contentType:'application/json'});
  if(u.host==='api.torn.com'){if(u.pathname.startsWith('/user/')&&u.search.includes('selections=stocks'))return J({stocks:FX.user});if(u.pathname.startsWith('/torn/')&&u.search.includes('selections=stocks'))return J({stocks:FX.market});
    if(u.search.includes('selections=items'))return J({items:Object.fromEntries(Object.entries(FX.items).map(([n,v],i)=>[i+1,{name:n,market_value:v}]))});if(u.search.includes('pointsmarket'))return J({pointsmarket:{1:{cost:FX.points-1},2:{cost:FX.points},3:{cost:FX.points},4:{cost:FX.points+5}}});return J({})}
  if(u.host==='tornsy.com'){const[st,b,t]=handle(new URL('/tornsy/'+u.pathname.split('/').pop()+u.search,'http://x'));return r.fulfill({status:st,body:b,contentType:t})}
  return r.abort()});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text()+' @'+(m.location().lineNumber||''))});
await page.goto(BASE+'/repo/dashboard/index.html#terminal');await page.waitForFunction(()=>document.querySelectorAll('#divT tbody tr').length>5,null,{timeout:120000});await page.waitForTimeout(4000);
const K=await page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#divK .kpi')].map(k=>[k.querySelector('span').textContent,k.querySelector('strong').textContent])));
const R=await page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#divT tbody tr')].map(r=>[r.cells[0].innerText.split('\n')[0].trim(),[...r.cells].map(c=>c.innerText.trim())])));
console.log(JSON.stringify(K));
ok(K['Dividend shares worth']===big(worth),`shares worth counts only the kept shares: shows ${K['Dividend shares worth']}, expected ${big(worth)} (all shares would be far more because of the 1.4b IIL trading shares)`);
ok(K['Dividends a month']===big(yr/12),`dividends a month ${K['Dividends a month']} = ${big(yr/12)}`);
ok(K['Yield']===((yr/worth)>=0?'+':'')+(yr/worth*100).toFixed(2)+'%',`yield ${K['Yield']} = ${(yr/worth*100).toFixed(2)}% a year`);
ok(R['PTS']&&R['PTS'][5]===big(100*FX.points),`PTS's 100 points valued at the points price: ${R['PTS']&&R['PTS'][5]}`);
ok(!Object.keys(R).some(k=>/^LSC/.test(k))&&!('From trading shares' in K)&&!/TRADING/.test(await page.evaluate(()=>document.querySelector('[data-pid="p-div"]').innerText)),'stocks held only for trading (LSC) are not listed');
ok(R['EWM'][1]==='1'&&R['EWM'][5]===big(FX.items['Box of Grenades']),`EWM counts only the kept block, not the fund's 7: ${R['EWM'][1]} block, ${R['EWM'][5]}`);ok(R['FHG'][1]==='2'&&R['MCS'][1]==='4'&&R['BAG'][1]==='2','stocks with several kept blocks still show them all');
ok(R['BAG']&&R['BAG'][5]==='–'&&R['MCS']&&R['MCS'][5]==='–','ammo packs and energy (no market value) show a dash');
ok(errs.length===0,'no page errors '+errs.slice(0,2).join(' | '));
await br.close();srv.close();fs.rmSync(repo,{recursive:true,force:true});console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
