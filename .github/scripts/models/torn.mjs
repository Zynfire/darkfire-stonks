// One read of Torn's stock prices, the same way the fund's live job reads them (Node's fetch). Prints Torn's JSON.
const r = await fetch('https://api.torn.com/torn/?selections=stocks&key=' + process.env.TORN_KEY, { signal: AbortSignal.timeout(30000) });
if (!r.ok) { console.log(JSON.stringify({ error: { code: r.status, error: 'HTTP ' + r.status } })); process.exit(0) }
process.stdout.write(await r.text());
