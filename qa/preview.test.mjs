// Tonight's moves preview: the preview job, the dashboard panel, and that moves made early come off tonight's real list (nothing done twice).
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {execFile} from 'child_process';import {promisify} from 'util';const run=promisify(execFile);
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8794,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));
for(const f of ['dashboard/index.html','.github/scripts/fundcore.js','.github/scripts/moves.mjs','.github/scripts/history.mjs','.github/scripts/preview.mjs','CNAME'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;
const FUNDCORE=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
const RES0=JSON.parse(fs.readFileSync(path.join(SRC,'dashboard/index.html'),'utf8').match(/const RES0=(\{[^}]*\})/)[1].replace(/(\w+):/g,'"$1":'));
initPrices();STATE.holdings={...RES0};const add=(a,sh)=>STATE.holdings[a]=(STATE.holdings[a]||0)+sh;add('ELT',906046913);add('LSC',322509446);add('IIL',1403607224);
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
// the test needs 4+ hours of today behind it; in the first hours after Torn's midnight it runs at 5:00 Torn time instead (the browser's clock is set to match)
const T0=Math.floor(Date.now()/864e5)*86400,NOW=Math.max(Math.floor(Date.now()/1e3),T0+5*3600),SHIFT=NOW*1e3-Date.now()>60e3;
const env=x=>({...process.env,TORN_KEY:KEY,TORN_BASE:BASE+'/',TORNSY_BASE:BASE+'/tornsy/',GITHUB_REPOSITORY:'x/none',...x});
const job=async(f,x)=>{const o=await run('node',['.github/scripts/'+f],{cwd:repo,env:env(x),timeout:300000});return o.stdout.trim()};
const unlock=async f=>FUNDCORE.unlock(JSON.parse(fs.readFileSync(path.join(repo,f),'utf8')),KEY);
const trading=a=>Math.max(0,(STATE.holdings[a]||0)-(RES0[a]||0));
const apply=tr=>{for(const t of tr)add(t.acr,t.act==='BUY'?t.sh:-t.sh)};
const pool=()=>Object.keys(STATE.holdings).reduce((s,a)=>s+trading(a)*(STATE.prices[a]||0),0);
// 1. this morning's plan, followed
console.log('plan:',await job('moves.mjs',{NOW_TS:T0+900}));const plan=(await unlock('investors/moves.json')).days.at(-1);apply(plan.tr);
// 2. prices move during the day so the model wants changes: the biggest holding jumps 4%, a stock it doesn't hold drops 4%
const big=Object.keys(plan.tw).sort((a,b)=>plan.tw[b]-plan.tw[a])[0];const other=plan.tr.length?null:null;
const notHeld=Object.keys(STATE.prices).filter(a=>!trading(a)&&a!=='TCSE').sort()[3];STATE.prices[big]*=1.04;STATE.prices[notHeld]*=0.96;
console.log('moved prices:',big,'+4%,',notHeld,'-4%');
for(const h of [4,2,0])console.log(`preview -${h}h:`,await job('preview.mjs',{NOW_TS:NOW-h*3600,PREVIEW_FORCE:'1'}));
const pv=await unlock('out/preview.json'),last=pv.snaps.at(-1);
ok(pv.snaps.length===3&&!pv.series,'preview keeps its updates and leaves the price history out of the published file');
ok(last.tr.length>0,'preview shows moves after prices moved: '+last.tr.map(t=>t.act+' '+t.acr+' '+t.sh).join(', '));
// 2b. Tornsy turns this machine away: the same moves come out of our own recorder's history, for the preview and the daily plan
{const {gzipSync}=await import('zlib'),http=await import('http'),d1={};for(const x of [...Object.keys(STATE.prices),'TCSE']){try{const d=JSON.parse(handle(new URL('/tornsy/'+x+'?interval=d1','http://x'))[1]).data;if(d&&d.length){const sh=T0-86400-d.at(-1)[0];d1[x]=d.map(q=>[+q[0]+sh,...q.slice(1)])}}catch(e){}}  // the made-up history, moved up to end yesterday
 let up=true;const h=http.createServer((q,r)=>{const ac=q.url.split('/').pop().split('?')[0].toUpperCase();if(up&&d1[ac]){r.end(JSON.stringify({data:d1[ac]}))}else if(q.url.includes('prices.json.gz')){r.end(gzipSync(JSON.stringify({d1})))}else{r.statusCode=403;r.end('<html>Access denied</html>')}});await new Promise(r=>h.listen(8893,r));
 const x={TORNSY_BASE:'http://127.0.0.1:8893/no/',MODELS_RAW:'http://127.0.0.1:8893/models/',TORNSY_WAIT:'20',NOW_TS:NOW,PREVIEW_FORCE:'1'},sf=path.join(repo,'preview-state.json'),keep=fs.readFileSync(sf),pf=path.join(repo,'out/preview.json'),kp=fs.readFileSync(pf);
 const s0=JSON.parse(keep);delete s0.series;s0.day=0;const go=async()=>{fs.writeFileSync(sf,JSON.stringify(s0));const o=await job('preview.mjs',x);return[o,(await unlock('out/preview.json')).snaps.at(-1)]},[oa,a]=await go();up=false;const[o,b]=await go();
 ok(!/recorder/.test(oa)&&/used our own recorder/.test(o)&&JSON.stringify([b.tr,b.tw,b.top])===JSON.stringify([a.tr,a.tw,a.top])&&b.top.length===6,'Tornsy refuses this machine: the preview uses our own recorder and gets the same moves');
 for(const a in d1)d1[a]=d1[a].slice(0,-5);fs.writeFileSync(sf,JSON.stringify(s0));let bad='';try{bad=await job('preview.mjs',x)}catch(e){bad=String(e.stderr||e)}ok(/not guessing/.test(bad),'  and if the recorder is days behind, it stops instead of guessing');
 fs.writeFileSync(sf,keep);fs.writeFileSync(pf,kp);h.close()}
fs.mkdirSync(path.join(repo,'live'),{recursive:true});fs.copyFileSync(path.join(repo,'out/preview.json'),path.join(repo,'live/preview.json'));
// 3. the dashboard panel
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.endsWith('/live/preview.json'))p='/repo/live/preview.json';
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
if(SHIFT)await ctx.clock.install({time:NOW*1e3});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text()+' @'+(m.location().lineNumber||''))});
const panel=async()=>{await page.goto(BASE+'/repo/dashboard/index.html?'+Math.random()+'#terminal');await page.waitForFunction(()=>/Updated|No moves|appears/.test(document.querySelector('#pvHead')?.textContent||'')&&document.querySelector('#pvT tbody')&&!/Loading/.test(document.querySelector('#pvT').innerText),null,{timeout:120000});await page.waitForTimeout(3000);
  return page.evaluate(()=>({head:document.querySelector('#pvHead').textContent,rows:[...document.querySelectorAll('#pvT tbody tr')].map(r=>[...r.cells].map(c=>c.innerText.trim())),order:[...document.querySelectorAll('#sg-picks>.panel')].filter(p=>p.offsetParent!==null).map(p=>p.dataset.pid).slice(0,3)}))};
