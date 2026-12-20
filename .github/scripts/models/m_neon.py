"""
Final daily trading model (Ens_Conc) for the Torn City stock forecasting challenge.

Interface:
    class Model:
        def __init__(self): ...
        def weights(self, view, w_now) -> np.ndarray
"""
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

FEE = 0.001
FUND = 700e9
CAP_SHARE = 0.20

FEAT_NAMES = (
    "ret_1d", "ret_2d", "ret_3d", "ret_5d", "ret_10d", "ret_20d", "ret_40d", "ret_60d", "ret_120d",
    "dev_ema5", "dev_ema10", "dev_ema20", "dev_ema40", "dev_ema80",
    "z_ma20", "z_ma60", "ret10_vn", "ret20_vn",
    "dist_hi60", "dist_lo60", "pos_days_10", "pos_days_20", "clv_5d",
    "h4_pos_18", "h4_pos_36", "h4_vol_18", "h4_last2", "h4_dev30",
    "dsh_3d", "dsh_5d", "dsh_10d", "dsh_20d", "dsh_60d", "dev_sh_ema20", "dsh_raw_rank10",
    "vol_5d", "vol_20d", "hl_5d",
    "cs_log_mcap", "cs_z_ma20", "cs_ret_10d", "cs_dsh_10d", "mkt_ret_20d",
)


def _cs_z(arr):
    mu = np.nanmean(arr, axis=1, keepdims=True)
    sd = np.nanstd(arr, axis=1, keepdims=True)
    return (arr - mu) / (sd + 1e-8)


