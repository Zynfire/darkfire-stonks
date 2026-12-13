// Run by the live loop once a day: logs the daily moves plan (moves.mjs). The old separate alerts workflow was removed Dec 13.
import fs from 'fs';import{execFileSync}from'child_process';
try{execFileSync('node',['.github/scripts/moves.mjs'],{stdio:'inherit',timeout:240000})}catch(e){console.log('moves failed: '+e.message)}
fs.mkdirSync('alert-state',{recursive:true});fs.writeFileSync('alert-state/last.json',JSON.stringify({day:new Date().toISOString().slice(0,10)}));
