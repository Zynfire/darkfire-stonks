// Fake Torn + tornsy + GitHub-raw backend for testing the dashboard's Moves logic end to end.
import http from 'http';import fs from 'fs';import path from 'path';
const R='/home/claude/research/fresh2/',today=Math.floor(Date.now()/864e5)*86400;
const list=JSON.parse(fs.readFileSync('/home/claude/research/data/stocks.json','utf8')).data;
export const STATE={prices:{},holdings:{},repo:null,extraDay:null,log:[],names:{}};
// the Torn log, in the real v2 shape: {id, timestamp, details:{id,title,category}, data:{...}}; newest first, filtered by log= and from=
let logN=0;
export function logAdd(type,title,data,ts=Math.floor(Date.now()/1e3)){STATE.log.push({id:'L'+(++logN),timestamp:ts,details:{id:type,title,category:'x'},data,params:{}})}
export const trade=(buy,ac,n,ts)=>{const p=STATE.prices[ac],w=Math.round(n*p);STATE.holdings[ac]=(STATE.holdings[ac]||0)+(buy?n:-n);logAdd(buy?5510:5511,buy?'Stock buy':'Stock sell',buy?{amount:n,price:p.toFixed(2),stock:ids[ac],worth:w}:{amount:n,fees:Math.ceil(w*.001),price:p.toFixed(2),profit:0,stock:ids[ac],worth:w-Math.ceil(w*.001)},ts);return w};  // like Torn: a sale's worth is after the fee
const ids={};list.forEach((s,i)=>{ids[s.stock]=i+1});
export function initPrices(){for(const s of list){const d=JSON.parse(fs.readFileSync(R+s.stock+'_d1.json','utf8')).filter(r=>r[0]<today);STATE.prices[s.stock]=+d.at(-1)[4]}}
export const idOf=a=>ids[a];
function market(){const o={};list.forEach((s,i)=>{const id=i+1;o[id]={stock_id:id,acronym:s.stock,name:s.name,current_price:STATE.prices[s.stock],market_cap:Math.round(STATE.prices[s.stock]*s.total_shares),total_shares:s.total_shares,investors:s.investors,benefit:{type:'passive',frequency:0,requirement:1,description:'n/a'}}});return{stocks:o}}
function user(){const o={};for(const[a,sh]of Object.entries(STATE.holdings)){if(!(sh>0))continue;const id=ids[a];o[id]={stock_id:id,total_shares:sh,dividend:null,transactions:{t:{shares:sh,bought_price:STATE.prices[a]*0.998}}}}return{stocks:o}}
function tornsy(ac){const f=R+ac.toUpperCase()+'_d1.json';if(!fs.existsSync(f))return{data:[]};const d=JSON.parse(fs.readFileSync(f,'utf8')).filter(r=>r[0]<today);
  if(STATE.extraDay!=null&&STATE.prices[ac.toUpperCase()]){const p=STATE.prices[ac.toUpperCase()],l=d.at(-1);d.push([STATE.extraDay,p,p,p,p,l?l[5]:0])}return{data:d}}
export function handle(u){ // u: URL object; returns [status, body, type]
  const p=u.pathname;
  if(p.startsWith('/torn/')&&u.search.includes('selections=stocks'))return[200,JSON.stringify(market()),'application/json'];
  if(p.startsWith('/torn/'))return[200,'{}','application/json'];
  if(p.startsWith('/user/')&&u.search.includes('selections=stocks'))return[200,JSON.stringify(user()),'application/json'];
  if(STATE.homes&&/^\/v2\/market\/13\//.test(p)){const k=p.split('/').pop();return[200,JSON.stringify({[k]:{property:{id:13,name:'Private Island'},listings:STATE.homes[k]}}),'application/json']}
  if(p==='/v2/user/log'&&STATE.logDown)return[200,JSON.stringify({error:{code:17,error:'Backend error occurred, please try again'}}),'application/json'];
  if(p==='/v2/user/log'&&(u.searchParams.get('log')||'').split(',').filter(Boolean).length>10)return[200,JSON.stringify({log:[],_metadata:{links:{prev:null,next:null}}}),'application/json'];  // like Torn: more than 10 types silently returns nothing
  if(p==='/v2/user/log'){const types=(u.searchParams.get('log')||'').split(',').filter(Boolean).map(Number),from=+u.searchParams.get('from')||0;
    const L=STATE.log.filter(l=>(!types.length||types.includes(l.details.id))&&l.timestamp>=from).sort((a,b)=>b.timestamp-a.timestamp).slice(0,100);return[200,JSON.stringify({log:L,_metadata:{links:{prev:null,next:null}}}),'application/json']}
  if(p.startsWith('/user/')&&u.search.includes('selections=basic')){const id=p.split('/')[2];return[200,JSON.stringify({player_id:+id,name:STATE.names[id]||('Player'+id)}),'application/json']}
  if(p.startsWith('/user/'))return[200,JSON.stringify({personalstats:{}}),'application/json'];
  if(p.startsWith('/tornsy/')&&u.searchParams.get('interval')==='m5'&&STATE.m5)return[200,JSON.stringify({data:STATE.m5[p.split('/')[2].toUpperCase()]||[]}),'application/json'];  // 5-minute rows: [time, open, high, low, close, shares]
  if(p.startsWith('/tornsy/'))return[200,JSON.stringify(tornsy(p.split('/')[2])),'application/json'];
  if(p.startsWith('/repo/')){const f=path.join(STATE.repo,p.slice(6));if(fs.existsSync(f)&&fs.statSync(f).isFile()){const t=f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.js')?'text/javascript':f.endsWith('.png')?'image/png':'text/plain';return[200,fs.readFileSync(f),t]}return[404,'not found','text/plain']}
  return[404,'not found','text/plain']}
export function serve(port){return new Promise(r=>{const s=http.createServer((q,res)=>{const[st,b,t]=handle(new URL(q.url,'http://x'));res.writeHead(st,{'Content-Type':t,'Access-Control-Allow-Origin':'*'});res.end(b)});s.listen(port,()=>r(s))})}
