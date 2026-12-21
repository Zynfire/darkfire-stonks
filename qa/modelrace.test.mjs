// Model race panel (Terminal): five models' paper portfolios from the hourly job, locked with the Torn key. Made-up race in the real shape.
// Run: node qa/modelrace.test.mjs
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import fs from 'fs';import os from 'os';import path from 'path';
import {STATE,initPrices,serve,handle} from './fake.mjs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks',KEY='FAKEKEYFAKEKEY12',PORT=8821,BASE=`http://127.0.0.1:${PORT}`;
const repo=fs.mkdtempSync(path.join(os.tmpdir(),'qa-'));for(const f of ['dashboard/index.html','.github/scripts/fundcore.js'])fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true}),fs.copyFileSync(path.join(SRC,f),path.join(repo,f));
fs.mkdirSync(path.join(repo,'investors'),{recursive:true});STATE.repo=repo;initPrices();
const FC=new Function(fs.readFileSync(path.join(SRC,'.github/scripts/fundcore.js'),'utf8')+'\nreturn FUNDCORE;')();
STATE.holdings={ELT:9e8,LSC:3e8,IIL:1.4e9};
const ym=new Date().toISOString().slice(0,7),pm=FC.ymAdd(ym,-1),now=Math.floor(Date.now()/1e3);
const rec={v:1,cur:ym,months:[[pm,404e9,-2e9,-0.495]],residual:'Darkfire',family:{'39th':true,Darkfire:true},hist:{'39th':[[pm,303e9,301.5e9],[ym,301.5e9,null]],Darkfire:[[pm,101e9,100.5e9],[ym,100.5e9,null]]},
  tx:[],updated:Date.now()-3600e3,settings:{}};
fs.writeFileSync(path.join(repo,'investors/records.json'),JSON.stringify(await FC.lock(rec,KEY)));
// a made-up race: 12 finished days plus today, valued every hour
const DAY=86400,today0=Math.floor(now/DAY)*DAY,start=today0-13*DAY,blind=JSON.parse(fs.readFileSync(path.join(SRC,'.github/scripts/models/blind.json'),'utf8'));
const MD=[['current','Current model',.0012],['supermodel','Supermodel',.0010],['combined','Combined',.0009],['astra','Astra',.0016],['fable','Fable',.0008],['neon','Neon',.0005]];
let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647-.5;
const race=at=>({v:1,at,start,lastDay:today0-DAY,h4last:today0-4*3600,missing:[],stale:[],live:at-120,prices:{},blind,models:MD.map(([key,name,mu])=>{
  const days=[],hourly=[];let E=1;for(let d=start;d<today0;d+=DAY){const fee=d===start?0:.0004;E*=1-fee;days.push([d,+E.toFixed(7),key==='astra'?{YAZ:1}:{YAZ:.5,LSC:.3,ELT:.2},fee]);
    hourly.push([d+DAY,+E.toFixed(7)]);let v=E;const end=Math.min(d+2*DAY,at);for(let t=d+DAY+3600;t<end&&t<d+2*DAY;t+=3600){v*=1+mu/24+rnd()*.002;hourly.push([t,+v.toFixed(7)])}
    if(d+DAY<today0-DAY)E=v*(1+rnd()*.001)}
  return{key,name,who:'test',code:'x',lastDay:today0-DAY,h4last:0,days,hourly,joined:key==='supermodel'?today0-2*DAY:today0-7*DAY}})});
