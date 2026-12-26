// Current holdings panel (Terminal, above Today's targets): lots, ranges, modes and numbers against answers worked out here.
// The account copies the real shape: several purchases per stock, old dividend shares mixed in, one purchase made today.
// Run: node qa/holdings.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle,idOf} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8823,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
// this account still keeps 1m EWM for dividends (the built-in list no longer does, since Dec 24)
{const f=path.join(repo,'dashboard/index.html');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace(/const RES0=\{/,'const RES0={EWM:1000000,'))}
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
const DAY=86400,now=Math.floor(Date.now()/1e3),today0=Math.floor(now/DAY)*DAY,sinceMid=now-today0;
const ym=new Date().toISOString().slice(0,7),pm=FC.ymAdd(ym,-1);
const LAYOUT={order:{'sg-picks':['p-trades','m-hold','p-rank','p-stats','p-bt','p-vs','p-model','p-res']},hidden:[],collapsed:['p-res'],theme:'neon',compact:false,v3:true,v4:true,v5:true,v6:true,v7:true};  // Evan's real saved order, from before this panel existed
const rec={v:1,cur:ym,months:[[pm,404e9,2e9,0.495]],residual:'Darkfire',family:{'39th':true,Darkfire:true},hist:{'39th':[[pm,303e9,304.5e9],[ym,304.5e9,null]],Darkfire:[[pm,101e9,101.5e9],[ym,101.5e9,null]]},tx:[],updated:Date.now()-3600e3,settings:{tst_layout:{v:LAYOUT,t:5}}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));
// one continuous made-up price per stock, so every interval agrees with every other
const base={MCS:830,IST:536,EWM:289},wob=(a,t)=>{const k={MCS:1,IST:2,EWM:3}[a],x=t/DAY;return base[a]*(1+.012*Math.sin(x/1.9+k)+.004*Math.sin(x*5.1+k*2)+.0006*(x-20800)*(k===3?-.3:.3)/10)};
const px=(a,t)=>+wob(a,t).toFixed(2);for(const a in base)STATE.prices[a]=px(a,now);
const T=d=>now-Math.round(d*DAY),lot=(a,sh,t)=>({shares:sh,bought_price:px(a,t),time_bought:t});
let LOTS={MCS:[{shares:5250000,bought_price:620,time_bought:T(320)},lot('MCS',141464341,T(3.6)),lot('MCS',40173870,T(2.6)),lot('MCS',108368142,now-Math.min(3000,Math.floor(sinceMid*.6)))],
  IST:[lot('IST',62005793,T(8.2)),lot('IST',120054746,T(7.1))],EWM:[{shares:1000000,bought_price:200,time_bought:T(436)},lot('EWM',179128313,T(5.4))]};
