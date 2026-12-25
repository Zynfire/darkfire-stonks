// Move history: Dec 1 to 5, 2026 filled in from the trade log with the same model, and what the fund really made each day. Run: node qa/movehist.test.mjs

import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';import {execFile} from 'child_process';import {promisify} from 'util';const run=promisify(execFile);
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8832,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));
for(const f of ['dashboard/index.html','.github/scripts/fundcore.js','.github/scripts/moves.mjs','.github/scripts/history.mjs','CNAME'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
0&&fs.writeFileSync(path.join(repo,'.github/scripts/moves-old.mjs'),fs.readFileSync(path.join(SRC,'qa/fixtures/moves-before-follow.mjs'),'utf8').replace('partial,anchor};','partial,anchor,follow};'));  // the old job's logic, reading today's engine
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
const RES0=JSON.parse(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));

initPrices();STATE.holdings={...RES0};const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
// made-up prices for Nov and Dec 2026 on top of the made-up history, for every stock, and a clock on Dec 9
const http=await import('http'),{gzipSync}=await import('zlib'),D=(d,s=0)=>Date.UTC(2026,11,d)/1e3+s,CLOCK=D(9,3600),d1={},rnd=(a,t)=>{let h=2166136261;for(const c of a+t)h=Math.imul(h^c.charCodeAt(0),16777619);return((h>>>0)%1000)/1000-.5};
for(const a of [...Object.keys(STATE.prices),'TCSE']){let d=[];try{d=JSON.parse(handle(new URL('/tornsy/'+a+'?interval=d1','http://x'))[1]).data||[]}catch(e){}if(!d.length)continue;d=d.map(r=>r.map(Number)).filter(r=>r[0]<D(1,-20*86400));let p=d.at(-1)[4];for(let x=d.at(-1)[0]+86400;x<=D(9);x+=86400){p*=1+rnd(a,x)*.012;d.push([x,p,p,p,p,d[0][5]])}d1[a]=d}
const cl=(a,t)=>d1[a].filter(r=>r[0]<t).at(-1)[4];
let cutAt=null;const h2=http.createServer((q,r)=>{const a=q.url.split('/').pop().split('?')[0].toUpperCase();r.end(JSON.stringify({data:d1[a]||[]}))});await new Promise(r=>h2.listen(8894,r));
const env={...process.env,TORN_KEY:KEY,TORN_BASE:BASE+'/',TORNSY_BASE:'http://127.0.0.1:8894/',NOW_TS:String(CLOCK)};
const job=async()=>{const o=await run('node',['.github/scripts/moves.mjs'],{cwd:repo,env,timeout:300000});return o.stdout.trim()},F=path.join(repo,'investors/moves.json');
const read=async()=>FC.unlock(JSON.parse(fs.readFileSync(F,'utf8')),KEY),write=async H=>fs.writeFileSync(F,JSON.stringify(await FC.lock(H,KEY)));
// the fund: CNC and YAZ on Dec 1; trades on Dec 1, 3 (part mid-day), 7; 5b of new money on Dec 7. Trades go through at a price between the two closes.
const N0={CNC:2e8,YAZ:2e9},T=[],hold={...N0},snap={};const tr=(ts,a,s,n)=>{const p=(cl(a,D(1)+Math.floor((ts-D(1))/86400)*86400)+cl(a,D(1)+Math.floor((ts-D(1))/86400)*86400+86400))/2,g=n*p,w=Math.round(s>0?g:g*.999);T.push([ts,a,s,n,w,s>0?0:Math.ceil(g*.001),ts<D(6)?null:1]);hold[a]=(hold[a]||0)+s*n;return w};
const at=d=>d===6?D(6,15700):D(d,600);for(let d=1;d<=9;d++){snap[d]={...hold};if(d===1){const w=tr(D(1,55000),'CNC',-1,5e7);tr(D(1,55060),'YAZ',1,Math.floor(w/cl('YAZ',D(2))))}if(d===3){const w=tr(D(3,40000),'YAZ',-1,1e9);tr(D(3,40060),'LAG',1,Math.floor(w/cl('LAG',D(4))))}if(d===7){tr(D(7,30000),'LAG',1,Math.floor(5e9/cl('LAG',D(8))))}}
const pxAt=d=>Object.fromEntries(Object.keys(d1).filter(a=>a!=='TCSE').map(a=>[a,cl(a,D(d))])),entry=d=>({day:new Date(D(d)*1e3).toISOString().slice(0,10),at:at(d)*1e3,pol:'p60',pool:1,hold:{...snap[d]},px:pxAt(d),tw:{LAG:1},tr:[],sent:true});
const val=(h,p)=>Object.entries(h).reduce((q,[a,n])=>q+n*p[a],0);
const fl=(ch={})=>fs.writeFileSync(path.join(repo,'flows-state.json'),JSON.stringify({start:D(1),cash0:0,at:CLOCK-5,flows:[],hold,trades:T,pend:null,...ch}));
const base=()=>({v:1,days:[6,7,8,9].map(entry)});for(const e of [6,7,8,9]);
// a. the log doesn't match what was logged on Dec 6: nothing is made up
await write(base());fl({trades:T.map(t=>t[0]>D(7)?[...t.slice(0,3),t[3]*.9,...t.slice(4)]:t)});let o=await job();ok((await read()).days.length===4&&/does not match/.test(o),'log does not match Dec 6: days not added ('+o.split('\n').at(-1)+')');fs.rmSync(path.join(repo,'backfill-tried'));
// b. a trade is still missing from the log: wait
await write(base());fl({pend:123});await job();{const H=await read();ok(H.days.length===4&&H.days.every(e=>e.ret==null),'log still catching up: nothing filled in yet')}
// c. the real thing
fl();o=await job();const H=await read();ok(H.days.length===9&&H.days[0].day==='2026-12-01'&&H.days.slice(0,5).every(e=>e.back)&&!H.days[5].back,'Dec 1 to 5 added in front of the log: '+o.split('\n').at(-1));
for(let d=1;d<=5;d++){const e=H.days[d-1];if([...new Set([...Object.keys(e.hold),...Object.keys(snap[d])])].some(a=>Math.abs((e.hold[a]||0)-(snap[d][a]||0))>2))ok(false,'holdings wrong on Dec '+d)}ok(true,'  each day starts from what the fund really held then');
ok(H.days.slice(0,5).every(e=>{const s=Object.values(e.tw).reduce((a,v)=>a+v,0);return s>.98&&s<1.001&&e.tr.every(t=>t.sh>0&&t.v>0)}),'  with full targets and real moves: '+H.days.slice(0,5).map(e=>e.day.slice(8)+' '+(e.tr.map(t=>t.act+' '+t.acr).join(', ')||'none')).join(' / '));
for(let d=1;d<=8;d++){const E=H.days[d-1],N=H.days[d];let c=0;for(const t of T)if(t[0]>at(d)&&t[0]<=at(d+1))c-=t[2]*t[4];const v0=val(snap[d],E.px),want=(val(snap[d+1],N.px)+c-v0)/v0;if(E.ret==null||Math.abs(E.ret-want)>2e-6)ok(false,`Dec ${d}: made ${E.ret}, want ${want}`)}ok(H.days[8].ret==null,'every finished day has what the fund really made, trades at their real prices, new money left out; today has none yet');
// d. no peeking: prices after a day don't change that day's moves
const keep=JSON.stringify(H.days.slice(0,3).map(e=>[e.tw,e.tr]));for(const a in d1)d1[a]=d1[a].map(r=>r[0]>=D(3)?[r[0],...r.slice(1,5).map(v=>v*(1+rnd(a,r[0]+'z')*.2)),r[5]]:r);
await write({v:1,days:[6,7,8,9].map(d=>({...entry(d)}))});fs.rmSync(path.join(repo,'backfill-tried'));await job();{const H2=await read();ok(H2.days.length===9&&JSON.stringify(H2.days.slice(0,3).map(e=>[e.tw,e.tr]))===keep,'  no peeking: changing every price from Dec 3 on leaves the Dec 1, 2 and 3 moves the same')}
await write(H);const n0=fs.readFileSync(F,'utf8');await job();ok(fs.readFileSync(F,'utf8')===n0,'  runs once: the next minute changes nothing');
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text()+' @'+(m.location().lineNumber||''))});