const R0=race(now-300);let RACEBOX=JSON.stringify(await FC.lock(R0,KEY)),served=0;
const srv=await serve(PORT);let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const br=await chromium.launch();const ctx=await br.newContext({viewport:{width:1300,height:900}});
await ctx.addInitScript(k=>{try{if(!localStorage.getItem('tst_key'))localStorage.setItem('tst_key',JSON.stringify(k))}catch(e){}},KEY);
await ctx.route('**/*',async r=>{const u=new URL(r.request().url());let p=null;if(u.host==='127.0.0.1:'+PORT)return r.continue();
  if(u.host==='raw.githubusercontent.com'&&u.pathname==='/Zynfire/darkfire-stonks/models/models.json'){served++;return RACEBOX?r.fulfill({status:200,body:RACEBOX,contentType:'text/plain'}):r.fulfill({status:404,body:'404: Not Found'})}
  if(u.host==='api.torn.com')p=u.pathname+u.search;else if(u.host==='tornsy.com')p='/tornsy/'+u.pathname.split('/').pop().split('?')[0]+u.search;
  else if(u.host==='raw.githubusercontent.com'&&u.pathname.includes('/main/investors/'))p='/repo/investors/'+u.pathname.split('/main/investors/')[1];
  if(p==null)return r.abort();const[st,b,t]=handle(new URL(p,'http://x'));return r.fulfill({status:st,body:b,contentType:t})});
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text())});
const load=async h=>{await page.goto('about:blank');await page.goto(BASE+'/repo/dashboard/index.html#'+h);await page.waitForFunction(()=>window.__qa&&__qa.IM&&document.querySelector('#fk .kpi'),null,{timeout:60000});await page.waitForTimeout(1500)};
const vis=sel=>page.evaluate(s=>{const e=document.querySelector(s);return!!e&&e.offsetParent!==null},sel);
const txt=sel=>page.evaluate(s=>(document.querySelector(s)||{}).innerText||'',sel);

