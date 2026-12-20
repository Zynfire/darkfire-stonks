"""
Common backtester for the Torn stock model competition.

Every model is scored by this same file, with the same rules:
- Once per day, after that day's close, the model sees all data up to and including that close
  (daily bars for days <= t, 4-hour bars that ended by the end of day t) and returns target weights.
- The portfolio trades to those weights at day t's close. A 0.1% fee is charged on the value SOLD
  (buys are free), exactly like Torn. Long only, no leverage, unused weight is cash (earns 0).
- Each position is capped at CAP_SHARE (20%) of that stock's total shares at the fund's size
  (FUND = $700b); anything above the cap stays in cash.
- Returns run from close t to close t+1.
Data: daily rows [time, open, high, low, close, total_shares]; total_shares = all shares in existence
(players buy shares from / sell to the game, so it moves when players trade).
"""
import json, os, glob, math, time
import numpy as np

DAY = 86400
FEE = 0.001
FUND = 700e9
CAP_SHARE = 0.20

class Data:
    """Aligned arrays. dates: (T,) day start timestamps (UTC). Arrays are (T, N), NaN where missing.
    tickers: list of N stock tickers (TCSE index is kept separately in .tcse)."""
    def __init__(self, folder, end=None, start=None):
        d1 = {os.path.basename(f).split('_')[0]: json.load(open(f)) for f in glob.glob(os.path.join(folder, '*_d1.json'))}
        h4 = {os.path.basename(f).split('_')[0]: json.load(open(f)) for f in glob.glob(os.path.join(folder, '*_h4.json'))}
        self.tickers = sorted(a for a in d1 if a != 'TCSE')
        days = sorted({(r[0] // DAY) * DAY for a in d1 for r in d1[a]})
        if end is not None: days = [d for d in days if d < end]
        if start is not None: days = [d for d in days if d >= start]
        self.dates = np.array(days, dtype=np.int64)
        pos = {d: i for i, d in enumerate(days)}
        T, N = len(days), len(self.tickers)
        f = lambda: np.full((T, N), np.nan)
        self.open, self.high, self.low, self.close, self.shares = f(), f(), f(), f(), f()
        for j, a in enumerate(self.tickers):
            for r in d1[a]:
                i = pos.get((r[0] // DAY) * DAY)
                if i is None: continue
                self.open[i, j], self.high[i, j], self.low[i, j], self.close[i, j] = (float(x) for x in r[1:5])
                self.shares[i, j] = float(r[5]) if len(r) > 5 and r[5] is not None else np.nan
        self.tcse = np.full(T, np.nan)
        for r in d1.get('TCSE', []):
            i = pos.get((r[0] // DAY) * DAY)
            if i is not None: self.tcse[i] = float(r[4])
        # 4-hour bars
        ht = sorted({r[0] for a in h4 for r in h4[a]})
        if end is not None: ht = [x for x in ht if x < end]
        if start is not None: ht = [x for x in ht if x >= start]
        self.h4_time = np.array(ht, dtype=np.int64)
        hp = {x: i for i, x in enumerate(ht)}
        K = len(ht)
        g = lambda: np.full((K, N), np.nan)
        self.h4_open, self.h4_high, self.h4_low, self.h4_close, self.h4_shares = g(), g(), g(), g(), g()
        for j, a in enumerate(self.tickers):
            for r in h4.get(a, []):
                i = hp.get(r[0])
                if i is None: continue
                self.h4_open[i, j], self.h4_high[i, j], self.h4_low[i, j], self.h4_close[i, j] = (float(x) for x in r[1:5])
                self.h4_shares[i, j] = float(r[5]) if len(r) > 5 and r[5] is not None else np.nan

class View:
    """What a model may see on day index t: everything up to and including day t's close."""
    def __init__(self, D, t):
        self.t = t
        s = slice(0, t + 1)
        self.tickers = D.tickers
        self.dates, self.open, self.high, self.low, self.close, self.shares, self.tcse = (
            D.dates[s], D.open[s], D.high[s], D.low[s], D.close[s], D.shares[s], D.tcse[s])
        k = int(np.searchsorted(D.h4_time, D.dates[t] + DAY - 4 * 3600, side='right'))  # 4h bars that ended by day end
        self.h4_time, self.h4_open, self.h4_high, self.h4_low, self.h4_close, self.h4_shares = (
            D.h4_time[:k], D.h4_open[:k], D.h4_high[:k], D.h4_low[:k], D.h4_close[:k], D.h4_shares[:k])

def clean(w, N):
    w = np.nan_to_num(np.asarray(w, dtype=float).reshape(-1)[:N], nan=0.0)
    w = np.clip(w, 0, None)
    s = w.sum()
    return w / s if s > 1 else w

def backtest(model, D, start, end=None, delay=0, verbose=False):
    """Run model day by day from the first day >= start to the last day < end. delay=1 trades a day later."""
    N = len(D.tickers)
    idx = [i for i, d in enumerate(D.dates) if d >= start and (end is None or d < end)]
    w = np.zeros(N)
    pending = []
    rows = []
    t0 = time.time()
    for k, t in enumerate(idx[:-1]):
        u = idx[k + 1]
        tw = clean(model.weights(View(D, t), w.copy()), N)
        pending.append(tw)
        tw = pending.pop(0) if len(pending) > delay else w.copy()
        px = D.close[t]
        tradable = np.isfinite(px) & np.isfinite(D.close[u]) & (px > 0)
        tw = np.where(tradable, tw, np.where(np.isfinite(px), w, 0))  # can't trade a stock with no price
        capw = np.where(np.isfinite(D.shares[t]) & tradable, CAP_SHARE * D.shares[t] * px / FUND, 0)
        tw = np.minimum(tw, np.where(tradable, capw, tw))
        sold = np.clip(w - tw, 0, None).sum()
        fee = FEE * sold
        r = np.where(tradable, D.close[u] / px, 1.0)
        gross = (tw * r).sum() + (1 - tw.sum())
        ret = (1 - fee) * gross - 1
        rows.append((int(D.dates[u]), ret, fee, sold, tw.copy()))
        w = np.where(tw > 0, tw * r / gross, 0)
        if verbose and k % 100 == 0: print(k, len(idx), round(time.time() - t0, 1), 's', flush=True)
    return Result(rows, D, start)

class Result:
    def __init__(self, rows, D, start):
        self.dates = np.array([r[0] for r in rows])
        self.ret = np.array([r[1] for r in rows])
        self.fee = np.array([r[2] for r in rows])
        self.sold = np.array([r[3] for r in rows])
        self.W = np.array([r[4] for r in rows]) if rows else np.zeros((0, len(D.tickers)))
        self.tickers = D.tickers
    def monthly(self):
        out = {}
        for d, r in zip(self.dates, self.ret):
            m = time.strftime('%Y-%m', time.gmtime(int(d) - DAY))  # return earned during the previous day
            out[m] = out.get(m, 1.0) * (1 + r)
        return {k: v - 1 for k, v in out.items()}
    def summary(self):
        m = self.monthly()
        ks = sorted(m)
        full = [m[k] for k in ks[1:-1]] if len(ks) > 2 else [m[k] for k in ks]  # drop partial first/last month
        eq = np.cumprod(1 + self.ret)
        dd = float((eq / np.maximum.accumulate(eq) - 1).min()) if len(eq) else 0.0
        days = len(self.ret)
        geo = float(eq[-1] ** (30.44 / days) - 1) if days else 0.0
        hold = (self.W > 1e-4).sum(1)
        return {
            'days': days, 'months_full': len(full),
            'geo_per_month': geo,
            'median_month': float(np.median(full)) if full else None,
            'mean_month': float(np.mean(full)) if full else None,
            'worst_month': float(min(full)) if full else None,
            'best_month': float(max(full)) if full else None,
            'green_months': int(sum(x > 0 for x in full)),
            'max_drawdown': dd,
            'fees_per_month': float(self.fee.sum() / days * 30.44) if days else 0.0,
            'turnover_per_month': float(self.sold.sum() / days * 30.44) if days else 0.0,
            'avg_holdings': float(hold.mean()) if days else 0.0,
            'avg_cash': float((1 - self.W.sum(1)).mean()) if days else 0.0,
            'monthly': {k: m[k] for k in ks},
        }

if __name__ == '__main__':
    # self-test with an equal-weight model on the data in ./data
    class EW:
        def weights(self, v, w):
            ok = np.isfinite(v.close[-1])
            return ok / ok.sum()
    D = Data(os.path.join(os.path.dirname(__file__), 'data'))
    r = backtest(EW(), D, D.dates[0] + 400 * DAY)
    s = r.summary(); s.pop('monthly')
    print(json.dumps(s, indent=1))
