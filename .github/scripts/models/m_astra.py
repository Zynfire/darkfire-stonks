import numpy as np


def _mean(x, n):
    """Trailing n-bar average with at least 90% of observations present."""
    def total(a):
        s = np.cumsum(a, axis=0)
        s[n:] -= s[:-n]
        return s

    ok = np.isfinite(x)
    count = total(ok)
    return total(np.where(ok, x, 0.0)) / np.where(count >= .9*n, count, np.nan)


def _row(x):
    ok = np.isfinite(x)
    return np.where(ok, x, 0.).sum(1, keepdims=True) / ok.sum(1, keepdims=True).clip(1)


def _center(x):
    return x - _row(x)


def _features(p, v, scale, rows):
    r = _center(np.diff(p, axis=0, prepend=np.nan)) / scale
    v2, v6 = _mean(v, 12), _mean(v, 36)
    old = np.full_like(v, np.nan)
    old[78:] = _mean(v[:-78], 66)
    cols = []
    for n in (6, 15, 27, 39, 54, 72, 90, 108, 132, 168):
        x = -_mean(r, n) * np.sqrt(n)
        for a in (x, x*v6, x*v2, x*old, _mean(v, n)):
            a = _center(a)
            sd = _mean(np.sqrt(_row(a*a)), 60)
            cols.append(a[rows] / np.maximum(sd[rows], .001))
    return np.nan_to_num(np.stack(cols, axis=2)).clip(-6., 6.)


def _fit(X, y):
    # Average the full ridge and a smaller one using x and x*v6 only.
    valid = np.isfinite(y)
    a, b = X[valid], y[valid]
    gram, rhs = a.T @ a, a.T @ b
    gram += .30 * max(1, len(b)) * np.eye(len(rhs))
    beta = np.linalg.solve(gram, rhs)
    simple = np.arange(len(rhs)) % 5 < 2
    beta[simple] += np.linalg.solve(gram[np.ix_(simple, simple)], rhs[simple])
    return .5 * beta


def _signals(view, p, v, vol):
    # Smoothed price anchors and a small short-term continuation term.
    a = _mean(p[:-30], 91)[-1] - p[-1]
    b = _mean(p[:-48], 61)[-1] - p[-1] + .35*np.nan_to_num(p[-5] - p[-17])
    rel = np.clip(1. + _mean(v, 36)[-1], .6, 1.6)
    fast = (1. + _mean(v, 12)[-1]) / np.maximum(.1, 1. + _mean(v, 120)[-1])
    adj = .55*rel**2 + .45*np.clip(fast, .6, 1.6)
    rule = .035 * _center(((a+b)/2)[None, :])[0] * adj

    # Excess shares over a trailing 20-day low, valued in trillions.
    q = view.h4_shares[-127:]
    windows = np.lib.stride_tricks.sliding_window_view(q, 120, axis=0)
    floor = np.fmin.reduce(windows, axis=-1)
    excess = (q[-8:] - floor) * view.h4_close[-8:] / 1e12
    flow = .5 * (excess[-1] + _row(excess.T)[:, 0])
    size = np.clip(floor[-1] * view.close[-1] / 1e12, .5, 35.)
    pulse = (flow * np.cbrt(size))**2 * rel**3
    ok = np.isfinite(pulse) & np.isfinite(rule)
    z = np.zeros_like(pulse)
    if ok.sum() >= 5:
        u = pulse[ok]
        z[ok] = (u - u.mean()) / max(1e-9, u.std())
    return rule, .105 * vol * z


def _allocate(score, held, cap, vol):
    # Solve for the budget multiplier with a no-trade interval.
    band = 5.5 * np.sqrt(vol / 40.)
    risk = 2.0 * vol / 40.
    lo, hi = score.min() - risk, score.max() + band
    for _ in range(42):
        mid = (lo + hi) / 2
        buy = (score - mid) / risk
        w = np.clip(np.clip(held, buy, buy + band/risk), 0., cap)
        if w.sum() > 1.:
            lo = mid
        else:
            hi = mid
    return w / max(1., w.sum())


class Model:
    def __init__(self):
        self.beta = None
        self.last = None
        self.fitted = -1

    def weights(self, view, w_now):
        t = len(view.dates)
        if len(view.h4_time) < 320:
            return np.zeros_like(w_now)
        refit = self.beta is None or t - self.fitted >= 42
        s = slice(None) if refit else slice(-320, None)
        p = 1e4 * np.log(view.h4_close[s])
        hl = 1e4 * np.log(view.h4_high[s] / view.h4_low[s])
        scale = np.maximum(15., 1.6 * _mean(_row(hl), 42))
        v = _center(1.6 * hl / scale)
        vol = float(scale[-1, 0])

        if refit:
            # Every training label ends strictly before this UTC day.
            end = np.searchsorted(view.h4_time, view.dates[-1])
            h = 21
            ix = np.arange(840, end - h, 3)
            y = _center(p[ix+h] - p[ix]) * (6./h) / scale[ix]
            X = _features(p, v, scale, np.r_[ix, -1])
            self.beta = _fit(X[:-1], y)
            self.fitted = t
        else:
            X = _features(p, v, scale, [-1])
        ridge = vol * (X[-1] @ self.beta)
        rule, flow = _signals(view, p[-150:], v[-150:], vol)
        mix = .27 * np.clip((75. - scale[-60:].mean()) / 30., 0., 1.)
        score = (1.-mix) * (.55*ridge + .45*rule) + mix*flow

        # Drift yesterday's intended portfolio, including its cash.
        held = w_now
        if self.last is not None:
            move = np.nan_to_num(view.close[-1] / view.close[-2], nan=1.)
            held = self.last * move
            held = held / max(1e-12, 1. - self.last.sum() + held.sum())
        capacity = view.close[-1] * view.shares[-1] / 3.5e12
        valid = np.isfinite(score) & np.isfinite(capacity) & (view.close[-1] > 0)
        cap = np.where(valid, np.clip(capacity, 0., min(1., np.sqrt(40./vol))), 0.)
        self.last = _allocate(np.where(valid, score, 0.), held, cap, vol)
        return self.last.copy()