let P=await panel();console.log('panel:',JSON.stringify(P.rows));
ok(P.order[0]==='p-moves'&&P.order[1]==='p-preview','preview panel sits right below Moves: '+P.order.join(','));
ok(P.rows.length===last.tr.length&&P.rows.every(r=>/Steady/.test(r[6])),'panel lists the same moves, marked Steady after 3+ hours');

const netChk=(sel)=>page.evaluate(s=>{const T=document.querySelector(s);if(!T)return{err:'no table'};const H=[...T.querySelectorAll('thead th')].map(t=>t.innerText.trim()),gi=H.indexOf('Net gain'),ri=H.indexOf('Net ROI');
  const num=t=>{const m=t.replace(/,/g,'').match(/([+-]?)\$?([0-9.]+)([kmbt]?)/);return m?(m[1]==='-'?-1:1)*+m[2]*({'':1,k:1e3,m:1e6,b:1e9,t:1e12}[m[3]]):null};
  const HL=holdings(),out=[];let bad=[];
  for(const r of T.querySelectorAll('tbody tr')){if(r.cells.length<3)continue;const act=r.cells[0].innerText.trim(),acr=r.cells[1].innerText.trim(),sh=+r.cells[2].innerText.replace(/,/g,''),g=r.cells[gi].innerText.trim(),ro=r.cells[ri].innerText.trim();
    if(act==='BUY'){if(g||ro)bad.push('buy has net '+acr);continue}
    const h=HL.find(y=>y.ac===acr),px=h.px,exp=sh*px*.999-sh*h.avg,got=num(g),er=exp/(sh*h.avg);
    out.push({acr,got,exp,ro,er});if(got==null||Math.abs(got-exp)>Math.max(Math.abs(exp)*.02,2e6))bad.push(`${acr} net ${g} expected ${exp}`);
    if(Math.abs(parseFloat(ro)-er*100)>0.06)bad.push(`${acr} roi ${ro} expected ${(er*100).toFixed(2)}%`)}
  const f=T.querySelector('tfoot tr');const tot=f?num(f.cells[1].innerText):null,sum=out.reduce((a,x)=>a+x.exp,0);
  if(out.length&&(tot==null||Math.abs(tot-sum)>Math.max(Math.abs(sum)*.02,2e6)))bad.push(`total ${f&&f.innerText} expected ${sum}`);
  if(f&&f.cells.length+3!==T.querySelector('thead tr').cells.length)bad.push('total row cells '+f.cells.length);
  return{gi,ri,sells:out.length,bad}},sel);
{const n=await netChk('#pvT');ok(n.gi>0&&n.ri>0&&n.sells>0&&!n.bad.length,'preview: Net gain and Net ROI on each sell, matching cost basis, with a total: '+JSON.stringify(n))}
const shown=Object.fromEntries(P.rows.map(r=>[r[0]+' '+r[1],+r[2].replace(/,/g,'')]));ok(last.tr.every(t=>Math.abs((shown[t.act+' '+t.acr]||0)-t.sh)<=Math.max(2,t.sh*.003)),'panel share counts match the preview job');
await page.fill('#pvAmt','10b');await page.waitForTimeout(300);const split=await page.evaluate(()=>[...document.querySelectorAll('#pvSplit tbody tr')].map(r=>[r.cells[0].innerText,+(t=>{const m=t.match(/([0-9.]+)([kmb])/);return m?+m[1]*({k:1e-6,m:1e-3,b:1}[m[2]]):0})(r.cells[2].innerText)]));
const buys=last.tr.filter(t=>t.act==='BUY').map(t=>t.acr),sells=last.tr.filter(t=>t.act==='SELL').map(t=>t.acr);
ok(split.length>=1&&Math.abs(split.reduce((a,r)=>a+r[1],0)-10)<0.2&&split.every(r=>buys.includes(r[0])&&!sells.includes(r[0])),'new cash: $10b goes only to what the preview buys, never to what it sells '+JSON.stringify(split)+' preview buys '+buys.join(','));
const al=await page.evaluate(()=>['#pvT','#pvSplit table'].map(s=>{const t=document.querySelector(s);if(!t)return true;const th=t.querySelector('thead th'),td=t.querySelector('tbody td');return getComputedStyle(th).textAlign===getComputedStyle(td).textAlign}));
ok(al.every(Boolean),'first column headers line up with their rows');
{const c=await page.evaluate(sel=>{const v=k=>{const d=document.createElement('i');d.style.color=`var(--${k})`;document.body.append(d);const x=getComputedStyle(d).color;d.remove();return x},up=v('up'),dn=v('dn');const P=[...document.querySelectorAll(sel)].filter(p=>/^(SELL|BUY)$/.test(p.textContent));return{n:P.length,bad:P.filter(p=>getComputedStyle(p).color!==(p.textContent==='SELL'?dn:up)).length}},'#pvT .pill');ok(c.n>0&&!c.bad,'SELL is red and BUY is green '+JSON.stringify(c))}
// 3b. sold early: sell one stock on the list, and more of it than the list asked, and leave the money as cash
{const keep=JSON.parse(JSON.stringify(STATE.holdings)),S=last.tr.filter(t=>t.act==='SELL').sort((a,b)=>b.v-a.v)[0],n=Math.floor(Math.min(trading(S.acr),S.sh*1.5)),got=Math.floor(n*STATE.prices[S.acr]*.999);add(S.acr,-n);await panel();
 const see=(c,typed)=>page.evaluate(([c,typed])=>{__qa.cash=c;document.querySelector("#pvAmt").value=typed;renderPreview();return{idle:document.querySelector('#pvIdle')?.innerText||'',rows:[...document.querySelectorAll('#pvSplit tbody tr')].map(r=>[r.cells[0].innerText,+r.cells[1].innerText.replace(/,/g,'')]),txt:document.querySelector("#pvSplit").innerText}},[c,typed]);
 const val=r=>r.rows.reduce((a,[ac,sh])=>a+sh*STATE.prices[ac],0),a=await see(got,''),b=await see(got,String(got)),c=await see(0,String(got)),z=await see(0,'');
 ok(/fund cash/.test(a.idle)&&Math.abs(val(a)-got)<got*.005,'sold early: the tool sees the cash by itself and places all of it '+JSON.stringify(a.rows));
 ok(a.rows.length&&a.rows.every(r=>buys.includes(r[0])),'  only into what tonight buys, never back into '+S.acr+' (sold past its target)');
 ok(JSON.stringify(a.rows)===JSON.stringify(b.rows),'  typing the same amount gives the same answer (the cash isn\'t counted twice)');
 ok(c.rows.length===a.rows.length&&c.rows.every((r,i)=>r[0]===a.rows[i][0]&&Math.abs(r[1]-a.rows[i][1])<=a.rows[i][1]*.01+2),'  and the same before the cash shows up in the books');
 ok(!z.idle&&/Type an amount/.test(z.txt),'  no cash and no amount: it just says where cash would go');
 // put the cash where it says, then tonight's list has nothing left to undo it
 for(const[ac,sh]of a.rows)add(ac,sh);console.log('preview after an early sale:',await job('preview.mjs',{NOW_TS:NOW+30,PREVIEW_FORCE:'1'}));const l2=(await unlock('out/preview.json')).snaps.at(-1);
 ok(!l2.tr.some(t=>(t.act==='SELL'&&a.rows.some(r=>r[0]===t.acr))||(t.act==='BUY'&&t.acr===S.acr)),'  after buying what it says, the next preview undoes none of it: '+(l2.tr.map(t=>t.act+' '+t.acr).join(', ')||'nothing left'));
 STATE.holdings=keep;fs.writeFileSync(path.join(repo,'preview-state.json'),JSON.stringify((x=>{x.snaps.pop();return x})(JSON.parse(fs.readFileSync(path.join(repo,'preview-state.json'),'utf8')))));await page.evaluate(()=>{document.querySelector("#pvAmt").value=''})}
