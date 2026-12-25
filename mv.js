// What you did differently from one list to the next, priced: every trade at its real time and price against the list's own prices.
// Each stock's trades fill the list's move first (gain or loss: the price you got against the list's price). Anything past that is your own move
// (against the price at the next list), and a listed move you skipped is what it would have made. What's left over (small amounts the list skips) goes in "other", so it always adds up to the day's difference.
function moveDetail(E,N,diff,trades){
  const px=E.px||{},nx=N.px||{},a0=E.at/1e3,b0=N.at/1e3,L={},out=[];for(const t of E.tr||[])L[t.acr]=(L[t.acr]||0)+(t.act==='SELL'?-1:1)*t.sh;
  const by={};for(const t of trades||[]){const f=t[6]==null?1:t[6];if(!(t[0]>a0&&t[0]<=b0)||!(f>0)||!(t[3]>0))continue;(by[t[1]]=by[t[1]]||[]).push({ts:t[0],d:t[2],n:t[3]*f,p:(t[4]+(t[2]<0?t[5]||0:0))/t[3]})}
  for(const a of new Set([...Object.keys(L),...Object.keys(by)])){const p0=px[a],p1=nx[a];if(!(p0>0&&p1>0))continue;const T=(by[a]||[]).sort((x,y)=>x.ts-y.ts),dir=Math.sign(L[a]||0);const all=Math.abs(L[a]||0);let left=all;
    const g={};const put=(k,t,n)=>{const o=g[k+t.d]=g[k+t.d]||{a,k,d:t.d,n:0,v:0,t0:t.ts,t1:t.ts,eff:0};o.n+=n;o.v+=n*t.p;o.t1=t.ts;o.eff+=k==='list'?t.d*n*(p0-t.p):t.d*n*(p1-t.p)-(t.d<0?n*t.p*.001:0)};
    for(const t of T){let n=t.n;if(t.d===dir&&left>0){const q=Math.min(n,left);put('list',t,q);left-=q;n-=q}if(n>1e-6)put('own',t,n)}
    if(dir&&left>.5&&left*p0>5e7)out.push({a,k:'miss',d:dir,part:left<all*.98,n:left,v:left*p0,eff:-dir*left*(p1-p0)+(dir<0?left*p0*.001:0),p0,p1});
    for(const o of Object.values(g))out.push({...o,more:o.k==='own'&&o.d===dir,p:o.v/o.n,p0,p1})}
  const big_=out.filter(o=>o.v>=5e7||Math.abs(o.eff)>=5e6).sort((x,y)=>Math.abs(y.eff)-Math.abs(x.eff)),other=diff-big_.reduce((q,o)=>q+o.eff,0);
  return{items:big_,other}}
