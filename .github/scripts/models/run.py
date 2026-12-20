"""Model race: five models run side by side as paper portfolios, valued every hour.

Each model trades once a day at Torn's midnight close, exactly as in the blind test (0.1% fee on sales, long only, at most 20% of a
stock's shares, a $700b fund). Between closes its holdings are valued at Tornsy's hourly prices, and the latest point uses the last
5-minute price. The race starts at the close of Dec 6, 2026, where the blind test (Jan 2025 to Dec 6, 2026) ended.

Everything is recomputed from prices on each run (nothing carries over but the price cache and, to save time, each model's daily
decisions for days already decided). Writes out/plain.json for lock.mjs to lock with the Torn key.

Env: CACHE (folder with prices.json.gz from the last run), PREV (unlocked previous result, optional), OFFLINE=1 (no fetching),
NOW (unix time, for tests), ONLY (comma list of model keys, for tests).
"""
import gzip, hashlib, importlib.util, json, os, subprocess, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import harness as H

DAY = 86400
START = int(os.environ.get('START') or 1796515200)  # Dec 6, 2026 00:00 UTC: first decision at that day's close, straight on from the blind test
WARM = 1735689600            # Jan 1, 2025: every model trades from here, exactly as in the blind test, so it reaches the race already holding
                              # its blind-test portfolio; the race measures from the START close on
TSY = os.environ.get('TORNSY_BASE', 'https://tornsy.com/api/')
CACHE = os.environ.get('CACHE', 'cache')
OUT = os.environ.get('OUT', 'out')
NOW = int(os.environ.get('NOW') or time.time())
OFFLINE = os.environ.get('OFFLINE') == '1'
TICKERS = ('ASS BAG CBD CNC ELT EVL EWM FHG GRN HRG IIL IOU IST LAG LOS LSC MCS MSG MUN PRN PTS SYM SYS TCC TCI TCM TCP TCSE '
           'TCT TGP THS TMI TSB WLT WSU YAZ').split()
MODELS = [  # key, name, file, who built it
    ('current', 'Current model', None, "The Terminal's own model (3 stocks)"),
    ('combined', 'Combined', 'm_combined.py', 'Best parts of all three, 50% cap per stock'),
    ('astra', 'Astra', 'm_astra.py', 'GPT-6.3 Astra Ultra'),
    ('fable', 'Fable', 'm_fable.py', 'Claude Fable 5.2'),
    ('neon', 'Neon', 'm_neon.py', 'Gemini Neon High'),
]
if os.environ.get('ONLY'):
    keep = os.environ['ONLY'].split(',')
    MODELS = [m for m in MODELS if m[0] in keep]


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


# ---------------------------------------------------------------- prices
def get(url, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'darkfire-stonks model race (github actions)'})
            with urllib.request.urlopen(req, timeout=30) as r:
                j = json.loads(r.read())
            if 'data' in j:
                return j['data']
            raise RuntimeError(j.get('error', 'no data'))
        except Exception as e:
            if k == tries - 1:
                raise RuntimeError(f'{url}: {e}')
            time.sleep(2 + 3 * k)


def history(tk, iv, since=None):
    """Bars from `since` (inclusive) to now, or the whole history when since is None. Tornsy returns at most 2000 bars a call."""
    out = {}
    if since is not None:
        frm = since
        while True:
            rows = get(f'{TSY}{tk.lower()}?interval={iv}&from={frm}&limit=2000')
            for r in rows:
                out[int(r[0])] = r
            if len(rows) < 2000:
                break
            frm = int(rows[-1][0]) + 1
    else:
        to = None
        while True:
            rows = get(f'{TSY}{tk.lower()}?interval={iv}&limit=2000' + (f'&to={to}' if to else ''))
            for r in rows:
                out[int(r[0])] = r
            if len(rows) < 2000:
                break
            to = int(rows[0][0])
    return [out[k] for k in sorted(out)]


def refresh(cache):
    """Bring every stock's d1, h4 and h1 bars up to date. The last cached bar is fetched again (it may have been unfinished)."""
    jobs = []
    for tk in TICKERS:
        for iv in ('d1', 'h4', 'h1'):
            have = cache.setdefault(iv, {}).get(tk) or []
            if iv == 'h1':
                since = int(have[-1][0]) if have else START - DAY
            else:
                since = int(have[-1][0]) if have else None
            jobs.append((tk, iv, since))

    def run(job):
        tk, iv, since = job
        return job, history(tk, iv, since)

    bad = []
    with ThreadPoolExecutor(6) as ex:
        for (tk, iv, since), rows in ex.map(lambda j: _safe(run, j), jobs):
            if rows is None:
                bad.append(f'{tk} {iv}')
                continue
            old = [r for r in cache[iv].get(tk) or [] if since is None or int(r[0]) < since]
            cache[iv][tk] = old + rows
    for tk in TICKERS:  # keep the hourly bars to the race period only
        cache['h1'][tk] = [r for r in cache['h1'].get(tk) or [] if int(r[0]) >= START - DAY]
    return bad