// 4. make the preview moves early
const early=JSON.parse(JSON.stringify(STATE.holdings));apply(last.tr);
P=await panel();ok(P.rows.length===1&&/No moves/.test(P.rows[0][0]),'after making them early, the panel shows nothing left: '+JSON.stringify(P.rows));
console.log('preview after:',await job('preview.mjs',{NOW_TS:NOW+60,PREVIEW_FORCE:'1'}));ok((await unlock('out/preview.json')).snaps.at(-1).tr.length===0,'preview job agrees nothing is left');
// 5. tonight: the real plan, with prices where they ended the day
STATE.extraDay=T0;const pl=pool();
console.log('tonight:',await job('moves.mjs',{NOW_TS:T0+86400+900}));const tn=(await unlock('investors/moves.json')).days.at(-1);
const traded=tn.tr.reduce((a,t)=>a+t.v,0);ok(traded<pl*0.02,`tonight's real moves after doing the preview early: ${tn.tr.map(t=>t.act+' '+t.acr).join(', ')||'none'} (${(traded/pl*100).toFixed(2)}% of the pool, nothing done twice)`);
// control: had you waited, tonight's list would have been the preview's moves
fs.writeFileSync(path.join(repo,'investors/moves.json'),JSON.stringify(await FUNDCORE.lock({v:1,days:[plan]},KEY)));STATE.holdings=early;
await job('moves.mjs',{NOW_TS:T0+86400+900});const tc=(await unlock('investors/moves.json')).days.at(-1);
const same=last.tr.every(t=>{const x=tc.tr.find(y=>y.acr===t.acr&&y.act===t.act);return x&&Math.abs(x.sh-t.sh)<=t.sh*.02+2});
ok(same,'if you wait instead, tonight\'s real moves are the same as the preview: '+tc.tr.map(t=>t.act+' '+t.acr+' '+t.sh).join(', '));
ok(errs.length===0,'no page errors '+errs.slice(0,2).join(' | '));
await br.close();srv.close();fs.rmSync(repo,{recursive:true,force:true});console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
