"""Model race: five models run side by side as paper portfolios, valued every hour.

Each model trades once a day at Torn's midnight close, exactly as in the blind test (0.1% fee on sales, long only, at most 20% of a
stock's shares, a $700b fund). Between closes its holdings are valued at Tornsy's hourly prices, and the latest point uses the last
5-minute price. The race starts at the close of Dec 6, 2026, where the blind test (Jan 2025 to Dec 6, 2026) ended.

Prices come from loop.py, which records Torn's own stock prices every minute (Tornsy screens GitHub's runners) on top of a copy
of Tornsy's history up to Dec 20, 2026. Everything is recomputed from those prices on each run (nothing carries over but, to save
time, each model's daily decisions for days already decided). Writes out/plain.json for lock.mjs to lock with the Torn key.

Env: CACHE (folder with prices.json.gz), LIVE (json {ticker: [time, price]} of the latest prices, optional), PREV (unlocked previous
result, optional), NOW (unix time, for tests), ONLY (comma list of model keys, for tests).
"""
import gzip, hashlib, importlib.util, json, os, subprocess, sys, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import harness as H

DAY = 86400
START = int(os.environ.get('START') or 1796515200)  # Dec 6, 2026 00:00 UTC: first decision at that day's close, straight on from the blind test
WARM = 1735689600            # Jan 1, 2025: every model trades from here, exactly as in the blind test, so it reaches the race already holding
                              # its blind-test portfolio; the race measures from the START close on
CACHE = os.environ.get('CACHE', 'cache')
OUT = os.environ.get('OUT', 'out')
NOW = int(os.environ.get('NOW') or time.time())
TICKERS = ('ASS BAG CBD CNC ELT EVL EWM FHG GRN HRG IIL IOU IST LAG LOS LSC MCS MSG MUN PRN PTS SYM SYS TCC TCI TCM TCP TCSE '
           'TCT TGP THS TMI TSB WLT WSU YAZ').split()
RACE_LIVE, FIRST_FIVE = 1797724800, ('current', 'combined', 'astra', 'fable', 'neon')
MODELS = [  # key, name, file, who built it
    ('current', 'Current model', None, "The Terminal's own model (3 stocks)"),
    ('supermodel', 'Supermodel', 'm_supermodel.py', 'Best parts of Fable, Astra and Neon; learns from recent months and watches for market changes; 65% cap per stock'),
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


def splice(old, new, close):
    """Keep the closes already published under the old code; from the next close on, follow the new code. The day after the
    switch is earned on the old holdings, then the new code trades into its own portfolio (paying the 0.1% fee on what it sells)."""
    last = old[-1][0]
    nxt = [r for r in new if r[0] > last]
    if not nxt:
        return old
    out = [list(r) for r in old]
    E, hold = old[-1][1], old[-1][2]
    newby = {r[0]: r for r in new}
    for k, r in enumerate(nxt):
        d = r[0]
        if k == 0:
            base = {tk: close.get((tk, last)) for tk in hold}
            g = 1 - sum(hold.values())
            drift = {}
            for tk, w in hold.items():
                b, q = base.get(tk), close.get((tk, d))
                f = q / b if b and q else 1
                g += w * f
                drift[tk] = w * f
            drift = {tk: v / g for tk, v in drift.items()}
            fee = H.FEE * sum(max(0.0, v - r[2].get(tk, 0.0)) for tk, v in drift.items())
            E = E * g * (1 - fee)
            out.append([d, E, r[2], fee])
        else:
            prevE = newby[nxt[k - 1][0]][1]
            E = E * r[1] / prevE  # the new code's own day, close to close (its fee included)
            out.append([d, E, r[2], r[3]])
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
    bad = []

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
    h1 = {}  # prices between closes: 4-hour bars where hourly ones weren't recorded yet (before Dec 20, 2026), hourly after
    for iv, size in (('h4', 4 * 3600), ('h1', 3600)):
        for tk in TICKERS:
            for r in cache.get(iv, {}).get(tk) or []:
                t = int(r[0]) + size
                if t <= NOW:
                    h1.setdefault(tk, {})[t] = float(r[4])
    live = {}
    if os.environ.get('LIVE') and os.path.exists(os.environ['LIVE']):
        live = {tk: (int(v[0]), float(v[1])) for tk, v in json.load(open(os.environ['LIVE'])).items()}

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
            if p and p.get('days') and p.get('code') != code[key]:
                days = splice(p['days'], days, close)  # new code: days already published stay as they were
                log(key, 'code changed: published days kept, new code from', time.strftime('%Y-%m-%d', time.gmtime(days[-1][0])))
            log(key, f'{len(days)} closes in {time.time() - t0:.0f}s, value {days[-1][1]:.4f}, holds', days[-1][2])
        pts = hourly(days, close, h1, live)
        # the day it began trading live (earlier days are a replay): the race itself went live on Dec 20, 2026
        joined = (p or {}).get('joined') or (RACE_LIVE if key in FIRST_FIVE else NOW // 3600 * 3600)
        versions = list((p or {}).get('versions') or [[joined, code[key]]])
        if versions[-1][1] != code[key]:
            versions.append([last, code[key]])
        res.append({'key': key, 'name': name, 'who': who, 'code': code[key], 'lastDay': last, 'h4last': h4last, 'joined': joined, 'versions': versions,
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
