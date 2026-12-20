"""
Combined model (Fable + Team A + Team C ideas) for the Torn City stock challenge.

Forecast  : one pooled ridge, refit on the first call of each month from the view only.
            Target = next 5-day log return in units of the stock's own 60-day volatility.
            Features (all causal, all in regime-free units):
              * 11 block returns over the last 250 days / volatility            (Fable reversal kernel)
              * the same blocks x the stock's recent relative 4-hour range        (Team A volatility interaction)
              * cross-sectional z-score of dollar inflow above the 20-day low     (Team A order flow, linear form)
Portfolio : exact fee-aware optimizer  max w.mu - gamma/2*sum(w^2) - THR*sold     (Fable; Team C uses the same family)
            with a hard per-stock limit (Team C), a margin on the 20%-of-shares cap, no drift band above the
            limit, and pending-order handling for late execution (Fable / Team A).
Only numpy, pandas, scikit-learn. Deterministic. Uses nothing but `view`.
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
TAIL_D = 330          # daily rows needed for today's features
TAIL_H = 6 * 60       # 4-hour bars needed for today's features
MIN_ROWS = 3000       # minimum training rows before the model trades


def _ffill1(a):
    """Carry the previous row forward by at most one row where a value is missing."""
    a = np.array(a, dtype=float, copy=True)
    if len(a) > 1:
        prev = a[:-1]
        cur = a[1:]
        m = ~np.isfinite(cur) & np.isfinite(prev)
        cur[m] = prev[m]
    return a


def _range_ratio(dates, h4_time, h4_high, h4_low, nbars):
    """Per day: mean 4-hour log range of each stock over its last `nbars` bars that ended by the day's close,
    divided by the cross-sectional median, minus 1. Missing bars are skipped (at least half must be present)."""
    T, N = len(dates), h4_high.shape[1]
    out = np.full((T, N), np.nan)
    if len(h4_time) < nbars:
        return out
    with np.errstate(divide='ignore', invalid='ignore'):
        hl = np.log(h4_high / h4_low)
    ok = np.isfinite(hl) & (hl >= 0)
    cs = np.vstack([np.zeros((1, N)), np.cumsum(np.where(ok, hl, 0.0), axis=0)])
    cn = np.vstack([np.zeros((1, N)), np.cumsum(ok, axis=0)])
    k = np.searchsorted(h4_time, dates + DAY - 4 * 3600, side='right')      # bars [0, k) ended by the close
    lo = np.maximum(k - nbars, 0)
    s = cs[k] - cs[lo]
    n = cn[k] - cn[lo]
    with np.errstate(divide='ignore', invalid='ignore'), warnings.catch_warnings():
        warnings.simplefilter('ignore')
        m = np.where(n >= nbars // 2, s / n, np.nan)
        m[k < nbars // 2] = np.nan
        med = np.nanmedian(m, axis=1, keepdims=True)
        out = m / med - 1.0
    return np.clip(out, -0.8, 2.0)


def _features(dates, close, shares, h4_time, h4_high, h4_low, use_vol=True, use_flow=True):
    """Causal features: row t uses data up to day t's close only. Returns X (T,N,F), sig (T,N)."""
    close = _ffill1(close) * np.where(np.isfinite(close), 1.0, np.nan)      # prices are never invented
    shares = _ffill1(shares)                                                 # shares: carry one day
    with np.errstate(divide='ignore', invalid='ignore'), warnings.catch_warnings():
        warnings.simplefilter('ignore')
        C = pd.DataFrame(np.log(close))
        sig = C.diff().rolling(60, min_periods=20).std()
        blocks = [((C.shift(g0) - C.shift(g1)) / sig).values for g0, g1 in BLOCKS]
        cols = list(blocks)
        if use_vol:
            v6 = _range_ratio(dates, h4_time, h4_high, h4_low, 36)
            v6 = np.nan_to_num(v6)                                           # unknown range state = average
            cols += [b * v6 for b in blocks]
            cols.append(v6)
        if use_flow:
            S = pd.DataFrame(shares)
            floor = S.rolling(20, min_periods=10).min()
            E = ((S - floor) * pd.DataFrame(close)).values                   # dollars bought above the 20-day low
            # Team A's linear form in regime-free units: scaled by the cube root of relative market value
            # and by the cube of the stock's relative recent range.
            mc = (S * pd.DataFrame(close)).values
            mrel = np.clip(mc / np.nanmedian(mc, axis=1, keepdims=True), 0.1, 6.0)
            vr = _range_ratio(dates, h4_time, h4_high, h4_low, 36)
            E = E * np.cbrt(mrel) * np.clip(1.0 + np.nan_to_num(vr), 0.6, 1.6) ** 3
            mu = np.nanmean(E, axis=1, keepdims=True)
            sd = np.nanstd(E, axis=1, keepdims=True)
            z = (E - mu) / np.where(sd > 0, sd, np.nan)
            cols.append(np.nan_to_num(z))                                    # unknown flow = average
        X = np.stack(cols, axis=2)
        X[~np.isfinite(X)] = np.nan
    return X, sig.values


