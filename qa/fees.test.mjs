// Private-investor rules in the fund's accounting (fundcore.js), plus the dashboard and private-link displays:
//  - 39th family (everyone in the fund on Dec 9, 2026): nothing changes. Checked by running the old and new accounting side by side on random months.
//  - private investors: deposits after the 1st start earning on the 1st of the next month; 10% of each month's gain goes to the manager (Darkfire), never in a losing month.
import fs from 'fs';import path from 'path';
const SRC=process.env.SRC||'/home/claude/darkfire-stonks';
const load=f=>new Function(fs.readFileSync(f,'utf8')+'\nreturn FUNDCORE;')();
const NEW=load(path.join(SRC,'.github/scripts/fundcore.js')),OLD=fs.existsSync(path.join(SRC,'qa/fixtures/fundcore-before-fees.js'))?load(path.join(SRC,'qa/fixtures/fundcore-before-fees.js')):null;
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const ts=(ym,d)=>Date.UTC(+ym.slice(0,4),+ym.slice(5)-1,d,12)/1e3,clone=o=>JSON.parse(JSON.stringify(o));
// run a month: the fund's money at the close is all the money invested this month grown by roi (what Torn would show)
const close=(C,D,roi)=>{const MS=C.monthState(D,roi);C.closeMonth(D,roi,MS.work*roi,MS.work*(1+roi))};
const next=(D,n)=>{const r=(D.hist[n]||[]).find(x=>x[0]===D.cur);return r?r[1]:0},row=(D,n,ym)=>(D.hist[n]||[]).find(x=>x[0]===ym);
// 1. family-only fund: identical to the accounting before this change, over 400 random months
if(OLD){let same=true,rnd=1;const R=()=>(rnd=(rnd*16807)%2147483647)/2147483647;
  for(let k=0;k<20&&same;k++){const names=['39th','NDG','Cursed','Flamer','Darkfire'],D={v:1,cur:'2026-06',months:[],hist:{},tx:[],residual:'Darkfire',family:Object.fromEntries(names.map(n=>[n,true]))};
    for(const n of names)D.hist[n]=[[D.cur,Math.round(1e9+R()*5e10),null]];const E=clone(D);delete E.family;
    for(let m=0;m<20;m++){for(const X of [D,E]){}const tx=[];for(let j=0;j<3;j++){const n=names[Math.floor(R()*4)],dep=R()<.7;tx.push({id:'t'+m+j,ts:ts(D.cur,1+Math.floor(R()*27)),ym:D.cur,name:n,type:dep?'dep':'wd',amt:Math.round(R()*3e9),fee:dep?0:Math.round(R()*3e6)})}
      D.tx.push(...clone(tx));E.tx.push(...clone(tx));const roi=(R()-.3)*.04;close(NEW,D,roi);close(OLD,E,roi);
      if(JSON.stringify(D.hist)!==JSON.stringify(E.hist)||JSON.stringify(D.months)!==JSON.stringify(E.months)){same=false;console.log('differs at',D.cur)}}}
  ok(same,'39th family: balances identical to before the change over 400 random months (deposits on any day, withdrawals, gains and losses)')}
else console.log('(skipping the before/after comparison: qa/fixtures/fundcore-before-fees.js missing)');
// 1b. from 2027, a mid-month deposit waits for the 1st for everyone except Darkfire (his own money, typed in or worked out automatically)
{const D={v:1,cur:'2027-02',months:[],residual:'Darkfire',family:{'39th':true,NDG:true,Darkfire:true},hist:{'39th':[['2027-02',400e9,null]],NDG:[['2027-02',150e9,null]],Darkfire:[['2027-02',25e9,null]]},tx:[
  {id:'a',ts:ts('2027-02',15),ym:'2027-02',name:'Darkfire',type:'dep',amt:3e9,fee:0},{id:'b',ts:ts('2027-02',15),ym:'2027-02',name:'NDG',type:'dep',amt:2e9,fee:0}]};D.autoTx=[{id:'auto1',ts:ts('2027-02',20),ym:'2027-02',name:'Darkfire',type:'dep',amt:5e9,fee:0,kind:'topup',auto:true}];
 const M=NEW.monthState(D,.02);ok(M.rows.Darkfire.base===33e9&&M.rows.Darkfire.dep===0,'Darkfire\'s mid-month deposits earn right away (33b earning)');ok(M.rows.NDG.base===150e9&&M.rows.NDG.dep===2e9,'  NDG\'s still waits for the 1st');
 const w=M.work*1.02;close(NEW,D,.02);ok(Math.abs(Object.keys(D.hist).reduce((q,n)=>q+next(D,n),0)-w)<3,'  and every dollar is accounted for')}
