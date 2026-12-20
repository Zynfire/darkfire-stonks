# Torn City stock forecasting challenge

You are one of three independent teams. Build the best daily trading model you can for the stock market inside the online game Torn City. Your model will be scored by the organizer on a LATER period of data that you do not have (it starts on 2025-01-01). The score is real money for a fund, so overfitting your development data costs you.

## The market
- 35 stocks (tickers in the data files) plus TCSE, the market index. Prices move every minute and are set by the game; players buy shares from and sell shares to the game. `total_shares` (column 6) is the number of shares in existence and changes when players buy or sell, so its changes are player order flow.
- Torn charges 0.1% of the value of every SALE. Buying is free. There is no shorting, borrowing or leverage.
- The fund is about $700 billion and trades once per day. On past data, trades of this size have not moved prices noticeably, but one position must not exceed 20% of a stock's total shares (the harness enforces this).

## Data you get (`data/`, everything before 2025-01-01)
- `<TICKER>_d1.json`: daily bars `[day_start_unix_utc, open, high, low, close, total_shares]`.
- `<TICKER>_h4.json`: 4-hour bars, same columns.
- Stocks start at different dates (some from April 2021, some later). Missing days are NaN in the harness.

## What you must deliver
1. `model.py` defining `class Model` with a no-argument constructor and one method:
   `weights(self, view, w_now) -> array of length N` (non-negative target portfolio weights in the order of `view.tickers`; sum <= 1, the rest is cash).
   `view` contains ONLY data up to and including today's close: `view.dates (T,)`, `view.open/high/low/close/shares (T,N)`, `view.tcse (T,)`, and 4-hour arrays `view.h4_time (K,)`, `view.h4_open/high/low/close/shares (K,N)`. `w_now` is the portfolio's current weights (after price moves).
   The harness calls `weights` once per day in date order, starting 2025-01-01 in the final scoring (so the first call already sees all data from 2021 to 2024). Your model must train itself from `view` (you may fit once on the first call and refit on a schedule you choose; cache whatever you like on `self`). It must never need anything else (no files, no network).
2. A short write-up: approach, features, how you validated it, your own development results, what you expect on unseen data, and the main risks.

## Scoring (see `harness.py`, which the organizer will use unchanged)
- Trades happen at today's close to your target weights; the 0.1% fee is charged on value sold; returns run close to close; unused weight earns nothing.
- Main score: geometric average net return per month on the unseen period. Also reported: median month, worst month, share of green months, biggest drawdown, fees, turnover, and a robustness run where every trade happens one day later.
- Limits: numpy, pandas, scipy and scikit-learn only (no lightgbm/xgboost/torch). Deterministic (fix seeds). A full two-year run (~720 daily calls) must finish in under 15 minutes on 2 CPU cores.

## Advice
- Use `python harness.py` (edit the `__main__` block) to backtest walk-forward inside your development data, e.g. train on 2021 to 2023 and test on 2024. Keep a final slice untouched until the end; do not tune on the same months over and over.
- Equal-weighting every stock earned about +0.6% a month in 2022 to 2024 with this harness. The fee matters: turnover is the usual way good forecasts lose money.
