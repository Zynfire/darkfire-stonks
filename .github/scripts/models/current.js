// Your current model's daily targets, for the model race.
// The model code is read from the dashboard page itself, so the race always runs the model the Terminal shows.
// Usage: node current.js <folder of *_d1.json> <end (exclusive day start)> <out.json> [stocks held, default 3]
const fs = require('fs'), path = require('path'), DAY = 86400;
const page = fs.readFileSync(path.join(__dirname, '../../../dashboard/index.html'), 'utf8').split('\n');
const a = page.findIndex(l => l.startsWith('const ENGINE=(()=>{')), b = page.findIndex((l, i) => i > a && l.startsWith('})();'));
if (a < 0 || b < 0) throw new Error('could not find the model in dashboard/index.html');
const ENGINE = new Function('DAY', page.slice(a, b + 1).join('\n') + '\nreturn ENGINE;')(DAY);
const pm = page.join('\n').match(/POLICY=\(N=opt\.N\)=>\((\{[^}]*\})\)/);  // the dashboard's own trading rules for N stocks
const [dir, endArg, out, nArg] = process.argv.slice(2), end = +endArg || Infinity, N_ = +nArg || 3;
const pol = pm ? new Function('N', 'return ' + pm[1])(N_) : { N: N_, power: N_ > 1 ? 2 : 0, bonus: 0, ema: 5, band: .12, part: .6 };
const series = {};
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('_d1.json'))) {
  series[f.split('_')[0]] = JSON.parse(fs.readFileSync(path.join(dir, f))).filter(r => r[0] < end).map(r => [r[0], +r[4], +r[5]]);
}
const P = ENGINE.panel(series), E = ENGINE.run(P, { H: 10, policy: pol }), sp = ENGINE.smooth(E.pred, pol.ema);
const { N, n, T, C } = P; let w = new Array(N).fill(0); const rows = [];
for (let t = 0; t < n; t++) {
  if (!sp[t]) continue;
  const s = sp[t].map((v, i) => C[t * N + i] > 0 ? v : NaN);
  let tw = ENGINE.weights(s, w.map(x => x > 0), pol); tw = ENGINE.applyBand(w, tw, pol.band); tw = ENGINE.partial(w, tw, pol.part, pol.band);
  rows.push([T[t], tw.map(x => +x.toFixed(6))]);
  const u = t + 1;  // let the holdings drift to the next close, as the Terminal's own replay does
  if (u < n) { let g = 0, ws = 0; for (let i = 0; i < N; i++) if (tw[i] > 0) { const r = C[u * N + i] / C[t * N + i]; g += tw[i] * (isFinite(r) ? r : 1); ws += tw[i] }
    const gross = g + (1 - ws); w = tw.map((x, i) => x > 0 ? x * (isFinite(C[u * N + i] / C[t * N + i]) ? C[u * N + i] / C[t * N + i] : 1) / gross : 0) } else w = tw;
}
fs.writeFileSync(out, JSON.stringify({ tickers: P.acs, rows, policy: pol }));
console.log('current model:', rows.length, 'days,', P.acs.length, 'stocks, policy', JSON.stringify(pol));