const DIV={MCS:5250000,EWM:1000000};
const SEC={m1:60,m5:300,m15:900,h1:3600,h4:14400,d1:DAY,w1:7*DAY};let asked=[],tornsyDown=false;
const bars=(a,iv,n)=>{const s=SEC[iv],out=[];for(let k=n-1;k>=0;k--){const t=Math.floor(now/s)*s-k*s;if(iv==='m1'){out.push([t,String(px(a,t)),1e9]);continue}const e=Math.min(t+s,now),c=String(px(a,e));out.push([t,String(px(a,t)),c,c,c,1e9])}return out};  // m1 rows are [time, price, shares]; the rest are [time, open, high, low, close, shares], like the real site
const DAYS=(()=>{const d=JSON.parse(handle(new URL('/tornsy/ELT','http://x'))[1]).data,sh=today0-d.at(-1)[0];return new Set(d.map(x=>x[0]+sh))})();  // the days Tornsy really has (it's missing three in mid-2025, for every stock)
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const br=await chromium.launch();const errs=[];
const mk=async vp=>{const ctx=await br.newContext({viewport:vp});await ctx.addInitScript(([k,l])=>{try{if(!localStorage.getItem('tst_key')){localStorage.setItem('tst_key',JSON.stringify(k));localStorage.setItem('tst_layout',JSON.stringify(l))}}catch(e){}},[KEY,LAYOUT]);
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
    if(u.host==='api.torn.com'){if(u.pathname.startsWith('/user/')&&u.search.includes('selections=stocks')){const o={};for(const a in LOTS){const id=idOf(a),L=LOTS[a];if(L.length)o[id]={stock_id:id,total_shares:L.reduce((x,l)=>x+l.shares,0),transactions:Object.fromEntries(L.slice().reverse().map((l,i)=>['x'+i,l]))}}return r.fulfill({status:200,body:JSON.stringify({stocks:o}),contentType:'application/json'})}p=u.pathname+u.search}
    else if(u.host==='tornsy.com'){const a=u.pathname.split('/').pop().toUpperCase(),iv=u.searchParams.get('interval');if(base[a]&&iv!=='d1')asked.push(a+' '+iv);if(tornsyDown&&iv!=='d1')return r.abort();
      if(base[a])return r.fulfill({status:200,body:JSON.stringify({data:bars(a,iv,Math.min(2000,+u.searchParams.get('limit')||2000)).filter(x=>iv!=='d1'||DAYS.has(x[0]))}),contentType:'application/json'});p='/tornsy/'+u.pathname.split('/').pop()+u.search}
    else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
    if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));if(u.host==='tornsy.com'){const j=JSON.parse(b);if(j.data.length){const sh=today0-j.data.at(-1)[0];for(const x of j.data)x[0]+=sh}return r.fulfill({status:st,body:JSON.stringify(j),contentType:t})}  // the other stocks' saved prices end earlier: move them up to today, so every stock has the same days
    return r.fulfill({status:st,body:b,contentType:t})});
  const page=await ctx.newPage();page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});return page};
const page=await mk({width:1300,height:900});
const load=async pg=>{await pg.goto('about:blank');await pg.goto(BASE+'/repo/dashboard/index.html#terminal');await pg.waitForFunction(()=>window.__qa&&__qa.IM&&document.querySelectorAll('#hold tbody tr').length,null,{timeout:90000});await pg.waitForFunction(()=>document.querySelectorAll('#holdChart polyline').length&&!/…/.test(document.querySelector('#hold').innerText+document.querySelector('#holdK').innerText),null,{timeout:60000}).catch(()=>{});await pg.waitForTimeout(800)};
await load(page);
const read=pg=>pg.evaluate(()=>({k:[...document.querySelectorAll('#holdK .kpi')].map(k=>k.innerText.replace(/\s+/g,' ').replace(/^⋯ /,'')),r:[...document.querySelectorAll('#hold tbody tr')].map(r=>[...r.cells].map(c=>c.innerText.replace(/\s+/g,' ').trim())),f:[...document.querySelectorAll('#hold tfoot td')].map(c=>c.innerText.replace(/\s+/g,' ').trim()),h:[...document.querySelectorAll('#hold th')].map(c=>c.innerText),t:document.querySelector('#holdH1').innerText,
  ln:[...document.querySelectorAll('#holdChart polyline')].map(p=>({c:p.getAttribute('stroke'),d:p.hasAttribute('stroke-dasharray'),p:p.getAttribute('points')})),bars:document.querySelectorAll('#holdDay rect').length,leg:document.querySelector('#holdLeg').innerText.replace(/\s+/g,' '),ax:[...document.querySelectorAll('#holdChart text')].map(t=>t.textContent),n:document.querySelector('#holdNote').innerText}));