// 2. a private investor joins with $10b on Dec 9
const base=()=>({v:1,cur:'2026-12',months:[],residual:'Darkfire',family:{'39th':true,NDG:true,Darkfire:true},hist:{'39th':[['2026-12',400e9,null]],NDG:[['2026-12',150e9,null]],Darkfire:[['2026-12',25e9,null]]},tx:[]});
let D=base();D.tx.push({id:'p1',ts:ts('2026-12',9),ym:'2026-12',name:'Newbie',type:'dep',amt:10e9,fee:0});
let MS=NEW.monthState(D,.02);ok(MS.rows.Newbie.base===0&&MS.rows.Newbie.dep===10e9&&MS.rows.Newbie.earn===0,'Dec 9 deposit from a private investor earns nothing in December');
const fundDec=MS.work*1.02;close(NEW,D,.02);ok(next(D,'Newbie')===10e9,'and starts January with exactly $10b');
const others=Object.keys(D.hist).filter(n=>n!=='Darkfire').reduce((a,n)=>a+next(D,n),0);ok(Math.abs(next(D,'Darkfire')+others-fundDec)<2,'December: every dollar of the fund is accounted for');
ok(Math.abs(next(D,'Darkfire')-(25e9*1.02+10e9*.02))<2,'December\'s return on the waiting $10b goes to Darkfire ($200m)');
// 3. January +2%: Newbie keeps 90% of the gain; the 10% fee lands in Darkfire
const darkBefore=next(D,'Darkfire');MS=NEW.monthState(D,.02);ok(Math.abs(MS.rows.Newbie.mfee-20e6)<1&&Math.abs(MS.rows.Newbie.earn-180e6)<1,'January +2%: Newbie earns $180m, fee $20m');
const fundJan=MS.work*1.02;close(NEW,D,.02);const r=row(D,'Newbie','2027-01');
ok(r&&r[2]===10.18e9&&r[3]===20e6,'January closes at $10.18b with the $20m fee recorded on the month');
ok(Math.abs(next(D,'Darkfire')-(darkBefore*1.02+20e6))<2,'the $20m fee goes to Darkfire');
ok(Math.abs(Object.keys(D.hist).reduce((a,n)=>a+next(D,n),0)-fundJan)<2,'January: every dollar of the fund is accounted for');
ok(next(D,'39th')===Math.round(400e9*1.02**2)&&next(D,'NDG')===Math.round(150e9*1.02**2),'39th and NDG get the full return both months, no fee');
// 4. a losing month: no fee
MS=NEW.monthState(D,-.01);ok(MS.rows.Newbie.mfee===0&&Math.abs(MS.rows.Newbie.earn+101.8e6)<1,'February -1%: no fee, Newbie loses 1% like everyone');
close(NEW,D,-.01);ok(row(D,'Newbie','2027-02').length===3,'no fee recorded in a losing month');
// 5. a private deposit on the 1st earns that month
D.tx.push({id:'p2',ts:ts(D.cur,1),ym:D.cur,name:'Newbie',type:'dep',amt:5e9,fee:0});MS=NEW.monthState(D,.01);ok(MS.rows.Newbie.dep===0&&MS.rows.Newbie.base>15e9,'a private deposit made on the 1st earns that month');
// 6. a new investor ticked as 39th family: December deposit earns December, no fee
D=base();D.family.Cousin=true;D.tx.push({id:'f1',ts:ts('2026-12',9),ym:'2026-12',name:'Cousin',type:'dep',amt:10e9,fee:0});MS=NEW.monthState(D,.02);
ok(MS.rows.Cousin.base===10e9&&MS.rows.Cousin.mfee===0&&MS.rows.Cousin.earn===200e6,'a new investor ticked as family earns December on a Dec 9 deposit, no fee');
// 7. records from before the change (no family list): everyone is family, nothing changes
D=base();delete D.family;D.tx.push({id:'o1',ts:ts('2026-12',9),ym:'2026-12',name:'Someone',type:'dep',amt:10e9,fee:0});MS=NEW.monthState(D,.02);ok(MS.rows.Someone.base===10e9&&MS.rows.Someone.mfee===0,'records without a family list: everyone treated as family');
// 8. the private link carries the fee status
D=base();D.tx.push({id:'p1',ts:ts('2026-12',9),ym:'2026-12',name:'Newbie',type:'dep',amt:10e9,fee:0});ok(NEW.personal(D,'Newbie').fam===false&&NEW.personal(D,'39th').fam===true,'private links know who pays the fee');
console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');process.exit(fails?1:0);