def _safe(fn, job):
    try:
        return fn(job)
    except Exception as e:
        log('fetch failed:', e)
        return job, None


def latest(tks):
    """Last 5-minute price per stock: {ticker: (time, price)}."""
    def one(tk):
        try:
            r = get(f'{TSY}{tk.lower()}?interval=m5&limit=1')[-1]
            return tk, (int(r[0]) + 300, float(r[4]))
        except Exception as e:
            log('no live price for', tk, e)
            return tk, None
    with ThreadPoolExecutor(6) as ex:
        return {tk: v for tk, v in ex.map(one, tks) if v}


# ---------------------------------------------------------------- models
class Fixed:
    """The current model as daily target weights worked out by current.js."""
    def __init__(self, J, tickers):
        idx = [J['tickers'].index(a) if a in J['tickers'] else -1 for a in tickers]
        self.m = {r[0]: np.array([r[1][j] if j >= 0 else 0 for j in idx]) for r in J['rows']}

    def weights(self, v, w):
        return self.m.get(int(v.dates[-1]), w)


def load(file):
    spec = importlib.util.spec_from_file_location('race_' + file[:-3], os.path.join(HERE, file))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.Model()


def paper(model, D, start):
    """Trade at each close from `start` to the last complete day. Returns one row per close:
    [day start, value just after that close's trades, {ticker: weight held until the next close}, fee paid]."""
    N = len(D.tickers)
    idx = [i for i, d in enumerate(D.dates) if d >= start]
    w, E, out = np.zeros(N), 1.0, []
    for k, t in enumerate(idx):
        tw = H.clean(model.weights(H.View(D, t), w.copy()), N)
        px = D.close[t]
        nxt = D.close[idx[k + 1]] if k + 1 < len(idx) else None
        tradable = np.isfinite(px) & (px > 0) & (np.isfinite(nxt) if nxt is not None else True)
        tw = np.where(tradable, tw, np.where(np.isfinite(px), w, 0))
        capw = np.where(np.isfinite(D.shares[t]) & tradable, H.CAP_SHARE * D.shares[t] * px / H.FUND, 0)
        tw = np.minimum(tw, np.where(tradable, capw, tw))
        fee = H.FEE * np.clip(w - tw, 0, None).sum()
        E *= 1 - fee
        out.append([int(D.dates[t]), E, {D.tickers[j]: round(float(tw[j]), 5) for j in np.nonzero(tw > 1e-5)[0]}, fee])
        if nxt is not None:
            r = np.where(tradable, nxt / px, 1.0)
            gross = (tw * r).sum() + (1 - tw.sum())
            E *= gross
            w = np.where(tw > 0, tw * r / gross, 0)
    return out


def hourly(days, close, h1, live):
    """Value between closes: holdings fixed after each close, priced at each hourly bar's close, then the live price at the end."""
    pts = []
    for k, (d, E, hold, _) in enumerate(days):
        t0, t1 = d + DAY, (days[k + 1][0] + DAY if k + 1 < len(days) else None)
        pts.append([t0, E])
        base = {tk: close.get((tk, d)) for tk in hold}
        ends = sorted({t for tk in hold for t in h1.get(tk, {}) if t > t0 and (t1 is None or t < t1)}) if hold else []
        for t in ends:
            pts.append([t, E * value(hold, base, lambda tk: h1.get(tk, {}).get(t))])
        if t1 is None and live:
            lt = max((v[0] for v in live.values()), default=0)
            if lt > max(t0, pts[-1][0]):
                pts.append([lt, E * value(hold, base, lambda tk: live[tk][1] if tk in live else None)])
    return pts


def value(hold, base, price):
    g = 1 - sum(hold.values())
    for tk, w in hold.items():
        p, b = price(tk), base.get(tk)
        g += w * (p / b if p and b else 1)
    return g