const num=s=>{const m=String(s).match(/([+-]?)\$?(-?)\$?([\d.,]+)([tbmk]?)/);return(m[1]==='-'||m[2]==='-'?-1:1)*parseFloat(m[3].replace(/,/g,''))*({t:1e12,b:1e9,m:1e6,k:1e3}[m[4]]||1)},near=(a,b,tol)=>Math.abs(a-b)<=tol;
// ---- right answers, worked out here ----
const mine=a=>{let sk=DIV[a]||0;return LOTS[a].map(l=>{const k=Math.min(sk,l.shares);sk-=k;return{t:l.time_bought,sh:l.shares-k,p:l.bought_price}}).filter(l=>l.sh>0)};
// a range starts from the last price bar before it, so its start can be up to one bar old: how much money that could move
const slack=(a,t0,step)=>{let d=0;for(let k=0;k<=20;k++)d=Math.max(d,Math.abs(px(a,t0)-px(a,t0-step*k/20)));return d*mine(a).reduce((x,l)=>x+l.sh,0)*1.05+6e6};
const want=(a,t0)=>{const L=mine(a),P=STATE.prices[a],sh=L.reduce((x,l)=>x+l.sh,0),c=L.reduce((x,l)=>x+l.sh*l.p,0),net=sh*P*.999-c,f=(t,b)=>{let g=0,k=0;for(const l of L){const q=l.t>=t?l.p:b;g+=l.sh*(P-q);k+=l.sh*q}return[g,g/k,k]};return{sh,c,v:sh*P,net,roi:net/c,avg:c/sh,td:f(today0,px(a,today0)),rg:f(t0,px(a,t0))}};
const order=await page.evaluate(()=>[...document.querySelectorAll('#sg-picks>.panel')].filter(p=>p.offsetParent).map(p=>p.dataset.pid));
ok(order.indexOf('p-hold')===order.indexOf('p-trades')-1,'sits right above Today\'s targets, even with a layout saved before it existed ('+order.slice(0,6).join(', ')+')');
ok(!(await page.evaluate(()=>document.querySelector('[data-pid="m-hold"]'))),'the old plain holdings table is gone (this one replaces it)');
let D=await read(page);const exp=Object.keys(base).map(a=>({a,...want(a,now-7*DAY)})).sort((x,y)=>y.v-x.v);
ok(D.r.length===3&&D.r.map(r=>r[0].split(' ')[0]).join()===exp.map(e=>e.a).join(),'a row per holding, biggest first: '+D.r.map(r=>r[0]).join(' | '));
ok(D.k.length===5&&!/NaN|undefined|Infinity|n\/a|…/.test(JSON.stringify([D.k,D.r,D.f])),'5 cards, no NaN, undefined or n/a anywhere: '+D.k.map(k=>k.slice(0,44)).join(' | '));
exp.forEach((e,i)=>{const r=D.r[i];ok(near(num(r[1]),e.v,e.v*.006)&&r[2].startsWith(e.sh.toLocaleString('en-US')),`${e.a}: value ${r[1]}, shares without the dividend ones ${r[2]}`);
  ok(near(num(r[3]),e.avg,.0051),`${e.a}: average paid ${r[3]} leaves the old dividend shares out (want ${e.avg.toFixed(2)})`);
  ok(near(num(r[5]),e.net,Math.abs(e.net)*.006+1e6)&&near(parseFloat(r[6]),e.roi*100,.0051),`${e.a}: net gain ${r[5]}, net ROI ${r[6]} (want ${(e.net/1e9).toFixed(3)}b, ${(e.roi*100).toFixed(2)}%)`);
  ok(near(num(r[7]),e.td[0],Math.abs(e.td[0])*.006+3e6),`${e.a}: today ${r[7]} (want ${(e.td[0]/1e6).toFixed(0)}m; shares bought today count from what was paid)`);
  ok(near(num(r[8]),e.rg[0],Math.abs(e.rg[0])*.006+slack(e.a,now-7*DAY,3600))&&/%/.test(r[8]),`${e.a}: past 7 days ${r[8]} (want ${(e.rg[0]/1e6).toFixed(0)}m)`)});
