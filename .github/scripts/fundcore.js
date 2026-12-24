/* ---------- fund core: shared by the dashboard, the investor page and the background job ---------- */
const FUNDCORE=(()=>{
const isFirst=ts=>new Date(ts*1e3).getUTCDate()===1,LATE_FROM='2027-01',FEE=0.10;
// The manager's own account (D.residual) always earns on a deposit that month, whatever the day (Evan's rule, Dec 24, 2026).
// 39th family members pay no fee and (until LATE_FROM) earn on any deposit that month. Everyone else ("private investors", added after Dec 9 2026):
// deposits after the 1st start earning on the 1st of the next month, and 10% of each month's gains goes to the manager (only in months with a gain).
// D.family lists who is family; without the list (older records) everyone is family. The manager's own account is always family.
const isFam=(D,n)=>!D.family||n===D.residual||!!D.family[n];
const ymAdd=(ym,k)=>{const[y,m]=ym.split('-').map(Number),d=new Date(Date.UTC(y,m-1+k,1));return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')};
// This month's state. Deposits made on the 1st (Torn time) earn that month; from Jan 2027, deposits after the 1st wait and start earning on the
// 1st of the next month (until then the fund's return on that money goes to the manager's account, D.residual). Withdrawals stop earning right away.
// Evan's spare change (Dec 11). The fund keeps a cash book: money in (deposits, share sales after the 0.1% fee) minus money out (share buys,
// payouts). It can't go below zero: if a Torn day ends short, Evan paid the difference from his own pocket, and it becomes a top-up to his
// account (D.residual). Checked per day, so a deposit recorded after the buy it paid for, or a payout sent before the sale, isn't mistaken for
// his money. Cash the fund still has (sold and not yet reinvested, a deposit not yet invested) belongs to the fund and counts in its value.
// FL = {start, cash0, flows:[[ts, amount]]} from the live job; the top-ups are worked out fresh each time (D.autoTx), and locked into D.tx at month end.
function cashBook(D,FL,nowTs){if(!FL||!FL.start)return{cash:0,tx:[]};
  const ev=[];for(const t of D.tx||[])if(!t.auto&&t.ts>=FL.start&&t.amt>0)ev.push([t.ts,t.type==='dep'?t.amt:-t.amt]);
  for(const[ts,a]of FL.flows||[])if(ts>=FL.start)ev.push([ts,a]);ev.sort((a,b)=>a[0]-b[0]);
  let cash=FL.cash0||0,i=0;const tx=[];
  for(let d=Math.floor(FL.start/86400);d*86400<=nowTs;d++){const end=(d+1)*86400;while(i<ev.length&&ev[i][0]<end){cash+=ev[i][1];i++}
    if(cash<0){const ts=Math.min(end-1,Math.floor(nowTs)),amt=Math.ceil(-cash);
      tx.push({id:'auto'+d,ts,ym:new Date(ts*1e3).toISOString().slice(0,7),name:D.residual,type:'dep',amt,fee:0,kind:'topup',auto:true,desc:'Your own cash in that day\'s trades (worked out automatically)'});cash+=amt}}  // whole dollars; the cent left over stays as cash
  return{cash:Math.max(0,cash),tx}}
const allTx=D=>{const a=D.tx||[];if(!D.autoTx||!D.autoTx.length)return a;const ids=new Set(a.map(t=>t.id));return a.concat(D.autoTx.filter(t=>!ids.has(t.id)))};
function monthState(D,roi){
  const cur=D.cur,R={},mk=n=>R[n]||(R[n]={n,start:0,dep1:0,dep:0,wd:0,fee:0,tx:[]});
  for(const[n,h]of Object.entries(D.hist||{})){const r=h.find(x=>x[0]===cur);if(r&&r[1]>0)mk(n).start=r[1]}
  for(const t of allTx(D)){if(t.ym!==cur)continue;const o=mk(t.name);o.tx.push(t);
    if(t.type==='dep'){if(isFirst(t.ts)||(D.residual&&t.name===D.residual)||(t.ym<LATE_FROM&&isFam(D,t.name)))o.dep1+=t.amt;else o.dep+=t.amt}else{o.wd+=t.amt;o.fee+=t.fee||0}}
  // a withdrawal bigger than the money earning this month comes out of money waiting to earn next month
  let base=0,start=0;for(const o of Object.values(R)){const out=o.wd+o.fee,earn=o.start+o.dep1;o.base=Math.max(0,earn-out);o.dep=Math.max(0,o.dep-Math.max(0,out-earn));base+=o.base;start+=o.start}
  for(const o of Object.values(R)){const g=roi!=null?o.base*roi:null;o.fam=isFam(D,o.n);o.mfee=g!=null&&g>0&&!o.fam?g*FEE:0;o.earn=g!=null?g-o.mfee:null;o.bal=o.base+(o.earn||0)+o.dep}
  let pend=0;for(const o of Object.values(R))pend+=o.dep;
  return{rows:R,base,start,pend,work:base+pend};  // work = all the money invested this month (the return is measured on this)
}
// The manager's own account (D.residual, e.g. 'DF') is whatever is left in the fund after every other investor:
// residualStart = the fund's trading money at the close minus everyone else's new balances.
function closeMonth(D,roi,gain,fundMoney){ // lock in the month and start the next one
  if(D.autoTx){const ids=new Set((D.tx||[]).map(t=>t.id));for(const t of D.autoTx)if(t.ym===D.cur&&!ids.has(t.id))(D.tx=D.tx||[]).push({...t})}  // this month's spare-change top-ups become permanent
  const cur=D.cur,MS=monthState(D,roi),nx=ymAdd(cur,1);
  for(const o of Object.values(MS.rows)){const h=D.hist[o.n]||(D.hist[o.n]=[]),i=h.findIndex(r=>r[0]===cur),e=o.base*(1+roi)-o.mfee;  // the manager's fee stays in the fund and lands in the manager's account below
    if(o.base>0){const row=[cur,Math.round(o.base),Math.round(e)];if(o.mfee>0)row.push(Math.round(o.mfee));if(i>=0)h[i]=row;else h.push(row)}else if(i>=0)h.splice(i,1);
    const ns=(o.base>0?e:0)+o.dep;if(ns>=1)h.push([nx,Math.round(ns),null])}
  if(D.residual&&fundMoney!=null){let others=0;for(const[n,h]of Object.entries(D.hist))if(n!==D.residual){const r=h.find(x=>x[0]===nx);if(r)others+=r[1]}
    const h=D.hist[D.residual]||(D.hist[D.residual]=[]),i=h.findIndex(r=>r[0]===nx),v=Math.max(0,Math.round(fundMoney-others));if(i>=0)h[i][1]=v;else h.push([nx,v,null])}
  D.months.push([cur,Math.round(MS.base),Math.round(gain),+(roi*100).toFixed(4)]);D.cur=nx;D.mtd=null;D.updated=Date.now();
}
// sell fees already charged to investors who withdrew; Torn also counts them in the fund's fees, so they're added back to the gain
function feesCharged(D,untilTs){let f=0;for(const t of D.tx||[])if(t.ym===D.cur&&t.type==='wd'&&t.fee&&t.ts<=untilTs)f+=t.fee;return f}
// what the public pages may show: fund totals only, no names
function fundAgg(D){
  const MS=monthState(D,null);let dep=0,nAct=0,earned=0,nFormer=0;
  for(const o of Object.values(MS.rows)){dep+=o.dep;if(o.base>0||o.dep>0)nAct++}
  for(const[n,h]of Object.entries(D.hist||{})){for(const[ym,s,e]of h)if(ym<D.cur&&e>0)earned+=e-s;
    const o=MS.rows[n];if(!(o&&(o.base>0||o.dep>0))&&h.some(r=>r[0]<D.cur))nFormer++}
  const wfees=(D.tx||[]).filter(t=>t.ym===D.cur&&t.type==='wd'&&t.fee).map(t=>[t.ts,t.fee]);
  const f=MS.rows['39th'],fam=f?{name:'39th',base:Math.round(f.base),dep:Math.round(f.dep),hist:(D.hist['39th']||[]).map(r=>[r[0],Math.round(r[1]),r[2]==null?null:Math.round(r[2])])}:null;
  return{v:1,fam,cur:D.cur,months:D.months,start:Math.round(MS.start),base:Math.round(MS.base),dep:Math.round(dep),nAct,nFormer,earned:Math.round(earned),wfees,updated:D.updated||0};
}
// one investor's own records, for their secret link
function personal(D,name){const o={v:1,name,fam:isFam(D,name),family:{[name]:isFam(D,name)},fee:FEE,cur:D.cur,months:D.months,hist:{[name]:D.hist[name]||[]},tx:(D.tx||[]).filter(t=>t.name===name),updated:D.updated||0};if(name==='39th'&&D.shells)o.shells=D.shells;return o}
const C=globalThis.crypto,enc=new TextEncoder(),dec=new TextDecoder();
const b64=buf=>{const u=new Uint8Array(buf);let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function keyFor(secret,salt){
  const base=await C.subtle.importKey('raw',enc.encode(secret),'PBKDF2',false,['deriveKey']);
  return C.subtle.deriveKey({name:'PBKDF2',salt,iterations:150000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function lock(obj,secret){
  const salt=C.getRandomValues(new Uint8Array(16)),iv=C.getRandomValues(new Uint8Array(12)),k=await keyFor(secret,salt);
  const ct=await C.subtle.encrypt({name:'AES-GCM',iv},k,enc.encode(JSON.stringify(obj)));
  return{v:1,salt:b64(salt),iv:b64(iv),ct:b64(ct)};
}
async function unlock(box,secret){
  const k=await keyFor(secret,unb64(box.salt));
  return JSON.parse(dec.decode(await C.subtle.decrypt({name:'AES-GCM',iv:unb64(box.iv)},k,unb64(box.ct))));
}
async function fileId(token){const h=new Uint8Array(await C.subtle.digest('SHA-256',enc.encode('39th-fund|'+token)));return[...h.slice(0,12)].map(x=>x.toString(16).padStart(2,'0')).join('')}
const newToken=()=>b64(C.getRandomValues(new Uint8Array(18))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
// every file the site needs, from the full records. secret = the Torn API key that locks the full records.
async function publishFiles(D,secret){
  D.tokens=D.tokens||{};
  for(const n of Object.keys(D.hist||{}))if(!D.tokens[n])D.tokens[n]=newToken();
  for(const t of D.tx||[])if(!D.tokens[t.name])D.tokens[t.name]=newToken();
  const files={'investors/records.json':await lock(D,secret),'investors/fund.json':fundAgg(D)};
  for(const[n,tok]of Object.entries(D.tokens))files[`investors/p/${await fileId(tok)}.json`]=await lock(personal(D,n),tok);
  return files;
}
// Payments of 1b or more in the Torn log since `from` that aren't in the ledger and weren't ignored on the dashboard. The dashboard lists
// these to confirm, and a month only closes once its list is empty (or 48 hours after it ends). Fund money moves are billions (Evan, Dec 13).
// Matched: by the log id an entry was added with; else one to one by direction, amount, player and date; else as several entries
// recorded at one moment that add up to it (a 1.35b trade split 1b + 350m between two shells).
function unrecorded(D,money,names,from,ig){ig=Object.assign({ids:[],who:[]},ig||(D.settings&&D.settings.tst_logIgnore&&D.settings.tst_logIgnore.v)||{});const tx=D.tx||[];
  const used=new Set(),byId=new Set(tx.filter(t=>t.logId).map(t=>t.logId)),out=[];
  for(const m of (money||[]).filter(m=>m.ts>=from&&m.amt>=1e9&&!ig.ids.includes(m.id)&&!ig.who.includes(m.who)).sort((a,b)=>a.ts-b.ts)){
    if(byId.has(m.id))continue;
    const nm=((names||{})[m.who]||('player '+m.who)).toLowerCase(),ty=m.dir>0?'dep':'wd',ok=t=>!t.auto&&!t.logId&&!used.has(t.id)&&t.type===ty&&Math.abs(t.ts-m.ts)<3*86400;
    const hit=tx.find(t=>ok(t)&&Math.abs(t.amt-m.amt)<=1&&(!t.desc||String(t.desc).toLowerCase().includes(nm)||!/(from|to|by) /i.test(t.desc)));
    if(hit){used.add(hit.id);continue}
    const grp=Object.values(tx.filter(ok).reduce((g,t)=>((g[t.ts]=g[t.ts]||[]).push(t),g),{})).find(g=>g.length>1&&Math.abs(g.reduce((a,t)=>a+t.amt,0)-m.amt)<=1);
    if(grp){for(const t of grp)used.add(t.id);continue}out.push(m)}
  return out.sort((a,b)=>b.ts-a.ts)}
return{isFirst,isFam,FEE,ymAdd,feesCharged,cashBook,unrecorded,monthState,closeMonth,fundAgg,personal,lock,unlock,fileId,newToken,publishFiles};
})();
