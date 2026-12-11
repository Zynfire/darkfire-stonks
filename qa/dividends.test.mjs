// Dividend tracker against a snapshot of the real account (Dec 8, 2026): shares worth counts only the shares kept for dividends,
// points payouts are valued, stocks held for trading that pay out (LSC) are listed separately, and the totals add up.
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {serve,handle,STATE,initPrices} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8796,BASE=`http://127.0.0.1:${PORT}`;
const FX=JSON.parse(fs.readFileSync(new URL('./fixtures/dividends-2026-12-08.json',import.meta.url)));
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();
const html=fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8'),RES0=JSON.parse(html.match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
const big=n=>{const a=Math.abs(n),s=n<0?'-$':'$';for(const[v,u]of[[1e12,'t'],[1e9,'b'],[1e6,'m'],[1e3,'k']]){const x=a/v;if(x>=1||(v>1e3&&x>=.9995))return s+x.toFixed(x>=99.95?0:x>=9.995?1:2)+u}return s+a.toFixed(0)};
// expected, worked out here independently
const mk=Object.values(FX.market),byA=Object.fromEntries(mk.map(m=>[m.acronym,m])),val=d=>{let m=d.match(/\$\s?([\d,]+)/);if(m)return+m[1].replace(/,/g,'');m=d.match(/^([\d,]+)\s+points?$/i);if(m)return+m[1]*FX.points;m=d.match(/^(\d+)\s*x\s+(.+)$/i);const v=m&&Object.entries(FX.items).find(([k])=>k.toLowerCase()===m[2].toLowerCase());return v?v[1]*+m[1]:null};
let worth=0,yr=0,tyr=0;for(const[a,keep]of Object.entries(RES0)){const m=byA[a];if(!m)continue;const u=FX.user[m.stock_id];if(!u)continue;worth+=Math.min(u.total_shares,keep)*m.current_price;const dv=u.dividend;if(dv&&m.benefit.type!=='passive'){const v=val(m.benefit.description);if(v!=null)yr+=v*dv.increment*365/m.benefit.frequency}}
for(const u of Object.values(FX.user)){const m=FX.market[u.stock_id];if(!m||RES0[m.acronym]>0||!u.dividend||m.benefit.type==='passive')continue;const v=val(m.benefit.description);if(v!=null)tyr+=v*u.dividend.increment*365/m.benefit.frequency}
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
const lsc=Object.keys(R).find(k=>k.startsWith('LSC'));ok(lsc&&/TRADING/.test(lsc)&&R[lsc][5]===big(6*FX.items['Lottery Voucher']),`LSC listed as a trading-share payout: ${lsc} ${R[lsc]&&R[lsc][5]}`);
ok((K['From trading shares']||'').startsWith(big(tyr/12)),`from trading shares ${K['From trading shares']} = ${big(tyr/12)} a month`);
ok(R['BAG']&&R['BAG'][5]==='–'&&R['MCS']&&R['MCS'][5]==='–','ammo packs and energy (no market value) show a dash');
ok(errs.length===0,'no page errors '+errs.slice(0,2).join(' | '));
await br.close();srv.close();fs.rmSync(repo,{recursive:true,force:true});console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