await load('terminal');
ok(await vis('[data-pid="p-race"]'),'Model race shows on the Terminal');
ok(served>0,'it reads the race from the models branch');
await page.waitForFunction(n=>document.querySelectorAll('#raceT tbody tr').length===n,MD.length,{timeout:60000}).catch(()=>{});
const K=await page.evaluate(()=>[...document.querySelectorAll('#raceK .kpi')].map(k=>k.innerText.replace(/\s+/g,' ').replace(/^⋯ /,'')));
ok(K.length===5,'5 summary cards: '+K.map(k=>k.slice(0,60)).join(' | '));
ok(!/NaN|undefined|Infinity|n\/a/.test(K.join(' ')),'  no NaN, undefined or n/a in them');
const LEAD=R0.models.slice().sort((a,b)=>b.hourly.at(-1)[1]-a.hourly.at(-1)[1])[0].name;
ok(new RegExp('LEADER\\s*'+LEAD,'i').test(K[0]),'  the leader is the model furthest ahead ('+LEAD+'): '+K[0]);
ok(new RegExp('#\\d of '+MD.length).test(K[1]),'  your current model\'s place: '+K[1]);
const rows=await page.evaluate(()=>[...document.querySelectorAll('#raceT tbody tr')].map(r=>({t:r.innerText.replace(/\s+/g,' '),hi:!!r.getAttribute('style')})));
ok(rows.length===MD.length&&rows[0].t.includes(LEAD)&&/leader/.test(rows[0].t),'table: every model, leader first ('+rows.map(r=>r.t.split(' ')[0]).join(', ')+')');
ok(rows.filter(r=>r.hi).length===1&&/Current model/.test(rows.find(r=>r.hi).t),'  your current model is the highlighted row');
ok(rows.some(r=>/YAZ 100%/.test(r.t))&&rows.some(r=>/YAZ 50%, LSC 30%, ELT 20%/.test(r.t)),'  shows what each model holds');
ok(!/NaN|undefined|Infinity/.test(rows.map(r=>r.t).join(' ')),'  no NaN in the table');
const jn=await page.evaluate(()=>({dash:document.querySelectorAll('#raceChart polyline[stroke-dasharray]').length,sub:[...document.querySelectorAll('#raceT .rjoin')].map(e=>e.closest('tr').innerText.split('\n')[0])}));
ok(jn.dash===1&&jn.sub.length===1&&/Supermodel/.test(jn.sub[0]),'a model that joined late: its replayed days are dashed and the table says when it went live ('+JSON.stringify(jn)+')');
const ch=await page.evaluate(()=>({line:document.querySelectorAll('#raceChart polyline:not([stroke-dasharray])').length,bars:document.querySelectorAll('#raceDay rect').length,blind:document.querySelectorAll('#raceBlind polyline').length,leg:document.querySelector('#raceLeg').innerText.replace(/\s+/g,' ')}));
ok(ch.line===MD.length,'hourly growth chart: a line per model ('+ch.line+')');ok(ch.bars>=MD.length*4&&ch.bars%MD.length===0,'day-by-day chart: a bar per model per day ('+ch.bars+' bars)');ok(ch.blind===MD.length,'blind test chart: a line per model ('+ch.blind+')');
ok(/Current model/.test(ch.leg)&&/Neon/.test(ch.leg),'  legend: '+ch.leg);
const note=await txt('#raceNote');ok(/joined later/.test(note),'  note explains the dashed line');ok(/midnight close/.test(note)&&/last run/.test(note)&&!/NaN|undefined|hasn't run/.test(note),'note explains the race and when it last ran');
// hover each chart
for(const[id,re]of[['#raceChart',/TCT/],['#raceDay',/Today so far|[A-Z][a-z]{2} \d/],['#raceBlind',/End of|Start/]]){await page.evaluate(s=>document.querySelector(s).scrollIntoView({block:'center'}),id);await page.waitForTimeout(600);const bb=await page.locator(id).boundingBox();
  let tip='';for(let a=0;a<4&&!re.test(tip);a++){await page.mouse.move(bb.x+bb.width*(.6+a*.05),bb.y+bb.height/2);await page.waitForTimeout(200);await page.mouse.move(bb.x+bb.width*(.62+a*.05),bb.y+bb.height/2+3);await page.waitForTimeout(500);
    tip=await page.evaluate(()=>{const t=document.querySelector('.tip');return t&&!t.hidden?t.innerText:''})}  // retried: a busy machine can miss the first move
  const names=MD.filter(m=>tip.includes(m[1])).length;
  ok(re.test(tip)&&names===MD.length,`  hovering ${id} lists every model: ${tip.replace(/\s+/g,' ').slice(0,120)}`)}
// a job that stopped running says so
RACEBOX=JSON.stringify(await FC.lock(race(now-6*3600),KEY));await page.evaluate(()=>__qa.pullRace?__qa.pullRace():null);
await load('terminal');await page.waitForFunction(()=>/hasn't run/.test(document.querySelector('#raceNote')?.textContent||''),null,{timeout:30000}).catch(()=>{});
ok(/hasn't run for 6 hours/.test(await txt('#raceNote')),'a race job that stopped running is flagged: '+(await txt('#raceNote')).match(/The race job[^.]*\./));
// before the first run: a clear waiting message, no errors
RACEBOX=null;await load('terminal');await page.waitForTimeout(1500);
const k0=await txt('#raceK');ok(/Waiting for the first run/.test(k0)&&(await page.evaluate(()=>document.querySelectorAll('#raceT tr').length))===0,'before the first run: "Waiting for the first run", no table');
// phone width
RACEBOX=JSON.stringify(await FC.lock(race(now-300),KEY));await page.setViewportSize({width:390,height:844});await load('terminal');
await page.waitForFunction(n=>document.querySelectorAll('#raceT tbody tr').length===n,MD.length,{timeout:60000}).catch(()=>{});
ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'phone width: the page does not scroll sideways');
ok(await page.evaluate(n=>document.querySelectorAll('#raceChart polyline:not([stroke-dasharray])').length===n&&document.querySelector('#raceChart').clientWidth>300,MD.length),'phone width: the hourly chart still draws');
const over=await page.evaluate(()=>[...document.querySelectorAll('#raceK .kpi')].filter(k=>k.offsetParent).map(k=>{const s=k.querySelector('strong');return s.scrollWidth>s.clientWidth+1?k.querySelector('span').innerText:null}).filter(Boolean));
ok(over.length===0,'phone width: every card\'s big number fits'+(over.length?': '+over.join(', '):''));
ok(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();srv.close();console.log(fails?fails+' FAILED':'ALL PASSED');process.exit(fails?1:0);