# ---------------------------------------------------------------- main
def main():
    os.makedirs(OUT, exist_ok=True)
    cache = {}
    cf = os.path.join(CACHE, 'prices.json.gz')
    if os.path.exists(cf):
        cache = json.load(gzip.open(cf, 'rt'))
        log('price cache', {k: sum(len(v) for v in cache[k].values()) for k in cache})
    bad = [] if OFFLINE else refresh(cache)
    if bad:
        log('could not refresh:', ', '.join(bad))
    json.dump(cache, gzip.open(os.path.join(OUT, 'prices.json.gz'), 'wt'))

    today0 = NOW // DAY * DAY  # bars from today are unfinished; the models only see finished days
    raw = os.path.join(OUT, 'raw')
    os.makedirs(raw, exist_ok=True)
    for tk in TICKERS:
        for iv in ('d1', 'h4'):
            json.dump([r for r in cache.get(iv, {}).get(tk) or [] if int(r[0]) < today0], open(os.path.join(raw, f'{tk}_{iv}.json'), 'w'))
    D = H.Data(raw, end=today0)
    last = int(D.dates[-1])
    missing = [D.tickers[j] for j in range(len(D.tickers)) if not np.isfinite(D.close[-1, j]) and np.isfinite(D.close[-30:, j]).any()]
    if missing:  # Tornsy hasn't finished that day for every stock yet: decide on it next hour instead of on a gap
        log('day not complete yet for', missing, '- using the day before')
        D = H.Data(raw, end=last)
        last = int(D.dates[-1])
    h4last = int(D.h4_time[-1]) if len(D.h4_time) else 0
    log('last finished day', time.strftime('%Y-%m-%d', time.gmtime(last)), 'last 4h bar', time.strftime('%Y-%m-%d %H:%M', time.gmtime(h4last)),
        'missing closes', missing)

    prev = {}
    if os.environ.get('PREV') and os.path.exists(os.environ['PREV']):
        try:
            prev = {m['key']: m for m in json.load(open(os.environ['PREV'])).get('models', [])}
        except Exception as e:
            log('previous result unreadable, recomputing:', e)

    code = {}
    for key, _, file, _ in MODELS:
        src = open(os.path.join(HERE, file), 'rb').read() if file else open(os.path.join(HERE, '../../../dashboard/index.html'), 'rb').read()
        code[key] = hashlib.sha256(src + open(os.path.join(HERE, 'harness.py'), 'rb').read()).hexdigest()[:16]

    close = {(D.tickers[j], int(D.dates[i])): float(D.close[i, j]) for i in range(len(D.dates)) if D.dates[i] >= START for j in range(len(D.tickers))
             if np.isfinite(D.close[i, j])}
    h1 = {}
    for tk in TICKERS:
        for r in cache.get('h1', {}).get(tk) or []:
            t = int(r[0]) + 3600
            if t <= NOW:
                h1.setdefault(tk, {})[t] = float(r[4])
    live = {} if OFFLINE else latest(TICKERS)

    res = []
    for key, name, file, who in MODELS:
        p = prev.get(key)
        if p and p.get('code') == code[key] and p.get('lastDay') == last and p.get('h4last') == h4last:
            days = p['days']
            log(key, 'decisions unchanged since the last run')
        else:
            t0 = time.time()
            if file:
                model = load(file)
            else:
                cj = os.path.join(OUT, 'current_w.json')
                subprocess.run(['node', os.path.join(HERE, 'current.js'), raw, str(today0), cj], check=True)
                model = Fixed(json.load(open(cj)), D.tickers)
            days = paper(model, D, WARM)
            days = [r for r in days if r[0] >= START]
            e0 = days[0][1] / (1 - days[0][3])  # value just before the START close's trades = 1
            days = [[d, E / e0, hold, fee] for d, E, hold, fee in days]
            log(key, f'{len(days)} closes in {time.time() - t0:.0f}s, value {days[-1][1]:.4f}, holds', days[-1][2])
        pts = hourly(days, close, h1, live)
        res.append({'key': key, 'name': name, 'who': who, 'code': code[key], 'lastDay': last, 'h4last': h4last,
                    'days': [[d, round(E, 7), hold, round(fee, 7)] for d, E, hold, fee in days],
                    'hourly': [[t, round(v, 7)] for t, v in pts]})

    lp = {tk: v[1] for tk, v in live.items()}
    out = {'v': 1, 'at': NOW, 'start': START, 'lastDay': last, 'h4last': h4last, 'missing': missing, 'stale': bad,
           'live': max((v[0] for v in live.values()), default=None), 'prices': lp, 'models': res}
    json.dump(out, open(os.path.join(OUT, 'plain.json'), 'w'), separators=(',', ':'))
    for m in res:
        log(f"{m['name']:14s} now {m['hourly'][-1][1] - 1:+.4%}  since {time.strftime('%b %d', time.gmtime(START + DAY))}")


if __name__ == '__main__':
    main()
