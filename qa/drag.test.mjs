// Drag-to-reorder test for cards and panels (mouse and touch), on a local copy of the page.
import pw from '/opt/npm-tools/node_modules/playwright/index.js';const {chromium}=pw;import http from 'http';import fs from 'fs';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks';let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const srv=http.createServer((q,r)=>{const p=SRC+decodeURIComponent(q.url.split('?')[0]).replace(/\/$/,'/index.html');if(fs.existsSync(p)){r.writeHead(200,{'Content-Type':p.endsWith('.html')?'text/html':'application/octet-stream'});r.end(fs.readFileSync(p))}else{r.writeHead(404);r.end()}}).listen(8788);
const br=await chromium.launch();
for(const touch of [false,true]){
  const ctx=await br.newContext(touch?{hasTouch:true,isMobile:true,viewport:{width:390,height:844}}:{viewport:{width:1300,height:900}});const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));
  await page.goto('http://127.0.0.1:8788/');await page.waitForFunction(()=>document.querySelectorAll('#ik>.kpi').length>=4,null,{timeout:60000});await page.waitForTimeout(1500);
  const order=()=>page.evaluate(()=>[...document.querySelectorAll('#ik>.kpi span')].map(s=>s.textContent.trim()));
  const before=await order();
  // drag the first card onto the third
  const drag=async(from,to)=>{await page.evaluate(f=>{const e=document.querySelector(f);scrollTo(0,e.getBoundingClientRect().top+scrollY-120)},from);await page.waitForTimeout(200);const a=await page.locator(from).boundingBox(),b=await page.locator(to).boundingBox();
    if(!touch){await page.mouse.move(a.x+20,a.y+20);await page.mouse.down();await page.mouse.move(a.x+40,a.y+30,{steps:3});await page.mouse.move(b.x+b.width/2+10,b.y+b.height/2,{steps:12});await page.mouse.up()}
    else await page.evaluate(async([a,b,from])=>{const el=document.querySelector(from),ev=(t,x,y)=>new PointerEvent(t,{bubbles:true,cancelable:true,pointerType:'touch',pointerId:7,clientX:x,clientY:y,button:0,isPrimary:true});
      (el.querySelector('span')||el).dispatchEvent(ev('pointerdown',a.x+20,a.y+20));await new Promise(r=>setTimeout(r,500));for(let k=1;k<=12;k++){const x=a.x+20+(b.x+b.width/2-a.x-20)*k/12,y=a.y+20+(b.y+b.height/2-a.y-20)*k/12;document.dispatchEvent(ev('pointermove',x,y));await new Promise(r=>setTimeout(r,16))}document.dispatchEvent(ev('pointerup',b.x+b.width/2,b.y+b.height/2))},[a,b,from])};
  await drag('#ik>.kpi:nth-child(1)','#ik>.kpi:nth-child(3)');await page.waitForTimeout(400);
  const after=await order();ok(after[0]!==before[0]&&after.includes(before[0])&&after.indexOf(before[0])>=1,`${touch?'touch':'mouse'}: card moved (${before.slice(0,3).join(' / ')} -> ${after.slice(0,3).join(' / ')})`);
  await page.reload();await page.waitForFunction(()=>document.querySelectorAll('#ik>.kpi').length>=4);await page.waitForTimeout(2500);
  const kept=await order();ok(JSON.stringify(kept)===JSON.stringify(after),`${touch?'touch':'mouse'}: order kept after reload and re-render`);
  // a quick touch swipe on a card must still scroll, not drag
  if(touch){await page.evaluate(()=>{const e=document.querySelector('#ik>.kpi:nth-child(2)');scrollTo(0,e.getBoundingClientRect().top+scrollY-300)});const a=await page.locator('#ik>.kpi:nth-child(2)').boundingBox();
    await page.evaluate(async a=>{const el=document.querySelector('#ik>.kpi:nth-child(2)'),ev=(t,x,y)=>new PointerEvent(t,{bubbles:true,cancelable:true,pointerType:'touch',pointerId:8,clientX:x,clientY:y,isPrimary:true});el.dispatchEvent(ev('pointerdown',a.x+20,a.y+40));for(let k=1;k<=6;k++){document.dispatchEvent(ev('pointermove',a.x+20,a.y+40-k*15));await new Promise(r=>setTimeout(r,16))}document.dispatchEvent(ev('pointercancel',a.x+20,a.y-50))},a);
    await page.waitForTimeout(300);ok(JSON.stringify(await order())===JSON.stringify(kept),'touch: a quick swipe does not move cards')}
  // panel drag (Customize toolbar handle) on touch
  if(touch){const pids=()=>page.evaluate(()=>[...document.querySelectorAll('#sg-inv>.panel[data-pid]')].filter(p=>!p.hidden).map(p=>p.dataset.pid));const p0=await pids();
    await page.evaluate(async pid=>{const p=document.querySelector(`[data-pid="${pid}"]`);scrollTo(0,p.getBoundingClientRect().top+scrollY-420);await new Promise(r=>setTimeout(r,200));
      const hb=p.querySelector('.pt.drag').getBoundingClientRect(),el=document.elementFromPoint(hb.x+hb.width/2,hb.y+hb.height/2),ev=(ty,x,y)=>new PointerEvent(ty,{bubbles:true,cancelable:true,pointerType:'touch',pointerId:9,clientX:x,clientY:y,isPrimary:true});
      el.dispatchEvent(ev('pointerdown',hb.x+5,hb.y+5));for(let k=1;k<=4;k++){document.dispatchEvent(ev('pointermove',200,hb.y-15*k));await new Promise(r=>setTimeout(r,16))}document.dispatchEvent(ev('pointerup',200,hb.y-60))},p0[1]);
    await page.waitForTimeout(300);const p1=await pids();ok(p1.indexOf(p0[1])<p0.indexOf(p0[1]),`touch: panel moved by its handle (${p0.slice(0,2).join(',')} -> ${p1.slice(0,2).join(',')})`)}
  ok(errs.length===0,`${touch?'touch':'mouse'}: no page errors ${errs.slice(0,2).join(' | ')}`);await ctx.close()}
await br.close();srv.close();console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