def extract_features(dates, open_, high, low, close, shares, h4_time, h4_close):
    """Strictly causal feature tensor (T, N, F) and daily 20-day volatility (T, N)."""
    with np.errstate(all="ignore"):
        T, N = close.shape
        logc = np.log(np.where(close > 0, close, np.nan))
        df_lc = pd.DataFrame(logc)
        r1 = df_lc.diff(1).values
        df_r1 = pd.DataFrame(r1)

        vol5 = df_r1.rolling(5, min_periods=3).std().values
        vol20 = df_r1.rolling(20, min_periods=10).std().values
        hl = np.log(np.where((high > 0) & (low > 0) & (high >= low), high / low, np.nan))
        hl5 = pd.DataFrame(hl).rolling(5, min_periods=3).mean().values
        clv = (close - low) / np.where(high > low, high - low, np.nan)
        clv5 = pd.DataFrame(clv).rolling(5, min_periods=3).mean().values

        ret_1d = r1
        ret_2d = df_lc.diff(2).values
        ret_3d = df_lc.diff(3).values
        ret_5d = df_lc.diff(5).values
        ret_10d = df_lc.diff(10).values
        ret_20d = df_lc.diff(20).values
        ret_40d = df_lc.diff(40).values
        ret_60d = df_lc.diff(60).values
        ret_120d = df_lc.diff(120).values

        dev_ema5 = logc - df_lc.ewm(span=5, min_periods=3).mean().values
        dev_ema10 = logc - df_lc.ewm(span=10, min_periods=5).mean().values
        dev_ema20 = logc - df_lc.ewm(span=20, min_periods=10).mean().values
        dev_ema40 = logc - df_lc.ewm(span=40, min_periods=20).mean().values
        dev_ema80 = logc - df_lc.ewm(span=80, min_periods=30).mean().values

        ma20 = df_lc.rolling(20, min_periods=10).mean().values
        sd20 = df_lc.rolling(20, min_periods=10).std().values
        z_ma20 = (logc - ma20) / (sd20 + 1e-6)

        ma60 = df_lc.rolling(60, min_periods=20).mean().values
        sd60 = df_lc.rolling(60, min_periods=20).std().values
        z_ma60 = (logc - ma60) / (sd60 + 1e-6)

        v20_safe = np.maximum(vol20, 0.003)
        ret10_vn = ret_10d / (v20_safe * np.sqrt(10.0))
        ret20_vn = ret_20d / (v20_safe * np.sqrt(20.0))

        dist_hi60 = logc - df_lc.rolling(60, min_periods=20).max().values
        dist_lo60 = logc - df_lc.rolling(60, min_periods=20).min().values

        pos_flag = (df_r1 > 0).astype(float).where(df_r1.notna())
        pos_days_10 = pos_flag.rolling(10, min_periods=5).mean().values
        pos_days_20 = pos_flag.rolling(20, min_periods=10).mean().values

        # 4-hour features strictly aligned to the last 4h bar ending <= end of day t
        h4_pos_18 = np.full((T, N), np.nan)
        h4_pos_36 = np.full((T, N), np.nan)
        h4_vol_18 = np.full((T, N), np.nan)
        h4_last2 = np.full((T, N), np.nan)
        h4_dev30 = np.full((T, N), np.nan)
        if len(h4_time) >= 4:
            K = len(h4_time)
            h4_lc = np.log(np.where(h4_close > 0, h4_close, np.nan))
            h4_lr = np.full((K, N), np.nan)
            h4_lr[1:] = h4_lc[1:] - h4_lc[:-1]
            step_ok = np.zeros(K, dtype=bool)
            step_ok[1:] = (h4_time[1:] - h4_time[:-1]) == 4 * 3600
            h4_lr[~step_ok] = np.nan

            df_hlr = pd.DataFrame(h4_lr)
            df_hlc = pd.DataFrame(h4_lc)
            h_pos = (df_hlr > 0).astype(float).where(df_hlr.notna())
            p18 = h_pos.rolling(18, min_periods=10).mean().values
            p36 = h_pos.rolling(36, min_periods=20).mean().values
            v18 = df_hlr.rolling(18, min_periods=10).std().values
            s2 = df_hlr.rolling(2, min_periods=1).sum().values
            d30 = h4_lc - df_hlc.ewm(span=30, min_periods=15).mean().values

            k_idx = np.searchsorted(h4_time, dates + 86400 - 4 * 3600, side="right") - 1
            valid_k = k_idx >= 0
            safe_k = np.maximum(k_idx, 0)
            fresh = valid_k & ((dates + 86400 - 4 * 3600 - h4_time[safe_k]) <= 86400)
            idx_t = np.where(fresh)[0]
            if len(idx_t) > 0:
                kk = k_idx[idx_t]
                h4_pos_18[idx_t] = p18[kk]
                h4_pos_36[idx_t] = p36[kk]
                h4_vol_18[idx_t] = v18[kk]
                h4_last2[idx_t] = s2[kk]
                h4_dev30[idx_t] = d30[kk]

        # Order flow from total_shares, outlier-clipped to suppress split/reset jumps
        lsh = np.log(np.where(shares > 0, shares, np.nan))
        dsh1 = np.full_like(lsh, np.nan)
        dsh1[1:] = lsh[1:] - lsh[:-1]
        dsh1_c = np.clip(dsh1, -0.12, 0.12)
        lsh_clean = np.cumsum(np.nan_to_num(dsh1_c, nan=0.0), axis=0)
        lsh_clean = np.where(np.isfinite(lsh), lsh_clean, np.nan)
        df_lshc = pd.DataFrame(lsh_clean)

        dsh_3d = df_lshc.diff(3).values
        dsh_5d = df_lshc.diff(5).values
        dsh_10d = df_lshc.diff(10).values
        dsh_20d = df_lshc.diff(20).values
        dsh_60d = df_lshc.diff(60).values
        dev_sh_ema20 = lsh_clean - df_lshc.ewm(span=20, min_periods=10).mean().values
        dsh_raw10 = pd.DataFrame(lsh).diff(10).values
        dsh_raw_rank10 = pd.DataFrame(dsh_raw10).rank(axis=1, pct=True).values * 2.0 - 1.0

        # Cross-sectional and market context
        mcap = np.log(np.where((shares > 0) & (close > 0), shares * close, np.nan))
        cs_log_mcap = _cs_z(mcap)
        cs_z_ma20 = _cs_z(z_ma20)
        cs_ret_10d = _cs_z(ret_10d)
        cs_dsh_10d = _cs_z(dsh_10d)
        mkt_ret_20d = np.broadcast_to(np.nanmean(ret_20d, axis=1, keepdims=True), (T, N)).copy()

        feats = np.stack([
            ret_1d, ret_2d, ret_3d, ret_5d, ret_10d, ret_20d, ret_40d, ret_60d, ret_120d,
            dev_ema5, dev_ema10, dev_ema20, dev_ema40, dev_ema80,
            z_ma20, z_ma60, ret10_vn, ret20_vn,
            dist_hi60, dist_lo60, pos_days_10, pos_days_20, clv5,
            h4_pos_18, h4_pos_36, h4_vol_18, h4_last2, h4_dev30,
            dsh_3d, dsh_5d, dsh_10d, dsh_20d, dsh_60d, dev_sh_ema20, dsh_raw_rank10,
            vol5, vol20, hl5,
            cs_log_mcap, cs_z_ma20, cs_ret_10d, cs_dsh_10d, mkt_ret_20d,
        ], axis=-1)
    return feats, vol20


