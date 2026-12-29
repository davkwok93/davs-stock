#!/usr/bin/env python3
"""XGBoost inputs and answers. Rules: XGBOOST_HANDOFF.md.

Every input for day t uses only prices up to the close of day t. Run this file to prove it: it cuts the data at some
days, rebuilds the inputs, and checks they are identical.
"""
import numpy as np
import pandas as pd

from candle_today import find_shapes, snap_ties

PRICES = "data/mega_prices.csv.gz"
AHEAD = (5, 20)
TOO_NEW = ("SPCX", "SKHY", "ANT")          # never used for training or for the all-stock average
RET = (1, 3, 5, 10, 20, 60)
MARKET = ["mkt5", "mkt20", "mkt_swing20"]
BASE = ([f"ret{k}" for k in RET] + [f"rel{k}" for k in RET]
        + ["price_slope7", "vol_slope8", "pos60", "pos75", "vol_vs20", "range20", "swing20",
           "body", "upper", "lower", "gap"] + MARKET)


def load(path=PRICES):
    d = pd.read_csv(path).sort_values(["ticker", "date"]).reset_index(drop=True)
    # 3 known rows have an open or low outside the day's range: widen the range so it fits
    ohlc = d[["open", "high", "low", "close"]]
    d["high"], d["low"] = ohlc.max(axis=1), ohlc.min(axis=1)
    return d


def slope(s, n):
    """Best-fit slope of the last n values / their average, in % a day."""
    x = np.arange(n) - (n - 1) / 2
    top = sum(x[i] * s.shift(n - 1 - i) for i in range(n)) / (x ** 2).sum()
    return top / s.rolling(n).mean() * 100


def one_stock(q):
    q = q.reset_index(drop=True)
    o, h, l, c, v = q["open"], q["high"], q["low"], q["close"], q["volume"].astype(float)
    f = q[["ticker", "date"]].copy()
    for k in RET:
        f[f"ret{k}"] = (c / c.shift(k) - 1) * 100
    f["price_slope7"] = slope(c, 7)
    med = v.shift(1).rolling(20).median()
    f["vol_slope8"] = slope(v.where(v < 2 * med, med), 8)      # a spike day counts as a normal day
    for n in (60, 75):
        lo, hi = c.rolling(n).min(), c.rolling(n).max()
        f[f"pos{n}"] = (c - lo) / (hi - lo)
    f["vol_vs20"] = v / v.shift(1).rolling(20).mean()
    f["range20"] = ((h - l) / c * 100).rolling(20).mean()
    f["swing20"] = f["ret1"].rolling(20).std()
    body = (c - o).abs().shift(1).rolling(20).mean()           # average of the 20 days before today
    rng = (h - l).shift(1).rolling(20).mean()
    f["body"] = (c - o) / body
    f["upper"] = (h - np.maximum(o, c)) / rng
    f["lower"] = (np.minimum(o, c) - l) / rng
    f["gap"] = (o - c.shift(1)) / rng
    s = pd.DataFrame(snap_ties(q[["open", "high", "low", "close"]].to_numpy()), columns=list("ohlc"))
    shapes = find_shapes(s["o"], s["h"], s["l"], s["c"])
    f = pd.concat([f, pd.DataFrame({f"shape: {k}": m.astype(float) for k, m in shapes.items()})], axis=1)
    f["days"] = np.arange(1, len(q) + 1)
    return f


def inputs(d):
    f = pd.concat([one_stock(q) for _, q in d.groupby("ticker")], ignore_index=True)
    old = f[~f["ticker"].isin(TOO_NEW)]
    avg = old.groupby("date")[[f"ret{k}" for k in RET]].mean()
    for k in RET:
        f[f"rel{k}"] = f[f"ret{k}"] - f["date"].map(avg[f"ret{k}"])
    f["mkt5"], f["mkt20"] = f["date"].map(avg["ret5"]), f["date"].map(avg["ret20"])
    f["mkt_swing20"] = f["date"].map(avg["ret1"].rolling(20).std())
    return f


def answers(d):
    """chg = % change close to close after k days; rel = chg minus the all-stock average on the same days; end = last day used.
    relo = the same but bought at the NEXT open and sold at the open k days later (what a person could really do)."""
    out = []
    for _, q in d.groupby("ticker"):
        a = q[["ticker", "date"]].copy()
        for k in AHEAD:
            a[f"chg{k}"] = (q["close"].shift(-k) / q["close"] - 1) * 100
            a[f"opn{k}"] = (q["open"].shift(-k - 1) / q["open"].shift(-1) - 1) * 100
            a[f"end{k}"] = q["date"].shift(-k)
        out.append(a)
    a = pd.concat(out, ignore_index=True)
    a = a[~a["ticker"].isin(TOO_NEW)].copy()
    for k in AHEAD:
        a[f"rel{k}_y"] = a[f"chg{k}"] - a.groupby("date")[f"chg{k}"].transform("mean")
        a[f"relo{k}_y"] = a[f"opn{k}"] - a.groupby("date")[f"opn{k}"].transform("mean")
    return a


def columns(f, shapes):
    return BASE + ([c for c in f.columns if c.startswith("shape: ")] if shapes else [])


def check_no_future(d, n=12):
    full = inputs(d)
    cols = columns(full, True)
    dates = sorted(d["date"].unique())
    for day in np.random.default_rng(1).choice(dates[90:-1], n, replace=False):
        cut = inputs(d[d["date"] <= day])
        a = cut[cut["date"] == day].set_index("ticker")[cols]
        b = full[full["date"] == day].set_index("ticker")[cols]
        pd.testing.assert_frame_equal(a, b, check_exact=False, rtol=1e-7, atol=1e-7)
    print(f"no input uses a later day: checked {n} days x {len(cols)} inputs, all identical")


if __name__ == "__main__":
    d = load()
    print(d.groupby("ticker").size().value_counts().to_dict(), "volume 0 or missing:", int((d.volume.fillna(0) <= 0).sum()))
    check_no_future(d)
    f = inputs(d)
    x = f[(f.date >= "2022") & ~f.ticker.isin(TOO_NEW)]
    print(x[BASE].describe().T[["count", "mean", "min", "max"]].round(2).to_string())
    print("missing", x[BASE].isna().sum().sum(), "inf", np.isinf(x[BASE]).sum().sum(), len(x))