const net=exp.reduce((x,e)=>x+e.net,0),cost=exp.reduce((x,e)=>x+e.c,0);
ok(near(num(D.k[0].replace(/^net gain/i,'')),net,Math.abs(net)*.006+1e6)&&near(parseFloat(D.k[1].replace(/^net roi/i,'')),net/cost*100,.0051),'cards: total net gain and net ROI ('+D.k[0].slice(0,18)+', '+D.k[1].slice(0,16)+')');
ok(near(num(D.f[5]),net,Math.abs(net)*.006+1e6)&&/All holdings/.test(D.f[0]),'the total row matches the cards: '+D.f.filter(Boolean).join(' | '));
// ---- chart: ranges and modes ----
const pts=l=>l.p.split(' ').map(p=>p.split(',').map(Number)),cy=D.ln.filter(l=>l.c==='var(--cy)');
ok(D.ln.length===4&&cy.length===1&&!D.ln.some(l=>l.d),'net ROI chart: a line per holding plus All holdings ('+D.ln.length+')');
ok(/All holdings MCS|All holdings/.test(D.leg)&&/EWM/.test(D.leg),'legend: '+D.leg);
const x0=l=>pts(l)[0][0],lineOf=c=>D.ln.filter(l=>l.c===c);
const colOf=async a=>page.evaluate(a=>{const r=[...document.querySelectorAll('#hold tbody tr')].find(r=>r.innerText.trim().startsWith(a));return r.querySelector('span').style.background},a);
{const m=lineOf(await colOf('MCS')),i=lineOf(await colOf('IST'));ok(x0(i[0])<60&&x0(m[0])>x0(i[0])+300,'each line starts when that stock was bought (IST at the left edge, MCS '+Math.round(x0(m[0]))+'px in)')}
// the last point of the all-holdings line is the card's number
const tipAt=async f=>{await page.evaluate(()=>document.querySelector('#holdChart').scrollIntoView({block:'center'}));await page.waitForTimeout(300);let t='';for(let k=0;k<5&&!t;k++){const b=await page.locator('#holdChart').boundingBox();await page.mouse.move(b.x+b.width*f-9,b.y+80+k);await page.waitForTimeout(120);await page.mouse.move(b.x+b.width*f-3,b.y+84+k);await page.waitForTimeout(250);t=await page.evaluate(()=>{const e=document.querySelector('.tip');return e.hidden?'':e.innerText.replace(/\s+/g,' ')})}return t};
const tp=await tipAt(.995);ok(/TCT All holdings/.test(tp)&&near(parseFloat(tp.split('All holdings ')[1]),net/cost*100,.0051),'hover at the right edge shows now, matching the card: '+tp);
const seen={};for(const w of['1H','1D','1W','1M','3M','1Y','Held']){asked=[];await page.click(`#holdWin [data-w="${w}"]`);await page.waitForFunction(w=>document.querySelector(`#holdWin [data-w="${w}"].on`)&&document.querySelectorAll('#holdChart polyline').length&&!/…/.test(document.querySelector('#hold').innerText),w,{timeout:20000}).catch(()=>{});await page.waitForTimeout(150);
  const d=await read(page);seen[w]=d;const sec={'1H':3600,'1D':DAY,'1W':7*DAY,'1M':30*DAY,'3M':90*DAY,'1Y':365*DAY}[w],t0=sec?now-sec:T(8.2),W=want('IST',t0),r=d.r.find(r=>r[0].startsWith('IST'));
  ok(d.ln.length===4&&!/NaN|undefined|Infinity|n\/a/.test(JSON.stringify(d)),`${w}: 4 lines, clean numbers; ${d.t}; axis ${d.ax.slice(-4).join(' ')}`);
  ok(near(num(r[8]),W.rg[0],Math.abs(W.rg[0])*.01+slack('IST',t0,{'1H':60,'1D':300,'1W':3600,'1M':14400,'3M':DAY,'1Y':DAY,Held:3600}[w])),`  IST over this range ${r[8]} (want ${(W.rg[0]/1e6).toFixed(0)}m)`);
  if(w==='Held')ok(/Since bought/i.test(d.h[8])&&near(num(d.k[3].replace(/this range/i,'')),net+exp.reduce((x,e)=>x+e.v,0)*.001,3e7),'  since you bought = net gain plus the unpaid sell fee: '+d.k[3])}
