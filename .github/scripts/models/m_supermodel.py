"""
Supermodel: adaptive, switch-aware mean-reversion model for the Torn City stock market.

Forecast  : one pooled ridge with exponential recency weights, refit monthly from the view only.
            Target = next 5-day log return in units of the stock's own 60-day volatility.
            Features: 11 block returns over the last 250 days / volatility, and the same blocks times the
            stock's recent 4-hour range relative to the market median. No order-flow term.
Portfolio : exact fee-aware optimizer  max w.mu - gamma/2*sum(w^2) - THR*sold, hard per-stock limit,
            margin on the 20%-of-shares cap, pending-order handling, no forced sales on missing data.
Detector  : every day the model scores its own stored forecasts from 5 to 19 days ago against what happened
            (15-day mean rank IC, compared with its own long-run level) and compares 10-day realised
            volatility with the 60 days before. On a break it halves the position limit, doubles risk
            aversion, rescales forecasts to current volatility and refits on the most recent days only,
            until the signals recover.
Everything is in volatility units or relative to trailing levels. numpy / pandas / scikit-learn only.
"""
import warnings
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge

FEE = 0.001
FUND = 700e9
CAP_SHARE = 0.20
DAY = 86400
BLOCKS = [(0, 1), (1, 3), (3, 6), (6, 10), (10, 15), (15, 20), (20, 30), (30, 45), (45, 60), (60, 120), (120, 250)]
TAIL_D = 330
TAIL_H = 6 * 60
MIN_ROWS = 3000


def _ffill1(a):
    a = np.array(a, dtype=float, copy=True)
    if len(a) > 1:
        prev, cur = a[:-1], a[1:]
        m = ~np.isfinite(cur) & np.isfinite(prev)
        cur[m] = prev[m]
    return a


