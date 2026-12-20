"""
Team Fable: fee-aware mean-reversion model for the Torn City stock market.

Forecast : ridge regression (pooled over all stocks, refit on the 1st call of every month on all
           history in the view) of the next 5-day log return, in units of each stock's own 60-day
           volatility, on a compact "reversal kernel" basis (block returns over the last 250 days),
           a cubic/quadratic term of the 40-day z-score and normalised share-flow terms.
Portfolio: exact solution of   max  w.mu - gamma/2 * sum(w^2) - thr * (value sold)
           subject to 0 <= w <= cap, sum(w) <= 1, where gamma = LAM * 5 * (median daily variance).
           The linear selling cost creates a no-trade band around the current weights, so the
           portfolio only trades when the forecast gain beats the 0.1% fee by a margin.
Only numpy / pandas / scikit-learn. Deterministic. Uses nothing but `view`.
"""
import warnings
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge

H = 5            # forecast horizon in days
ALPHA = 300.0    # ridge penalty (on standardised features)
THR = 0.0020     # required forecast advantage (5-day return units) before selling; fee is 0.001
LAM = 20.0       # risk aversion: gamma = LAM * H * median daily variance
BAND = 1.5       # a held position may drift to BAND * its buy limit before being trimmed
WMAX = 1.0       # buy limit per stock before the 20%-of-shares cap
FUND = 700e9
CAP_SHARE = 0.20
TAIL = 320       # rows needed to compute today's features exactly
BLOCKS = [(0, 1), (1, 3), (3, 6), (6, 10), (10, 15), (15, 20), (20, 30), (30, 45), (45, 60), (60, 120), (120, 250)]


def _features(close, shares):
    """Causal features: row t uses closes/shares up to day t only. Returns (X (T,N,F), sig (T,N))."""
    with np.errstate(divide='ignore', invalid='ignore'):
        C = pd.DataFrame(np.log(close))
        S = pd.DataFrame(np.log(shares))
    sig = C.diff().rolling(60, min_periods=20).std()
    ssd = S.diff().rolling(120, min_periods=40).std()
    cols = []
    for g0, g1 in BLOCKS:
        cols.append(((C.shift(g0) - C.shift(g1)) / sig).values)
    for k in (60, 250):
        cols.append(((S - S.rolling(k, min_periods=k // 2).mean()) / ssd).values)
    cols.append(((S - S.shift(5)) / (ssd * np.sqrt(5))).values)
    cols.append(((S - S.shift(20)) / (ssd * np.sqrt(20))).values)
    z = np.clip(((C - C.rolling(40, min_periods=20).mean()) / sig).values, -8, 8)
    cols.append(z ** 3 / 20.0)
    cols.append(z ** 2 / 5.0)
    X = np.stack(cols, axis=2)
    X[~np.isfinite(X)] = np.nan
    return X, sig.values


def _qp_weights(mu, w, ub, thr, gam, band):
    """max w.mu - gam/2*sum(w^2) - thr*sold, 0<=w<=ub (held weight may stay up to band*ub), sum<=1.
    KKT: each weight is the current weight clipped to [(mu-nu)/gam, (mu-nu+thr)/gam]; nu by bisection."""
    ok = np.isfinite(mu)
    m = np.where(ok, mu, -1e9)
    hi_cap = np.where(ok, np.maximum(ub, np.minimum(w, band * ub)), 0.0)
    w0 = np.minimum(w, hi_cap)

    def W(nu):
        x = np.clip(w0, (m - nu) / gam, (m - nu + thr) / gam)
        return np.minimum(np.clip(x, 0, None), np.where(x > w0, np.maximum(ub, w0), hi_cap))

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
    def __init__(self):
        self.fitted_month = None
        self.last_target = None     # yesterday's target weights
        self.last_px = None

    def _fit(self, view):
        X, sig = _features(view.close, view.shares)
        T, N, K = X.shape
        with np.errstate(divide='ignore', invalid='ignore'):
            C = np.log(view.close)
            y = np.full((T, N), np.nan)
            y[:-H] = (C[H:] - C[:-H]) / sig[:-H]
        lo = 60
        Xt = X[lo:].reshape(-1, K)
        yt = y[lo:].ravel()
        m = np.isfinite(yt) & np.isfinite(Xt[:, 0])
        Xt, yt = Xt[m], np.clip(yt[m], -6 * np.sqrt(H), 6 * np.sqrt(H))
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            self.mean = np.nan_to_num(np.nanmean(Xt, axis=0))
            self.sd = np.nan_to_num(np.nanstd(Xt, axis=0)) + 1e-9
        Z = np.clip(np.nan_to_num((Xt - self.mean) / self.sd), -5, 5)
        self.ridge = Ridge(alpha=ALPHA).fit(Z, yt)

    def weights(self, view, w_now):
        N = len(view.tickers)
        w_now = np.nan_to_num(np.asarray(w_now, dtype=float))
        T = len(view.dates)
        if T < 150:                                   # not enough history to train: stay in cash
            return np.zeros(N)
        month = pd.Timestamp(int(view.dates[-1]), unit='s').strftime('%Y-%m')
        if self.fitted_month != month:
            self._fit(view)
            self.fitted_month = month
        s = slice(max(0, T - TAIL), T)
        X, sig = _features(view.close[s], view.shares[s])
        x, sg = X[-1], sig[-1]
        Z = np.clip(np.nan_to_num((x - self.mean) / self.sd), -5, 5)
        mu = self.ridge.predict(Z) * sg                # expected 5-day log return
        px, sh = view.close[-1], view.shares[-1]
        mu[~(np.isfinite(px) & np.isfinite(sg) & np.isfinite(x[:, 0]))] = np.nan
        cap = np.nan_to_num(CAP_SHARE * sh * px / FUND * 0.999)
        ub = np.minimum(WMAX, cap)
        with np.errstate(divide='ignore', invalid='ignore'), warnings.catch_warnings():
            warnings.simplefilter('ignore')
            r = np.diff(np.log(view.close[-61:]), axis=0)
            v = np.nanvar(r, axis=0)
        s2 = float(np.nanmedian(v[np.isfinite(v)])) if np.isfinite(v).any() else 1e-5
        gam = max(LAM * H * s2, 1e-6)
        if not np.isfinite(mu).any():
            return w_now * 0
        # Execution check. If the portfolio is not what yesterday's target should have become
        # (the order is still pending, e.g. trades are executed a day late), plan from the pending
        # target instead of the stale holdings, so the same switch is not ordered twice.
        base = w_now
        if self.last_target is not None:
            with np.errstate(divide='ignore', invalid='ignore'):
                rel = np.where(np.isfinite(px) & np.isfinite(self.last_px) & (self.last_px > 0), px / self.last_px, 1.0)
            exp = self.last_target * rel
            exp = exp / (exp.sum() + 1 - self.last_target.sum())
            if np.abs(exp - w_now).max() > 5e-3:
                base = self.last_target
        tw = _qp_weights(mu, base, ub, THR, gam, BAND)
        self.last_target, self.last_px = tw.copy(), px.copy()
        return tw