ok(/starts/.test(seen['1Y'].t)&&/oldest purchase/.test(seen['1Y'].t),'a range longer than you\'ve held says where the line starts: '+seen['1Y'].t);
const ivs=[...new Set(asked.map(x=>x.split(' ')[1]))];asked=[];await page.click('#holdWin [data-w="1W"]');await page.waitForTimeout(700);ok(asked.length===0,'going back to a range already loaded asks Tornsy for nothing');
await page.click('#holdMode [data-m="gain"]');await page.waitForTimeout(300);let g=await read(page);ok(g.ln.length===4&&/\$/.test(g.ax.join(' ')),'Net gain mode: dollars on the axis ('+g.ax.slice(0,5).join(' ')+')');const tg=await tipAt(.995);ok(near(num(tg.split('All holdings ')[1]),net,Math.abs(net)*.006+1e6),'  its right edge is the net gain card: '+tg);
await page.click('#holdMode [data-m="price"]');await page.waitForTimeout(300);let pr=await read(page);ok(!/All holdings/.test(pr.leg)&&pr.ln.some(l=>l.d)&&pr.ln.some(l=>!l.d)&&/Dashed/.test(pr.n),'Price mode: dashed before you bought, solid after, and the note says so');
{const t=await tipAt(.995),w=px('EWM',now)/px('EWM',now-7*DAY)-1,hr=Math.abs(px('EWM',now-7*DAY)/px('EWM',now-7*DAY-3600)-1)*100;ok(near(parseFloat(t.split('EWM ')[1]),w*100,hr+.03),'  EWM price change over 7 days: '+t+' (want '+(w*100).toFixed(2)+'%)')}
// ---- day by day adds up to the gain ----
const nd=Math.round((today0-Math.floor(T(8.2)/DAY)*DAY)/DAY)+1;ok(pr.bars>=nd&&pr.bars<=nd*3,'daily bars since the oldest purchase ('+pr.bars+' bars, '+nd+' days)');
await page.evaluate(()=>document.querySelector('#holdDay').scrollIntoView({block:'center'}));await page.waitForTimeout(300);let sumD=0,days=new Set();{const b=await page.locator('#holdDay').boundingBox();for(let x=b.x+64;x<b.x+b.width;x+=6){await page.mouse.move(x,b.y+90);await page.waitForTimeout(15);const t=await page.evaluate(()=>{const e=document.querySelector('.tip');return e.hidden?'':e.innerText.replace(/\s+/g,' ')});const h=t.split(/ (?:All holdings|MCS|IST|EWM) /)[0];if(!t||days.has(h))continue;days.add(h);sumD+=num(t.match(/(?:All holdings|MCS|IST|EWM) ([+-]?\$?[\d.,]+[tbmk]?)/)[1])}}
const gross=net+exp.reduce((x,e)=>x+e.v,0)*.001;ok(days.size===nd&&near(sumD,gross,nd*6e6+Math.abs(gross)*.01),`all ${days.size} days add up to the gain before the fee (${(sumD/1e6).toFixed(0)}m, want ${(gross/1e6).toFixed(0)}m)`);
// ---- choices stick, stock click, selling out, Tornsy down ----
await page.click('#holdWin [data-w="1D"]');await load(page);const st=await page.evaluate(()=>[document.querySelector('#holdWin .on').dataset.w,document.querySelector('#holdMode .on').dataset.m]);ok(st.join()==='1D,price','your range and view are remembered after a reload ('+st+')');
await page.click('#holdMode [data-m="roi"]');await page.click('#hold tbody tr:first-child td:nth-child(2)');await page.waitForTimeout(1500);ok(await page.evaluate(()=>document.querySelector('[data-pid="m-chart"]').offsetParent!==null),'clicking a holding still opens its own chart');
const c1=await colOf('IST');LOTS.EWM=LOTS.EWM.slice(0,1);LOTS.MCS=[LOTS.MCS[0]];await load(page);let one=await read(page);ok(one.r.length===1&&/^IST/.test(one.r[0][0])&&one.f.length===0&&one.ln.length===1&&(await colOf('IST'))===c1,'down to one stock: one row, one line, same color, dividend shares not listed');ok(!/Weakest|NaN|undefined/.test(one.k.join(' ')),'  cards still make sense: '+one.k[4]);
tornsyDown=true;await page.evaluate(()=>document.querySelector('#holdWin [data-w="1M"]').click());await page.waitForTimeout(1500);one=await read(page);ok(/didn't load from Tornsy/.test(one.n)&&one.r.length===1&&!/NaN|undefined/.test(JSON.stringify(one)),'Tornsy down: it says so and keeps the numbers it has');tornsyDown=false;
LOTS.IST=[];await load(page).catch(()=>{});await page.waitForTimeout(500);ok(await page.evaluate(()=>document.querySelector('#holdP').offsetParent===null),'nothing held: the panel hides');
// Evan's own old lot (Dec 24, 2026): he sold 1m EWM of his, Torn took them from the fund's newest purchase, and the old cheap lot must not count as the fund's gain
{const K0=LOTS,L1=lot('EWM',150e6,T(5.4)),L2=lot('EWM',20e6,T(1.5));LOTS={...K0,EWM:[{shares:1e6,bought_price:200,time_bought:1760122936},L1,L2]};
 await page.evaluate(()=>{const r=JSON.parse(localStorage.getItem('tst_res')||'null')||{MCS:5250000};delete r.EWM;localStorage.setItem('tst_res',JSON.stringify(r))});await load(page);const q=(await read(page)).r.find(x=>/^EWM/.test(x[0])),av=(L1.shares*L1.bought_price+(L2.shares+1e6)*L2.bought_price)/171e6;
 ok(q&&q[2].startsWith('171,000,000')&&near(num(q[3]),av,.0051)&&/5 days/.test(q.join(' '))&&!/months/.test(q.join(' ')),`the fund's EWM keeps its own average and age, not his old lot's: ${q&&q[3]}, ${q&&q.at(-2)} (want ${av.toFixed(2)})`)}
// the same old lot when it's all Torn still lists: the price and date come from the fund's last purchase in the trade log, and a crumb is never "Best holding"
{const K0=LOTS,b=Math.floor(now-3*DAY);LOTS={MCS:[lot('MCS',141464341,T(3.6))],IST:[lot('IST',62005793,T(8.2))],EWM:[{shares:50000,bought_price:200,time_bought:1760122936}]};await load(page);
 await page.evaluate(b=>{__qa.FLW={trades:[[b-9e5,'EWM',1,5e6,5e6*250,0,1],[b,'EWM',1,3e6,3e6*300,0,1],[b+9e4,'EWM',1,1e6,1e6*310,0,0],[b+1e5,'EWM',-1,2e6,2e6*305,6e5,1]]};renderHold()},b);
 const v=await read(page),q=v.r.find(x=>/^EWM/.test(x[0]));ok(q&&near(num(q[3]),300,.0051)&&/3 days/.test(q.join(' ')),`only the old lot left: it shows what the fund paid, not his old price: ${q&&q[3]}, ${q&&q.at(-2)}`);
 ok(!/EWM/.test(v.k[4]),'  and a crumb is never the best or weakest holding: '+v.k[4]);LOTS=K0}
// ---- phone ----
LOTS={MCS:[lot('MCS',141464341,T(3.6))],IST:[lot('IST',62005793,T(8.2))],EWM:[lot('EWM',179128313,T(5.4))]};const ph=await mk({width:390,height:844});await load(ph);{const z=await ph.evaluate(()=>[...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]),select,textarea')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<16).map(e=>e.id||e.className||e.tagName));ok(!z.length,'phone: every text box is 16px or bigger, so iPhones do not zoom the page in '+z.join());for(const w of [375,393,402,430,440])for(const h of ['fund','investors','terminal']){await ph.setViewportSize({width:w,height:900});await ph.evaluate(h=>{location.hash=h},h);await ph.waitForTimeout(350);const o=await ph.evaluate(()=>{const W=document.documentElement.clientWidth,sc=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement)if(getComputedStyle(p).overflowX!=='visible')return true;return false};return[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&r.right>W+1&&!sc(e)}).map(e=>e.id||e.className||e.tagName).slice(0,5)});if(o.length)ok(false,`${h} at ${w} wide: something runs off the side: ${o}`)}ok(true,'  every tab fits at 375 to 440 wide');await ph.setViewportSize({width:390,height:844});await ph.evaluate(()=>{location.hash='terminal'});await ph.waitForTimeout(400)}
const w=await ph.evaluate(()=>({pg:document.documentElement.scrollWidth-innerWidth,p:(()=>{const p=document.querySelector('#holdP').getBoundingClientRect();return[...document.querySelectorAll('#holdP .seg,#holdP .kpi,#holdP svg')].filter(e=>e.getBoundingClientRect().right>p.right+1).length})(),cut:[...document.querySelectorAll('#holdK .kpi strong')].filter(s=>s.scrollWidth>s.clientWidth+1).length}));ok(w.pg<=0&&w.p===0&&w.cut===0,'phone width: nothing runs off the side '+JSON.stringify(w));
if(process.env.SHOT){await ph.locator('#holdP').screenshot({path:process.env.SHOT+'-phone.png'})}
ok(errs.length===0,'no page errors'+(errs.length?': '+errs.slice(0,4).join(' | '):''));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