const mvT=ts=>new Date(ts*1e3).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const mvHrs=s=>{const h=s/3600;return h<1?Math.max(1,Math.round(s/60))+' min':h<1.5?'1 hour':Math.round(h)+' hours'};
const mvWent=c=>Math.abs(c)<5e-5?'barely moved':(c>0?'rose ':'fell ')+Math.abs(c*100).toFixed(Math.abs(c)<.001?2:1)+'%';
function moveItem(o,E,N){ // one line per move: what happened, and what came of it
  const amt=big(o.v),did=o.d<0?'Sold':'Bought',dol=v=>'$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),when=mvT(o.t0)+(o.t1-o.t0>600?' to '+mvT(o.t1):''),it=E.back?'the model':'the list';
  if(o.k==='miss')return`T${it.slice(1)} said ${o.d<0?'sell':'buy'} ${amt}${o.part?' more than you did':", and you didn't"}. It ${mvWent(o.p1/o.p0-1)} by the next list.`;
  if(o.k==='list'){const a=o.t0-E.at/1e3,b=o.t1-E.at/1e3;return`${did} ${amt} ${E.back?'like the model':'from the list'} at ${dol(o.p)}, ${when} (${b-a>5400?'up to '+mvHrs(b):mvHrs(a)} after the list${E.back?' would have come':' came'} out). The list's price was ${dol(o.p0)}.`}
  return`${did} ${amt} ${o.more?`more than ${it} asked`:`that wasn't on ${it==='the list'?'the list':"the model's list"}`} at ${dol(o.p)}, ${when} (${o.t1-o.t0>5400?'up to ':''}${mvHrs(N.at/1e3-o.t0)} before the next list). It ${mvWent(o.p1/o.p-1)} after that.`}
function moveLine(D,r,E,N){ // the main strategic difference, in a sentence or two
  const I=D.items.filter(o=>o.k!=='miss'||o.v>=(E.pool||1)*.003||Math.abs(o.eff)>=5e7),pool=E.pool||1,names=L=>{const n=[...new Set(L.map(o=>o.a))].slice(0,3);return n.length>1?n.slice(0,-1).join(', ')+' and '+n.at(-1):n[0]},sum=L=>L.reduce((q,o)=>q+o.eff,0),m=v=>big(Math.abs(v)),B=!!r.back,pre=B?"You weren't following the model yet. ":'';
  const S=(k,d)=>I.filter(o=>o.k===k&&(!d||o.d===d)),small=Math.max(1.5e8,pool*.0003);
  if(Math.abs(r.diff)<small&&!I.some(o=>o.k!=='list'&&Math.abs(o.eff)>=small)){if(!I.length&&!(E.tr||[]).length)return pre+'Nothing to do that day, and you left it alone.';
    return pre+(S('own').length||S('miss').length?'You did a few things differently, but it came out about even.':B?'You and the model came out about even.':'You made the same moves as the model and came out about even.')}
  const s=Math.sign(r.diff)||1,W=[['sell',S('own',-1)],['buy',S('own',1)],['list',S('list')],['miss',S('miss')]].map(([k,L])=>({k,L:L.slice().sort((x,y)=>s*(y.eff-x.eff)),e:sum(L)})).filter(w=>w.L.length).sort((x,y)=>s*(y.e-x.e)),w=W[0];
  if(!w||s*w.e<=0)return pre+`You finished ${m(r.diff)} ${s>0?'ahead of':'behind'} the model, mostly from small differences in what you held.`;
  const top=w.L.filter(o=>s*o.eff>0&&Math.abs(o.eff)>=Math.abs(w.L[0].eff)*.25),t=top[0],one=top.length===1,hr=N.at/1e3-t.t0,ch=t.p1/(t.k==='miss'?t.p0:t.p)-1,c1=one?` (${pct(ch,1)})`:'',they=one?'it':'they',early=!B&&hr>10800;let x;
  if(w.k==='sell')x=(one&&t.more&&!B?`You sold ${big(t.v)} more ${t.a} than the list asked${early?`, about ${mvHrs(hr)} before the next one`:''}`:`You sold ${names(top)} ${B?'on your own':early?`about ${mvHrs(hr)} before the next list`:"when the list hadn't asked for it"}`)+
    (s<0&&ch<.0015?`. ${one?'It':'They'} barely moved after that, so most of the cost was the sell fee: ${m(w.e)}.`:`, and ${they} ${s<0?'kept rising':'dropped after that'}${c1}. Selling ${early?'early ':''}${s<0?'cost':'saved'} you ${m(w.e)}.`);
  else if(w.k==='buy')x=(one&&t.more&&!B?`You bought ${big(t.v)} more ${t.a} than the list asked`:`You bought ${names(top)} on your own${B?'':', not from the list'}`)+`, and ${they} ${s>0?'went up':'went down'}${c1}. That ${s>0?'made':'cost'} you ${m(w.e)}.`;
  else if(w.k==='miss'){const v=o=>o.d<0?'sell':'buy',mix=top.some(o=>o.d!==t.d);x=(mix?`${B?'The model':'The list'} said ${['sell','buy'].map(k=>[k,top.filter(o=>v(o)===k)]).filter(y=>y[1].length).map(([k,L])=>k+' '+names(L)).join(' and ')}, and you didn't`:top.every(o=>o.part)?`You ${t.d<0?'sold':'bought'} less ${names(top)} than the ${B?'model wanted':'list asked'}`:`${B?'The model':'The list'} said ${v(t)} ${names(top)}, and you didn't`)+`${one?`. It ${mvWent(ch)}`:''}. That ${s>0?'made':'cost'} you ${m(w.e)}.`}
  else{const lag=Math.max(...top.map(o=>o.t1))-E.at/1e3;x=B?`You made some of the same trades, at ${s>0?'better':'worse'} prices, mostly on ${names(top)}. That ${s>0?'made':'cost'} you ${m(w.e)}.`:`You made the list's moves${lag>3600?` up to ${mvHrs(lag)} after it came out`:''}, and prices had moved ${s>0?'your way':'against you'} by then, mostly on ${names(top)}. The timing ${s>0?'made':'cost'} you ${m(w.e)}.`}
  const o=W.slice(1).filter(y=>s*y.e<0).sort((a,b)=>s*(a.e-b.e))[0];
  if(o&&Math.abs(o.e)>=Math.max(1e8,Math.abs(w.e)*.05)){const g=o.e>0,back=s<0?'made back':'cost',n=names(o.L.filter(y=>s*y.eff<0).sort((a,b)=>s*(a.eff-b.eff)));
    x+=' '+({sell:`Selling ${n} on your own ${g?'saved':'cost'} ${m(o.e)}`,buy:w.k==='sell'?`What you bought instead (${n}) ${g?'made back':'lost'} ${m(o.e)}`:`Buying ${n} on your own ${back} ${m(o.e)}`,list:`Your timing on the ${B?'other trades':"list's moves"} ${back} ${m(o.e)}`,miss:`Not following ${B?'the model':'the list'} on ${n} ${back} ${m(o.e)}`})[o.k]+'.'}
  return pre+x}