def _fit_ridge_purged(X, y, day_idx, sw, alphas, purge):
    """Weighted Ridge with 3-block purged chronological CV on standardized X."""
    _, f = X.shape
    uniq_days = np.unique(day_idx)
    if len(uniq_days) < 120:
        best_alpha = alphas[len(alphas) // 2]
    else:
        cuts = np.array_split(uniq_days, 3)
        scores = np.zeros(len(alphas))
        eye = np.eye(f)
        for fold_days in cuts:
            d0, d1 = fold_days[0], fold_days[-1]
            val_m = (day_idx >= d0) & (day_idx <= d1)
            tr_m = (day_idx < d0 - purge) | (day_idx > d1 + purge)
            if tr_m.sum() < 500 or val_m.sum() < 200:
                continue
            Xtr, ytr, wtr = X[tr_m], y[tr_m], sw[tr_m]
            wsum = wtr.sum()
            xm = (Xtr * wtr[:, None]).sum(0) / wsum
            ym = (ytr * wtr).sum() / wsum
            Xc = Xtr - xm
            yc = ytr - ym
            XtWX = (Xc * wtr[:, None]).T @ Xc
            XtWy = (Xc * wtr[:, None]).T @ yc
            Xva_c = X[val_m] - xm
            yva = y[val_m]
            wva = sw[val_m]
            for ai, a in enumerate(alphas):
                beta = np.linalg.solve(XtWX + a * eye, XtWy)
                pred = ym + Xva_c @ beta
                scores[ai] += float(np.sum(wva * (yva - pred) ** 2))
        best_alpha = alphas[int(np.argmin(scores))]

    wsum = sw.sum()
    xm = (X * sw[:, None]).sum(0) / wsum
    ym = (y * sw).sum() / wsum
    Xc = X - xm
    yc = y - ym
    XtWX = (Xc * sw[:, None]).T @ Xc
    XtWy = (Xc * sw[:, None]).T @ yc
    beta = np.linalg.solve(XtWX + best_alpha * np.eye(f), XtWy)
    intercept = float(ym - xm @ beta)
    return intercept, beta, best_alpha


def solve_kkt(mu, vol20, w_now, capw, w_max, gamma, c_sell, c_buy, allow_cash=True):
    """Exact closed-form KKT optimizer for separable quadratic utility + asymmetric sell fee."""
    N = len(mu)
    ok = np.isfinite(mu) & (capw > 1e-6)
    if not ok.any():
        return np.zeros(N)
    u = np.where(ok, np.minimum(w_max, 0.995 * capw), 0.0)
    if u.sum() <= 1e-9:
        return np.zeros(N)

    v_ok = vol20[ok & np.isfinite(vol20) & (vol20 > 0)]
    v_med = float(np.median(v_ok)) if len(v_ok) > 0 else 0.01
    sig = np.where(np.isfinite(vol20) & (vol20 > 0), np.maximum(vol20, 0.004), v_med)
    # 10-day variance shrunk 50/50 toward the cross-sectional median
    v10 = 10.0 * (0.5 * sig ** 2 + 0.5 * v_med ** 2)
    a = gamma * v10
    w0 = np.clip(np.nan_to_num(w_now, nan=0.0), 0.0, 1.0)
    mu_safe = np.where(ok, mu, -1e6)

    def eval_w(lam):
        wb = (mu_safe - lam - c_buy) / a
        ws = (mu_safe - lam + c_sell) / a
        w = np.where(wb > w0, wb, np.where(ws < w0, ws, w0))
        w = np.clip(w, 0.0, u)
        return np.where(ok, w, 0.0)

    if allow_cash:
        w_zero = eval_w(0.0)
        if w_zero.sum() <= 1.0:
            return w_zero
        lo = 0.0
    else:
        if u.sum() <= 1.0:
            return u
        lo = float(np.min(mu_safe[ok]) - c_buy - np.max(a * u) - 0.1)

    hi = float(np.max(mu_safe[ok]) + c_sell + 0.1)
    for _ in range(55):
        mid = 0.5 * (lo + hi)
        if eval_w(mid).sum() > 1.0:
            lo = mid
        else:
            hi = mid
    w_out = eval_w(hi)
    s = w_out.sum()
    return w_out / s if s > 1.0 else w_out


class Model:
    """Multi-horizon Ridge + HGBR ensemble with exact fee-aware, cap-aware KKT portfolio optimizer."""

    def __init__(
        self,
        gamma=14.0,
        w_max=0.35,
        c_sell_mult=2.2,
        c_buy=0.0003,
        use_hgbr=True,
        hgbr_weight=0.40,
        refit_every=30,
        allow_cash=True,
        seed=42,
    ):
        self.gamma = float(gamma)
        self.w_max = float(w_max)
        self.c_sell = float(c_sell_mult) * FEE
        self.c_buy = float(c_buy)
        self.use_hgbr = bool(use_hgbr)
        self.hgbr_weight = float(hgbr_weight) if use_hgbr else 0.0
        self.refit_every = int(refit_every)
        self.allow_cash = bool(allow_cash)
        self.seed = int(seed)

        self.horizons = (5, 10, 20)
        # Blended forecast scaled to 10-day expected return units: 0.25*(2*r5) + 0.50*r10 + 0.25*(0.5*r20)
        self.h_scales = {5: 0.25 * 2.0, 10: 0.50 * 1.0, 20: 0.25 * 0.5}
        self.alphas = (500.0, 2000.0, 8000.0, 25000.0, 80000.0)

        self._last_fit_t = -10**9
        self._models = None
        self._prep = None

    def _fit(self, view):
        with np.errstate(all="ignore"):
            T, N = view.close.shape
            feats, _ = extract_features(
                view.dates, view.open, view.high, view.low, view.close, view.shares,
                view.h4_time, view.h4_close,
            )
            F = feats.shape[-1]
            close = view.close

            cut_prep = max(1, T - min(self.horizons))
            X_all_prep = feats[:cut_prep].reshape(-1, F)
            med = np.nanmedian(X_all_prep, axis=0)
            med = np.where(np.isfinite(med), med, 0.0)
            X_imp_prep = np.where(np.isfinite(X_all_prep), X_all_prep, med)
            mean = np.mean(X_imp_prep, axis=0)
            std = np.std(X_imp_prep, axis=0)
            std = np.where(std > 1e-8, std, 1.0)
            self._prep = (med, mean, std)

            models = {}
            for h in self.horizons:
                # Strict causality: only t <= T - 1 - h so close[t + h] <= close[T - 1]
                t_end = T - h
                if t_end <= 60:
                    continue
                y_h = close[h:T] / close[:t_end] - 1.0
                X_h = feats[:t_end]

                valid = (
                    np.isfinite(y_h)
                    & np.isfinite(close[:t_end])
                    & (close[:t_end] > 0)
                    & np.isfinite(X_h[:, :, 14])
                )
                t_grid = np.broadcast_to(np.arange(t_end)[:, None], (t_end, N))
                X_tr = X_h[valid]
                y_tr = np.clip(y_h[valid], -0.22, 0.28)
                d_tr = t_grid[valid]

                if len(y_tr) < 500:
                    continue

                # Exponential recency decay (540-day half-life, 0.35 floor)
                age = (t_end - 1) - d_tr
                sw = 0.35 + 0.65 * np.exp(-np.log(2.0) * age / 540.0)

                X_imp = np.where(np.isfinite(X_tr), X_tr, med)
                X_std = np.clip((X_imp - mean) / std, -5.0, 5.0)

                b0, beta, _ = _fit_ridge_purged(X_std, y_tr, d_tr, sw, self.alphas, purge=h + 5)

                hgbr = None
                if self.use_hgbr:
                    hgbr = HistGradientBoostingRegressor(
                        max_iter=80,
                        learning_rate=0.05,
                        max_leaf_nodes=7,
                        max_depth=3,
                        min_samples_leaf=250,
                        l2_regularization=25.0,
                        max_bins=64,
                        early_stopping=False,
                        random_state=self.seed + h,
                    )
                    hgbr.fit(X_std, y_tr, sample_weight=sw)

                models[h] = (b0, beta, hgbr)

            self._models = models
            self._last_fit_t = view.t

    def weights(self, view, w_now):
        with np.errstate(all="ignore"):
            T, N = view.close.shape
            px = view.close[-1]
            sh = view.shares[-1]
            ok_px = np.isfinite(px) & (px > 0)
            capw = np.where(ok_px & np.isfinite(sh) & (sh > 0), CAP_SHARE * sh * px / FUND, 0.0)

            if T < 120:
                w = np.where(capw > 1e-6, 1.0, 0.0)
                s = w.sum()
                return w / s if s > 0 else np.zeros(N)

            if self._models is None or (view.t - self._last_fit_t) >= self.refit_every:
                self._fit(view)

            if not self._models:
                w = np.where(capw > 1e-6, 1.0, 0.0)
                s = w.sum()
                return w / s if s > 0 else np.zeros(N)

            # Fast tail-window feature extraction for daily inference
            tail_d = min(T, 260)
            tail_h = min(len(view.h4_time), 180)
            feats_tail, vol20_tail = extract_features(
                view.dates[-tail_d:], view.open[-tail_d:], view.high[-tail_d:],
                view.low[-tail_d:], view.close[-tail_d:], view.shares[-tail_d:],
                view.h4_time[-tail_h:], view.h4_close[-tail_h:],
            )
            x_now = feats_tail[-1]
            vol20_now = vol20_tail[-1]

            med, mean, std = self._prep
            x_imp = np.where(np.isfinite(x_now), x_now, med)
            x_std = np.clip((x_imp - mean) / std, -5.0, 5.0)

            mu = np.zeros(N)
            for h, (b0, beta, hgbr) in self._models.items():
                pred_r = b0 + x_std @ beta
                if hgbr is not None:
                    pred = (1.0 - self.hgbr_weight) * pred_r + self.hgbr_weight * hgbr.predict(x_std)
                else:
                    pred = pred_r
                mu += self.h_scales[h] * pred

            core_ok = ok_px & np.isfinite(x_now[:, 14])
            mu = np.where(core_ok, mu, np.nan)

            return solve_kkt(
                mu=mu,
                vol20=vol20_now,
                w_now=w_now,
                capw=capw,
                w_max=self.w_max,
                gamma=self.gamma,
                c_sell=self.c_sell,
                c_buy=self.c_buy,
                allow_cash=self.allow_cash,
            )
