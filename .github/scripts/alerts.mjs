// Kept for the live loop: the daily moves log and Discord alert now live in moves.mjs (run by live.mjs once a day).
import fs from 'fs';import{execFileSync}from'child_process';
try{execFileSync('node',['.github/scripts/moves.mjs'],{stdio:'inherit',timeout:240000})}catch(e){console.log('moves failed: '+e.message)}
fs.mkdirSync('alert-state',{recursive:true});fs.writeFileSync('alert-state/last.json',JSON.stringify({day:new Date().toISOString().slice(0,10)}));