def _qp_weights(mu, w, ub, thr, gam):
    """max w.mu - gam/2*sum(w^2) - thr*sold, 0 <= w <= ub, sum <= 1.
    KKT: each weight is the current one clipped to [(mu-nu)/gam, (mu-nu+thr)/gam]; nu found by bisection."""
    ok = np.isfinite(mu)
    m = np.where(ok, mu, -1e9)
    ub = np.where(ok, ub, 0.0)
    w0 = np.minimum(w, ub)                      # nothing may sit above its limit

    def W(nu):
        x = np.clip(w0, (m - nu) / gam, (m - nu + thr) / gam)
        return np.clip(x, 0.0, ub)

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


class Model:
    def __init__(self, wmax=0.50, lam=20.0, thr_mult=2.5, alpha=300.0, h=5, use_vol=True, use_flow=True,
                 half_life=None, cap_margin=0.995, flow_mode='stage2', flow_window=250, flow_shrink=0.5):
        self.wmax, self.lam, self.thr, self.alpha, self.h = wmax, lam, thr_mult * FEE, alpha, h
        self.use_vol, self.use_flow, self.half_life, self.cap_margin = use_vol, use_flow, half_life, cap_margin
        self.flow_mode, self.flow_window, self.flow_shrink = flow_mode, flow_window, flow_shrink
        self.flow_beta = 0.0
        self.fitted_month = None
        self.ridge = None
        self.last_target = None
        self.last_px = None
        self.last_shares = None

    def _feat(self, view, tail):
        T = len(view.dates)
        d0 = max(0, T - TAIL_D) if tail else 0
        k0 = max(0, len(view.h4_time) - TAIL_H) if tail else 0
        return _features(view.dates[d0:], view.close[d0:], view.shares[d0:], view.h4_time[k0:],
                         view.h4_high[k0:], view.h4_low[k0:], self.use_vol, self.use_flow)

    def _fit(self, view):
        X, sig = self._feat(view, tail=False)
        T, N, K = X.shape
        h = self.h
        if T <= 60 + h:
            return False
        with np.errstate(divide='ignore', invalid='ignore'):
            C = np.log(view.close)
            y = (C[h:] - C[:-h]) / sig[:-h]                 # label of row t ends at close t+h <= today
        Xt = X[60:T - h].reshape(-1, K)
        yt = y[60:].ravel()
        age = np.repeat(np.arange(T - h - 60)[::-1], N)
        m = np.isfinite(yt) & np.isfinite(Xt[:, 0]) & np.isfinite(Xt[:, :11]).any(axis=1)
        if m.sum() < MIN_ROWS:
            return False
        Xt, yt, age = Xt[m], np.clip(yt[m], -6 * np.sqrt(h), 6 * np.sqrt(h)), age[m]
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            self.mean = np.nan_to_num(np.nanmean(Xt, axis=0))
            self.sd = np.nan_to_num(np.nanstd(Xt, axis=0)) + 1e-9
        Z = np.clip(np.nan_to_num((Xt - self.mean) / self.sd), -5, 5)
        sw = None if self.half_life is None else 0.5 ** (age / float(self.half_life))
        self.stage2 = self.use_flow and self.flow_mode == 'stage2'
        if self.stage2:
            # Stage 1: ridge without the flow column. Stage 2: slope of the recent residual on dollar flow,
            # estimated on the trailing window only, shrunk toward zero and never negative.
            f = np.clip(np.nan_to_num(Xt[:, -1]), -2.0, 6.0)
            Z[:, -1] = 0.0
            self.ridge = Ridge(alpha=self.alpha).fit(Z, yt, sample_weight=sw)
            r = age < self.flow_window
            self.flow_beta = 0.0
            if r.sum() >= MIN_ROWS:
                res = yt[r] - self.ridge.predict(Z[r])
                fr = f[r] - f[r].mean()
                b = float(fr @ (res - res.mean()) / (fr @ fr + 1e-12))
                self.flow_beta = max(0.0, (1.0 - self.flow_shrink) * b)
        else:
            self.ridge = Ridge(alpha=self.alpha).fit(Z, yt, sample_weight=sw)
        return True

    def weights(self, view, w_now):
        N = len(view.tickers)
        w_now = np.clip(np.nan_to_num(np.asarray(w_now, dtype=float).reshape(-1)[:N]), 0, None)
        month = pd.Timestamp(int(view.dates[-1]), unit='s').strftime('%Y-%m')
        if self.fitted_month != month:
            if self._fit(view):
                self.fitted_month = month
        if self.ridge is None:
            return np.zeros(N)                               # not enough history: cash
        X, sig = self._feat(view, tail=True)
        x, sg = X[-1], sig[-1]
        Z = np.clip(np.nan_to_num((x - self.mean) / self.sd), -5, 5)
        if self.stage2:
            Z[:, -1] = 0.0
            pred = self.ridge.predict(Z) + self.flow_beta * np.clip(np.nan_to_num(x[:, -1]), -2.0, 6.0)
        else:
            pred = self.ridge.predict(Z)
        mu = pred * sg                                       # expected h-day log return
        self.last_mu = mu.copy()
        px = view.close[-1]
        sh = view.shares[-1]
        if self.last_shares is not None:                     # missing shares today: carry yesterday's
            sh = np.where(np.isfinite(sh), sh, self.last_shares)
        self.last_shares = np.array(view.shares[-1], dtype=float)
        tradable = np.isfinite(px) & (px > 0)
        known = tradable & np.isfinite(sg) & np.isfinite(x[:, 0]) & np.isfinite(sh)
        mu = np.where(known, mu, np.nan)

        # Pending-order check: if holdings are not what yesterday's target should have become, the order
        # has not been executed yet, so plan from the pending target instead of the stale holdings.
        base = w_now
        if self.last_target is not None and self.last_px is not None:
            with np.errstate(divide='ignore', invalid='ignore'):
                rel = np.where(tradable & np.isfinite(self.last_px) & (self.last_px > 0), px / self.last_px, 1.0)
            exp = self.last_target * rel
            exp = exp / (exp.sum() + 1 - self.last_target.sum())
            if np.abs(exp - w_now).max() > 5e-3:
                base = self.last_target

        with np.errstate(divide='ignore', invalid='ignore'):
            cap = np.nan_to_num(CAP_SHARE * sh * px / FUND * self.cap_margin)
        ub = np.clip(np.minimum(self.wmax, cap), 0.0, 1.0)
        with np.errstate(divide='ignore', invalid='ignore'), warnings.catch_warnings():
            warnings.simplefilter('ignore')
            v = np.nanvar(np.diff(np.log(view.close[-61:]), axis=0), axis=0)
        s2 = float(np.nanmedian(v[np.isfinite(v)])) if np.isfinite(v).any() else 1e-5
        gam = max(self.lam * self.h * s2, 1e-7)

        # Stocks that cannot be traded or forecast today keep their current weight (no forced sale).
        frozen = ~known & (base > 0)
        budget = 1.0 - base[frozen].sum()
        if not np.isfinite(mu).any() or budget <= 0:
            tw = base.copy()
        else:
            tw = _qp_weights(mu, np.where(frozen, 0.0, base) / budget, ub / budget, self.thr, gam) * budget
            tw = np.where(frozen, base, tw)
        tw = np.clip(np.nan_to_num(tw), 0.0, None)
        s = tw.sum()
        if s > 1.0:
            tw = tw / s
        self.last_target, self.last_px = tw.copy(), np.array(px, dtype=float)
        return tw