def _range_ratio(dates, h4_time, h4_high, h4_low, nbars):
    """Mean 4-hour log range of each stock over its last `nbars` bars ended by the day's close, relative to
    the cross-sectional median, minus 1. Missing bars are skipped (at least half must be present)."""
    T, N = len(dates), h4_high.shape[1]
    if len(h4_time) < nbars:
        return np.full((T, N), np.nan)
    with np.errstate(divide='ignore', invalid='ignore'):
        hl = np.log(h4_high / h4_low)
    ok = np.isfinite(hl) & (hl >= 0)
    cs = np.vstack([np.zeros((1, N)), np.cumsum(np.where(ok, hl, 0.0), axis=0)])
    cn = np.vstack([np.zeros((1, N)), np.cumsum(ok, axis=0)])
    k = np.searchsorted(h4_time, dates + DAY - 4 * 3600, side='right')
    lo = np.maximum(k - nbars, 0)
    s, n = cs[k] - cs[lo], cn[k] - cn[lo]
    with np.errstate(divide='ignore', invalid='ignore'), warnings.catch_warnings():
        warnings.simplefilter('ignore')
        m = np.where(n >= nbars // 2, s / n, np.nan)
        m[k < nbars // 2] = np.nan
        out = m / np.nanmedian(m, axis=1, keepdims=True) - 1.0
    return np.clip(out, -0.8, 2.0)


def _features(dates, close, h4_time, h4_high, h4_low):
    """Causal features: row t uses data up to day t's close only. Returns X (T,N,23), sig (T,N)."""
    with np.errstate(divide='ignore', invalid='ignore'), warnings.catch_warnings():
        warnings.simplefilter('ignore')
        C = pd.DataFrame(np.log(close))
        sig = C.diff().rolling(60, min_periods=20).std()
        blocks = [((C.shift(g0) - C.shift(g1)) / sig).values for g0, g1 in BLOCKS]
        v6 = np.nan_to_num(_range_ratio(dates, h4_time, h4_high, h4_low, 36))
        X = np.stack(blocks + [b * v6 for b in blocks] + [v6], axis=2)
        X[~np.isfinite(X)] = np.nan
    return X, sig.values


def _qp_weights(mu, w, ub, thr, gam):
    """max w.mu - gam/2*sum(w^2) - thr*sold, 0 <= w <= ub, sum <= 1 (exact, bisection on the multiplier)."""
    ok = np.isfinite(mu)
    m = np.where(ok, mu, -1e9)
    ub = np.where(ok, ub, 0.0)
    w0 = np.minimum(w, ub)

    def W(nu):
        return np.clip(np.clip(w0, (m - nu) / gam, (m - nu + thr) / gam), 0.0, ub)

    a, b = 0.0, float(m.max()) + thr
    if b <= a or W(a).sum() <= 1:
        return W(a)
    for _ in range(60):
        c = 0.5 * (a + b)
        if W(c).sum() > 1:
            a = c
        else:
            b = c
    return W(b)


def _rank(a):
    return pd.Series(a).rank().values


class Model:
    def __init__(self, wmax=0.65, lam=20.0, thr_mult=2.5, alpha=300.0, h=5, half_life=250, cap_margin=0.995,
                 detector=True, ic_window=15, ic_enter=0.10, ic_exit=0.50, vol_enter=1.5, vol_exit=1.25,
                 min_break_days=10, break_wmax=0.25, break_lam_mult=2.0, break_window=120, break_refit_days=7,
                 break_refit=True, vol_response='scale'):
        self.wmax, self.lam, self.thr, self.alpha, self.h = wmax, lam, thr_mult * FEE, alpha, h
        self.half_life, self.cap_margin = half_life, cap_margin
        self.detector, self.ic_window, self.ic_enter, self.ic_exit = detector, ic_window, ic_enter, ic_exit
        self.vol_enter, self.vol_exit, self.min_break_days = vol_enter, vol_exit, min_break_days
        self.break_wmax, self.break_lam_mult = break_wmax, break_lam_mult
        self.break_window, self.break_refit_days, self.break_refit = break_window, break_refit_days, break_refit
        self.vol_response = vol_response      # 'full' | 'scale' | 'none': what a volatility-only break triggers
        self.break_kind = ''
        self.fitted_month = None
        self.ridge = None
        self.last_target = self.last_px = self.last_shares = None
        self.fc = {}                # date -> stored forecast (volatility units) made at that day's close
        self.ic_base = None         # long-run level of the model's own daily rank IC
        self.in_break = False
        self.break_days = 0
        self.last_break_fit = None
        self.log = []               # (date, ic15, ic_base, vol_ratio, in_break, reason) for monitoring

    # ---------------------------------------------------------------- fitting
    def _feat(self, view, tail):
        T = len(view.dates)
        d0 = max(0, T - TAIL_D) if tail else 0
        k0 = max(0, len(view.h4_time) - TAIL_H) if tail else 0
        return _features(view.dates[d0:], view.close[d0:], view.h4_time[k0:], view.h4_high[k0:], view.h4_low[k0:])

    def _fit(self, view, window=None):
        """Weighted ridge on rows whose 5-day label ends by today's close. window = recent days only."""
        X, sig = self._feat(view, tail=False)
        T, N, K = X.shape
        h = self.h
        if T <= 60 + h:
            return False
        with np.errstate(divide='ignore', invalid='ignore'):
            C = np.log(view.close)
            y = (C[h:] - C[:-h]) / sig[:-h]
        lo = 60 if window is None else max(60, T - h - int(window))
        Xt = X[lo:T - h].reshape(-1, K)
        yt = y[lo:].ravel()
        age = np.repeat(np.arange(T - h - lo)[::-1], N)
        m = np.isfinite(yt) & np.isfinite(Xt[:, 0])
        if m.sum() < MIN_ROWS:
            return False
        Xt, yt, age = Xt[m], np.clip(yt[m], -6 * np.sqrt(h), 6 * np.sqrt(h)), age[m]
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            mean = np.nan_to_num(np.nanmean(Xt, axis=0))
            sd = np.nan_to_num(np.nanstd(Xt, axis=0)) + 1e-9
        Z = np.clip(np.nan_to_num((Xt - mean) / sd), -5, 5)
        sw = None if (self.half_life is None or window is not None) else 0.5 ** (age / float(self.half_life))
        self.ridge = Ridge(alpha=self.alpha).fit(Z, yt, sample_weight=sw)
        self.mean, self.sd = mean, sd
        return True

    def _predict(self, x):
        return self.ridge.predict(np.clip(np.nan_to_num((x - self.mean) / self.sd), -5, 5))

    # ---------------------------------------------------------------- detector
    def _daily_ic(self, view, C, sig_by_date, d):
        """Rank IC of the forecast stored for date d against the realised 5-day return (volatility units)."""
        f = self.fc.get(int(d))
        if f is None:
            return np.nan
        i = int(np.searchsorted(view.dates, d))
        if i + self.h >= len(view.dates) or view.dates[i] != d:
            return np.nan
        y = C[i + self.h] - C[i]
        k = np.isfinite(f) & np.isfinite(y)
        if k.sum() < 10:
            return np.nan
        a, b = _rank(f[k]), _rank(y[k])
        sa, sb = a.std(), b.std()
        return float(np.mean((a - a.mean()) * (b - b.mean())) / (sa * sb)) if sa > 0 and sb > 0 else np.nan

    def _detect(self, view):
        """Returns (ic15, vol_ratio). Both use only data up to today's close."""
        with np.errstate(divide='ignore', invalid='ignore'), warnings.catch_warnings():
            warnings.simplefilter('ignore')
            C = np.log(view.close[-(self.ic_window + 2 * self.h + 80):])
            dates = view.dates[-len(C):]
            r = np.diff(C, axis=0)
            vf = np.nanmedian(np.nanstd(r[-10:], axis=0))
            vs = np.nanmedian(np.nanstd(r[-70:-10], axis=0)) if len(r) >= 40 else np.nan
        ratio = float(vf / vs) if np.isfinite(vf) and np.isfinite(vs) and vs > 0 else 1.0

        class _V:
            pass
        v = _V()
        v.dates, T = dates, len(dates)
        ics = [self._daily_ic(v, C, None, dates[T - 1 - self.h - j]) for j in range(self.ic_window) if T - 1 - self.h - j >= 0]
        ics = [x for x in ics if np.isfinite(x)]
        ic15 = float(np.mean(ics)) if len(ics) >= max(5, self.ic_window // 2) else np.nan
        return ic15, ratio

    # ---------------------------------------------------------------- main
    def weights(self, view, w_now):
        N = len(view.tickers)
        w_now = np.clip(np.nan_to_num(np.asarray(w_now, dtype=float).reshape(-1)[:N]), 0, None)
        today = int(view.dates[-1])
        month = pd.Timestamp(today, unit='s').strftime('%Y-%m')
        first = self.ridge is None
        if not getattr(self, 'full', False) and self.fitted_month != month:
            if self._fit(view):
                self.fitted_month = month
        if self.ridge is None:
            return np.zeros(N)
        X, sig = self._feat(view, tail=True)

        # First call: seed the forecast store and the long-run IC level from the fitted model, so the
        # detector works from day one (these seeded forecasts are in-sample, a slightly generous baseline).
        if first and self.detector:
            dts = view.dates[-len(X):]
            for i in range(max(0, len(X) - 260), len(X) - 1):
                self.fc[int(dts[i])] = self._seed(X[i], sig[i])
            with np.errstate(divide='ignore', invalid='ignore'):
                C = np.log(view.close[-len(X):])

            class _V:
                pass
            v = _V()
            v.dates = dts
            ics = [self._daily_ic(v, C, None, d) for d in dts[max(0, len(X) - 260):len(X) - 1 - self.h]]
            ics = [x for x in ics if np.isfinite(x)]
            self.ic_base = float(np.mean(ics)) if len(ics) >= 60 else None

        # ---- switch detector
        ic15, ratio, reason = np.nan, 1.0, ''
        if self.detector:
            ic15, ratio = self._detect(view)
            base = self.ic_base
            vol_bad = abs(np.log(ratio)) > np.log(self.vol_enter)
            ic_bad = base is not None and np.isfinite(ic15) and ic15 < self.ic_enter * base
            if not self.in_break:
                if vol_bad or ic_bad:
                    self.in_break, self.break_days, self.last_break_fit = True, 0, None
                    self.break_kind = 'ic' if ic_bad else 'vol'
                    reason = 'enter:' + ('vol ' if vol_bad else '') + ('ic' if ic_bad else '')
                elif base is not None:
                    # update the long-run level slowly with newly scored days (only outside breaks)
                    d = view.dates[-1 - self.h] if len(view.dates) > self.h else None
                    with np.errstate(divide='ignore', invalid='ignore'):
                        Cs = np.log(view.close[-(self.h + 2):])

                    class _V:
                        pass
                    v = _V()
                    v.dates = view.dates[-(self.h + 2):]
                    x = self._daily_ic(v, Cs, None, d) if d is not None else np.nan
                    if np.isfinite(x):
                        self.ic_base = self.ic_base + (x - self.ic_base) / 250.0
            else:
                self.break_days += 1
                if self.break_kind == 'vol' and ic_bad:        # forecasts stopped working too: escalate
                    self.break_kind, self.break_days, self.last_break_fit = 'ic', 0, None
                    reason = 'escalate:ic'
                vol_ok = abs(np.log(ratio)) < np.log(self.vol_exit)
                ic_ok = base is None or (np.isfinite(ic15) and ic15 > self.ic_exit * base)
                if self.break_days >= self.min_break_days and vol_ok and ic_ok:
                    self.in_break = False
                    reason = 'exit'
                    was_full = getattr(self, 'full', False)
                    self.full = False
                    if was_full and self._fit(view):
                        self.fitted_month = month
            self.full = self.in_break and (self.break_kind == 'ic' or self.vol_response == 'full')
            if self.full and self.break_refit:
                if self.last_break_fit is None or self.break_days - self.last_break_fit >= self.break_refit_days:
                    if self._fit(view, window=self.break_window):
                        self.last_break_fit = self.break_days
            self.log.append((today, ic15, self.ic_base, ratio, self.in_break, reason))

        x, sg = X[-1], sig[-1]
        pred = self._predict(x)
        px = view.close[-1]
        sh = view.shares[-1]
        if self.last_shares is not None:
            sh = np.where(np.isfinite(sh), sh, self.last_shares)
        self.last_shares = np.array(view.shares[-1], dtype=float)
        tradable = np.isfinite(px) & (px > 0)
        known = tradable & np.isfinite(sg) & np.isfinite(x[:, 0]) & np.isfinite(sh)
        if self.detector:
            self.fc[today] = np.where(known, pred, np.nan)
            if len(self.fc) > 400:
                for k in sorted(self.fc)[:-300]:
                    del self.fc[k]
        full = self.detector and getattr(self, 'full', False)
        scale = min(1.0, ratio) if (self.in_break and (full or self.vol_response != 'none')) else 1.0   # in a break, do not trust the lagging 60-day volatility upward
        mu = np.where(known, pred * sg * scale, np.nan)
        self.last_mu = mu.copy()

        # ---- pending-order check
        base_w = w_now
        if self.last_target is not None and self.last_px is not None:
            with np.errstate(divide='ignore', invalid='ignore'):
                rel = np.where(tradable & np.isfinite(self.last_px) & (self.last_px > 0), px / self.last_px, 1.0)
            exp = self.last_target * rel
            exp = exp / (exp.sum() + 1 - self.last_target.sum())
            if np.abs(exp - w_now).max() > 5e-3:
                base_w = self.last_target

        wmax = min(self.wmax, self.break_wmax) if full else self.wmax
        lam = self.lam * (self.break_lam_mult if full else 1.0)
        with np.errstate(divide='ignore', invalid='ignore'):
            cap = np.nan_to_num(CAP_SHARE * sh * px / FUND * self.cap_margin)
        ub = np.clip(np.minimum(wmax, cap), 0.0, 1.0)
        with np.errstate(divide='ignore', invalid='ignore'), warnings.catch_warnings():
            warnings.simplefilter('ignore')
            v = np.nanvar(np.diff(np.log(view.close[-61:]), axis=0), axis=0)
        s2 = float(np.nanmedian(v[np.isfinite(v)])) if np.isfinite(v).any() else 1e-5
        gam = max(lam * self.h * s2, 1e-7)

        frozen = ~known & (base_w > 0)
        budget = 1.0 - base_w[frozen].sum()
        if not np.isfinite(mu).any() or budget <= 0:
            tw = base_w.copy()
        else:
            tw = _qp_weights(mu, np.where(frozen, 0.0, base_w) / budget, ub / budget, self.thr, gam) * budget
            tw = np.where(frozen, base_w, tw)
        tw = np.clip(np.nan_to_num(tw), 0.0, None)
        s = tw.sum()
        if s > 1.0:
            tw = tw / s
        self.last_target, self.last_px = tw.copy(), np.array(px, dtype=float)
        return tw

    def _seed(self, x, sg):
        p = self._predict(x)
        return np.where(np.isfinite(sg) & np.isfinite(x[:, 0]), p, np.nan)