await page.goto(BASE+'/repo/dashboard/index.html#picks');await page.waitForFunction(()=>document.querySelectorAll('#mhT tbody tr').length>3,null,{timeout:120000});await page.waitForTimeout(800);
const v=await page.evaluate(()=>({r:[...document.querySelectorAll('#mhT tbody tr[data-mh]')].map(r=>[...r.cells].map(c=>c.innerText.trim())),k:[...document.querySelectorAll('#mhK .kpi')].map(k=>k.innerText.replace(/\s+/g,' ')),n:document.querySelector('#mhNote').innerText}));
ok(v.r.length===8&&v.r.at(-1)[0]==='Dec 1*'&&v.r[2][0]==='Dec 6'&&v.r.at(-1)[2]==='–','the table goes back to Dec 1, with the added days marked: '+v.r.map(x=>x[0]).join(' '));
ok(v.r.every((x,i)=>Math.abs(parseFloat(x[4])-H.days[7-i].ret*100)<.006),'  "You" is what the fund really made each day');ok(/^\D*Days compared 8 Since Dec 1/.test(v.k[0])&&/Since Dec 6/.test(v.k[2])&&/Since Dec 6/.test(v.k[3])&&/known that night/.test(v.n),'  cards: '+v.k.join(' | '));
// e. the details under each day. The trade log is given to the page; every day's pieces must add up to its Difference
await page.evaluate(F=>{__qa.FLW=F;renderMoves()},{start:D(1),cash0:0,at:CLOCK-5,flows:[],hold,trades:T});
const amt=t=>{const m=t.replace(/,/g,'').match(/([+-]?)\$([0-9.]+)([kmbt]?)/);return m?(m[1]==='-'?-1:1)*+m[2]*({'':1,k:1e3,m:1e6,b:1e9,t:1e12}[m[3]]):0};
const dt=()=>page.evaluate(()=>[...document.querySelectorAll('#mhT tr[data-mh]')].map(r=>{const d=r.nextElementSibling;return{day:r.dataset.mh,diff:r.cells[5].innerText,open:!d.hidden,line:d.querySelector('.mhS')?.textContent||'',items:[...d.querySelectorAll('.mhI')].map(x=>[x.children[0].textContent.trim(),x.children[1].textContent,x.children[2].textContent])}}));
let q=await dt();ok(q.length===8&&q.every(x=>!x.open&&x.line),'  every day has details, closed at first');
{const pool=1;let bad=[];const R=await page.evaluate(()=>{const E={at:0,pool:1e11,px:{A:100,B:50,C:10},tr:[{acr:'A',act:'SELL',sh:1e8},{acr:'B',act:'BUY',sh:2e8},{acr:'C',act:'BUY',sh:1e8}]},N={at:864e5,px:{A:110,B:49,C:12}};
  // sold twice the A the list asked (half of it 11 hours before the next list), bought the B late, skipped C
  const T=[[3600,'A',-1,1e8,1e8*101*.999,1e8*101*.001,1],[46800,'A',-1,1e8,1e8*102*.999,1e8*102*.001,1],[7200,'B',1,2e8,2e8*50.5,0,1],[7200,'A',-1,9e8,9e10,0,0]];
  const D=moveDetail(E,N,-1.3e9,T),r={diff:-1.3e9};return{D,line:moveLine(D,r,E,N),none:moveLine(moveDetail(E,{...N},0,[]),{diff:0},{...E,tr:[]},N)}}).catch(e=>({err:String(e)}));
 const g=(a,k)=>(R.D.items.find(o=>o.a===a&&o.k===k)||{}).eff;
 ok(!R.err&&Math.abs(g('A','list')-1e8)<10&&Math.abs(g('A','own')-(-8e8-1.02e7))<10&&Math.abs(g('B','list')+1e8)<10&&Math.abs(g('C','miss')+2e8)<10,'  each move is priced right: from the list, past the list, skipped; his own dividend shares left out '+(R.err||JSON.stringify(R.D.items.map(o=>[o.a,o.k,Math.round(o.eff/1e6)]))));
 ok(Math.abs(R.D.items.reduce((a,o)=>a+o.eff,0)+R.D.other+1.3e9)<1,'  and the pieces add up to the difference');
 ok(/^You sold \$10\.2b more A than the list asked, about 11 hours before the next one, and it kept rising \(\+7\.8%\)\. Selling early cost you \$810m\./.test(R.line),'  the line: '+R.line)}
{const bad=q.filter(x=>{const s=x.items.reduce((a,i)=>a+amt(i[2]),0),d=amt(x.diff);return Math.abs(s-d)>Math.max(6e6,Math.abs(d)*.02+x.items.reduce((a,i)=>a+Math.abs(amt(i[2])),0)*.01)});ok(q.some(x=>x.items.length)&&!bad.length,'  on the page, each day adds up to its Difference '+JSON.stringify(bad))}
await page.click('#mhT tr[data-mh="2026-12-07"]');q=await dt();ok(q.filter(x=>x.open).map(x=>x.day).join()==='2026-12-07','  tapping a day opens only that day');
await page.evaluate(()=>renderMoves());q=await dt();ok(q.find(x=>x.day==='2026-12-07').open,'  and it stays open when the page updates');
if(process.env.SHOT)await (await page.$('#mhT')).screenshot({path:process.env.SHOT+'-wide.png'});
await page.setViewportSize({width:390,height:844});await page.waitForTimeout(500);{const w=await page.evaluate(()=>{const b=document.querySelector('.mhD:not([hidden]) .mhB').getBoundingClientRect(),s=document.querySelector('#mhT').parentElement.getBoundingClientRect();return{b:b.width,s:s.width,page:document.documentElement.scrollWidth}});ok(w.b<=w.s+1&&w.b>200&&w.page<=391,'  on a phone the details fit the screen without scrolling sideways '+JSON.stringify(w))}
if(process.env.SHOT)await (await page.$('#mhT')).screenshot({path:process.env.SHOT+'-phone.png'});
await page.click('#mhT tr[data-mh="2026-12-07"] .mhC');q=await dt();ok(!q.some(x=>x.open),'  the caret closes it again');
{const c=await page.evaluate(sel=>{const v=k=>{const d=document.createElement('i');d.style.color=`var(--${k})`;document.body.append(d);const x=getComputedStyle(d).color;d.remove();return x},up=v('up'),dn=v('dn');const P=[...document.querySelectorAll(sel)].filter(p=>/^(SELL|BUY)$/.test(p.textContent));return{n:P.length,bad:P.filter(p=>getComputedStyle(p).color!==(p.textContent==='SELL'?dn:up)).length}},'#mhT .pill');ok(c.n>0&&!c.bad,'SELL is red and BUY is green '+JSON.stringify(c))}
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();h2.close();fs.rmSync(repo,{recursive:true,force:true});console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
