// Drag-to-reorder test for cards and panels (mouse and touch), on a local copy of the page.
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import http from 'http';import fs from 'fs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks';let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const srv=http.createServer((q,r)=>{const p=SRC+decodeURIComponent(q.url.split('?')[0]).replace(/\/$/,'/index.html');if(fs.existsSync(p)){r.writeHead(200,{'Content-Type':p.endsWith('.html')?'text/html':'application/octet-stream'});r.end(fs.readFileSync(p))}else{r.writeHead(404);r.end()}}).listen(8788);
const br=await chromium.launch();
for(const touch of [false,true]){
  const ctx=await br.newContext(touch?{hasTouch:true,isMobile:true,viewport:{width:390,height:844}}:{viewport:{width:1300,height:900}});const page=await ctx.newPage();const cdp=touch?await ctx.newCDPSession(page):null;const T=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});const errs=[];page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|fetching the script|net::ERR|unsupported MIME type/.test(m.text()))errs.push('console: '+m.text()+' @'+(m.location().lineNumber||''))});
  await page.goto('http://127.0.0.1:8788/');await page.waitForFunction(()=>document.querySelectorAll('#ik>.kpi').length>=4,null,{timeout:60000});await page.waitForTimeout(1500);
  const order=()=>page.evaluate(()=>[...document.querySelectorAll('#ik>.kpi span')].map(s=>s.textContent.trim()));
  const before=await order();
  // drag the first card onto the third
  const drag=async(from,to)=>{await page.evaluate(f=>{const e=document.querySelector(f);scrollTo(0,e.getBoundingClientRect().top+scrollY-120)},from);await page.waitForTimeout(200);const a=await page.locator(from).boundingBox(),b=await page.locator(to).boundingBox();
    if(!touch){await page.mouse.move(a.x+20,a.y+20);await page.mouse.down();await page.mouse.move(a.x+40,a.y+30,{steps:3});await page.mouse.move(b.x+b.width/2+10,b.y+b.height/2,{steps:12});await page.mouse.up()}
    else{await T('touchStart',a.x+20,a.y+20);await page.waitForTimeout(600);for(let k=1;k<=12;k++){await T('touchMove',a.x+20+(b.x+b.width/2-a.x-20)*k/12,a.y+20+(b.y+b.height/2-a.y-20)*k/12);await page.waitForTimeout(30)}await T('touchEnd')}};
  const sy0=await page.evaluate(()=>{const e=document.querySelector('#ik>.kpi:nth-child(1)');return e.getBoundingClientRect().top+scrollY-120});await drag('#ik>.kpi:nth-child(1)','#ik>.kpi:nth-child(3)');await page.waitForTimeout(400);ok(Math.abs(await page.evaluate(()=>scrollY)-sy0)<150,`${touch?'touch':'mouse'}: page didn't jump while dragging`);
  const after=await order();ok(after[0]!==before[0]&&after.includes(before[0])&&after.indexOf(before[0])>=1,`${touch?'touch':'mouse'}: card moved (${before.slice(0,3).join(' / ')} -> ${after.slice(0,3).join(' / ')})`);
  await page.reload();await page.waitForFunction(()=>document.querySelectorAll('#ik>.kpi').length>=4);await page.waitForTimeout(2500);
  const kept=await order();ok(JSON.stringify(kept)===JSON.stringify(after),`${touch?'touch':'mouse'}: order kept after reload and re-render`);
  // a quick touch swipe on a card must still scroll, not drag
  if(touch){await page.evaluate(()=>{const e=document.querySelector('#ik>.kpi:nth-child(2)');scrollTo(0,e.getBoundingClientRect().top+scrollY-300)});const a=await page.locator('#ik>.kpi:nth-child(2)').boundingBox();
    await T('touchStart',a.x+20,a.y+40);for(let k=1;k<=6;k++){await T('touchMove',a.x+20,a.y+40-k*15);await page.waitForTimeout(16)}await T('touchEnd');
    await page.waitForTimeout(300);ok(JSON.stringify(await order())===JSON.stringify(kept),'touch: a quick swipe does not move cards')}
  // panel drag (Customize toolbar handle) on touch
  if(touch){const pids=()=>page.evaluate(()=>[...document.querySelectorAll('#sg-inv>.panel[data-pid]')].filter(p=>!p.hidden).map(p=>p.dataset.pid));const p0=await pids();
    await page.evaluate(pid=>{const p=document.querySelector(`[data-pid="${pid}"]`);scrollTo(0,p.getBoundingClientRect().top+scrollY-420)},p0[1]);await page.waitForTimeout(300);
    const hb=await page.locator(`[data-pid="${p0[1]}"] .pt.drag`).boundingBox();await T('touchStart',hb.x+hb.width/2,hb.y+hb.height/2);for(let k=1;k<=4;k++){await T('touchMove',200,hb.y-15*k);await page.waitForTimeout(30)}await T('touchEnd');
    await page.waitForTimeout(300);const p1=await pids();ok(p1.indexOf(p0[1])<p0.indexOf(p0[1]),`touch: panel moved by its handle (${p0.slice(0,2).join(',')} -> ${p1.slice(0,2).join(',')})`)}
  ok(errs.length===0,`${touch?'touch':'mouse'}: no page errors ${errs.slice(0,2).join(' | ')}`);await ctx.close()}
await br.close();srv.close();console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
