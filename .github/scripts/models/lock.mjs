// Locks the model race with the Torn key (the same lock as the cash book), or opens last run's copy.
// node lock.mjs lock <plain.json> <blind.json> <out models.json>   |   node lock.mjs unlock <models.json> <out plain.json>
import fs from 'fs';
const FUNDCORE = new Function(fs.readFileSync(new URL('../fundcore.js', import.meta.url), 'utf8') + '\nreturn FUNDCORE;')();
const KEY = process.env.TORN_KEY, [mode, a, b, c] = process.argv.slice(2);
if (!KEY) { console.log('No TORN_KEY: nothing to lock or open'); process.exit(mode === 'lock' ? 1 : 0) }
if (mode === 'lock') {
  const J = JSON.parse(fs.readFileSync(a, 'utf8'));
  J.blind = JSON.parse(fs.readFileSync(b, 'utf8'));
  fs.writeFileSync(c, JSON.stringify(await FUNDCORE.lock(J, KEY)));
  console.log('locked', c, fs.statSync(c).size, 'bytes');
} else {
  try { fs.writeFileSync(b, JSON.stringify(await FUNDCORE.unlock(JSON.parse(fs.readFileSync(a, 'utf8')), KEY))); console.log('opened last run') }
  catch (e) { console.log('last run not readable (' + e.message + '): recomputing everything') }
}
