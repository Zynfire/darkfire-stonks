// Fake Torn + tornsy + GitHub-raw backend for testing the dashboard's Moves logic end to end.
import http from 'http';import fs from 'fs';import path from 'path';
const R='/home/claude/research/fresh2/',today=Math.floor(Date.now()/864e5)*86400;
const list=JSON.parse(fs.readFileSync('/home/claude/research/data/stocks.json','utf8')).data;
export const STATE={prices:{},holdings:{},repo:null,extraDay:null};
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
  if(p.startsWith('/user/'))return[200,JSON.stringify({personalstats:{}}),'application/json'];
  if(p.startsWith('/tornsy/'))return[200,JSON.stringify(tornsy(p.split('/')[2])),'application/json'];
  if(p.startsWith('/repo/')){const f=path.join(STATE.repo,p.slice(6));if(fs.existsSync(f)&&fs.statSync(f).isFile()){const t=f.endsWith('.html')?'text/html':f.endsWith('.json')?'application/json':f.endsWith('.js')?'text/javascript':f.endsWith('.png')?'image/png':'text/plain';return[200,fs.readFileSync(f),t]}return[404,'not found','text/plain']}
  return[404,'not found','text/plain']}
export function serve(port){return new Promise(r=>{const s=http.createServer((q,res)=>{const[st,b,t]=handle(new URL(q.url,'http://x'));res.writeHead(st,{'Content-Type':t,'Access-Control-Allow-Origin':'*'});res.end(b)});s.listen(port,()=>r(s))})}
