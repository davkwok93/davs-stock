#!/usr/bin/env python3
"""CAN tab: which of the 26 candle shapes the mega stocks made on the latest finished day.

Called at the end of refresh_daily.py. Pulls full OHLC for the mega tier from Yahoo, finds every
shape since STATS_START, and writes data/candles.json (latest day's shapes + what happened after
each shape in the past), data/candle_history.json and data/charts/<ticker>.json. Rules are in ML_CANDLE_PLAN.md on the ML candle branch. "Average body" is
the mean |close - open| of the 20 days before the shape.
"""
import json

import numpy as np
import pandas as pd

from common import DATA, STOCK_CSV, UNIVERSE_CSV, finalized_cutoff

OUT = DATA / "candles.json"
HISTORY = DATA / "candle_history.json"
CHARTS = DATA / "charts"           # one small price file per ticker for the graph popup
CHART_TICKERS = ("UNH", "COST", "BAC")   # examples for now
PRICE_START = "2021-01-01"
STATS_START = "2022-01-01"
SLOPE = .364      # % a day over the 3 closes before the shape = a rise / fall
AHEAD = (5, 20)   # trading days after the shape

# name: (days in the shape, needs a rise 1 / fall -1 before, overall rank, r = reversal / c = continuation,
#        its rank, direction Bulkowski measured: up 1 / down -1)
SHAPES = {
    "Bearish three-line strike": (4, -1, 1, "r", 2, 1), "Bullish three-line strike": (4, 1, 2, "r", 19, -1),
    "Three black crows": (3, 1, 3, "r", 7, -1), "Evening star": (3, 1, 4, "r", 10, -1),
    "Upside tasuki gap": (3, 1, 5, "c", 25, 1), "Inverted hammer": (2, -1, 6, "c", 13, -1),
    "Falling window": (2, -1, 7, "c", 11, -1), "Matching low": (2, -1, 8, "c", 19, -1),
    "Bullish abandoned baby": (3, -1, 9, "r", 13, 1), "Two black gapping": (2, -1, 10, "c", 10, -1),
    "Morning star": (3, -1, 12, "r", 6, 1), "Identical three crows": (3, 1, 24, "r", 4, -1),
    "Morning doji star": (3, -1, 25, "r", 8, 1), "Three white soldiers": (3, -1, 32, "r", 3, 1),
    "Three outside up": (3, -1, 34, "r", 9, 1), "Bullish separating lines": (2, 1, 36, "c", 6, 1),
    "Rising window": (2, 1, 42, "c", 3, 1), "Bearish doji star": (2, 1, 51, "c", 8, 1),
    "Last engulfing top": (2, 1, 79, "c", 9, 1), "Mat hold": (5, 1, 86, "c", 1, 1),
    "Falling 3 methods": (5, -1, 89, "c", 7, -1), "Bearish engulfing": (2, 1, 91, "r", 5, -1),
    "Deliberation": (3, 1, 93, "c", 2, 1), "Rising 3 methods": (5, 1, 94, "c", 5, 1),
    "Concealing baby swallow": (4, -1, 101, "c", 3, -1), "Three stars in the south": (3, -1, 103, "r", 1, 1),
}


def find_shapes(o, h, l, c):
    """{shape: boolean Series}, True on the LAST day of the shape. Inputs: one ticker's Series, oldest first."""
    top, bot = np.maximum(o, c), np.minimum(o, c)
    base = {"o": o, "h": h, "l": l, "c": c, "t": top, "b": bot, "body": (c - o).abs(), "r": h - l,
            "up": h - top, "lo": bot - l}
    avg0 = base["body"].rolling(20).mean()
    slope0 = (c - c.shift(2)) / 2 / ((c + c.shift(1) + c.shift(2)) / 3) * 100
    out = {}
    for name, (n, before, *_) in SHAPES.items():
        # D(k) = day k of the shape (1 = first day)
        def D(k, n=n):
            return {key: s.shift(n - k) for key, s in base.items()}
        avg, slope = avg0.shift(n), slope0.shift(n)
        d = {k: D(k) for k in range(1, n + 1)}
        G = {k: d[k]["c"] > d[k]["o"] for k in d}
        R = {k: d[k]["c"] < d[k]["o"] for k in d}
        size = {k: d[k]["body"] / avg for k in d}
        doji = {k: d[k]["body"] <= .05 * d[k]["r"] for k in d}
        mid1 = (d[1]["o"] + d[1]["c"]) / 2
        a, b = d[1], d[2]
        e = d.get(3)
        if name == "Bearish three-line strike":
            m = R[1] & R[2] & R[3] & G[4] & (b["l"] < a["l"]) & (e["l"] < b["l"]) & (d[4]["o"] < e["c"]) & (d[4]["c"] > a["o"])
        elif name == "Bullish three-line strike":
            m = G[1] & G[2] & G[3] & R[4] & (b["c"] > a["c"]) & (e["c"] > b["c"]) & (d[4]["o"] > e["c"]) & (d[4]["c"] < a["o"])
        elif name == "Three black crows":
            m = R[1] & R[2] & R[3]
            for x, y in ((a, b), (b, e)):
                m &= y["o"].between(x["c"], x["o"]) & (y["l"] < x["l"])
            for k in d:
                m &= (size[k] >= 1) & (d[k]["lo"] <= .3 * d[k]["r"])
        elif name == "Three white soldiers":
            m = G[1] & G[2] & G[3]
            for x, y in ((a, b), (b, e)):
                m &= y["o"].between(x["o"], x["c"]) & (y["c"] > x["c"])
            for k in d:
                m &= (size[k] >= 1) & (d[k]["up"] <= .3 * d[k]["r"])
        elif name == "Identical three crows":
            m = R[1] & R[2] & R[3] & (size[1] >= 1) & (size[2] >= 1) & (size[3] >= 1)
            for x, y in ((a, b), (b, e)):
                m &= ((y["o"] - x["c"]).abs() <= .25 * avg) & (y["c"] < x["c"])
        elif name == "Evening star":
            m = (G[1] & R[3] & (size[1] >= 1.5) & (size[3] >= 1.5) & (size[2] <= .5) & (b["b"] > a["t"])
                 & (e["o"] < b["b"]) & (e["c"] <= mid1))
        elif name == "Morning star":
            m = (R[1] & G[3] & (size[1] >= 1.5) & (size[3] >= 1.5) & (size[2] <= .5) & (b["t"] < a["b"])
                 & (e["o"] > b["t"]) & (e["c"] >= mid1))
        elif name == "Upside tasuki gap":
            m = (G[1] & G[2] & R[3] & (b["l"] > a["h"]) & (e["o"] > b["o"]) & (e["o"] < b["c"])
                 & (e["c"] > a["c"]) & (e["c"] < b["o"]))
        elif name == "Inverted hammer":
            m = (R[1] & (size[1] >= 1.5) & (a["lo"] <= .3 * a["r"]) & (size[2] <= .5) & ~doji[2] & (b["o"] < a["c"])
                 & (b["up"] >= 2 * b["body"]) & (b["lo"] <= .1 * b["r"]))
        elif name == "Falling window":
            m = b["h"] < a["l"]
        elif name == "Rising window":
            m = b["l"] > a["h"]
        elif name == "Matching low":
            m = R[1] & R[2] & (size[1] >= 1.5) & ((b["c"] - a["c"]).abs() <= .1 * avg)
        elif name == "Bullish abandoned baby":
            m = R[1] & G[3] & doji[2] & (b["h"] < a["l"]) & (b["h"] < e["l"])
        elif name == "Two black gapping":
            m = R[1] & R[2] & (a["h"] < l.shift(n)) & (b["h"] < a["h"])
        elif name == "Morning doji star":
            m = R[1] & G[3] & (size[1] >= 1.5) & (size[3] >= 1.5) & doji[2] & (b["t"] < a["b"]) & (b["t"] < e["b"])
        elif name == "Three outside up":
            m = R[1] & G[2] & (b["o"] < a["c"]) & (b["c"] > a["o"]) & (e["c"] > b["c"])
        elif name == "Bullish separating lines":
            m = R[1] & G[2] & (size[1] >= 1.5) & (size[2] >= 1.5) & ((b["o"] - a["o"]).abs() <= .1 * avg)
        elif name == "Bearish doji star":
            m = G[1] & (size[1] >= 1.5) & doji[2] & (b["b"] > a["t"]) & (b["up"] + b["lo"] <= a["body"])
        elif name == "Last engulfing top":
            m = R[1] & G[2] & (b["o"] < a["c"]) & (b["c"] > a["o"])
        elif name == "Bearish engulfing":
            m = G[1] & R[2] & (b["o"] >= a["c"]) & (b["c"] <= a["o"]) & (b["body"] > a["body"])
        elif name == "Deliberation":
            m = (G[1] & G[2] & G[3] & (size[1] >= 1.5) & (size[2] >= 1.5) & (size[3] <= .5) & (b["o"] > a["o"])
                 & (e["o"] > b["o"]) & (b["c"] > a["c"]) & (e["c"] > b["c"]) & ((e["o"] - b["c"]).abs() <= .25 * avg))
        elif name in ("Mat hold", "Rising 3 methods", "Falling 3 methods"):
            f, z = d[4], d[5]
            m = (size[1] >= 1.5) & (size[5] >= 1.5) & (size[2] <= .5) & (size[3] <= .5) & (size[4] <= .5)
            if name == "Falling 3 methods":
                m &= R[1] & R[5] & G[2] & G[4] & (f["c"] > b["c"]) & (z["c"] < a["c"])
                for x in (b, e, f):
                    m &= (x["l"] >= a["l"]) & (x["h"] <= a["h"])
            else:
                m &= G[1] & G[5] & R[2] & R[4] & (f["c"] < b["c"])
                if name == "Mat hold":
                    m &= b["c"] > a["c"]
                    for x in (b, e, f):
                        m &= x["b"] > a["l"]
                    for x in (a, b, e, f):
                        m &= z["c"] > x["h"]
                else:
                    m &= z["c"] > a["c"]
                    for x in (b, e, f):
                        m &= x["c"].between(a["l"], a["h"])
        elif name == "Concealing baby swallow":
            m = (R[1] & R[2] & R[3] & R[4] & (size[1] >= 1.5) & (size[2] >= 1.5) & (e["o"] < b["c"]) & (e["h"] > b["c"])
                 & (e["up"] >= 2 * e["body"]) & (d[4]["h"] >= e["h"]) & (d[4]["l"] <= e["l"]))
            for x in (a, b):
                m &= (x["up"] <= .05 * x["r"]) & (x["lo"] <= .05 * x["r"])
        else:  # Three stars in the south
            m = (R[1] & R[2] & R[3] & (size[1] >= 1.5) & (a["lo"] >= 2 * a["body"]) & (b["lo"] >= 2 * b["body"])
                 & (b["r"] < a["r"]) & (b["l"] > a["l"]) & (e["up"] <= .05 * e["r"]) & (e["lo"] <= .05 * e["r"])
                 & (e["h"] <= b["h"]) & (e["l"] >= b["l"]))
        out[name] = (m & (slope * before > SLOPE)).fillna(False).astype(bool)
    return out


def snap_ties(v):
    """v: day x (open, high, low, close). Yahoo's adjusted prices carry a little noise that differs on every download, so
    two prices that were really equal come out a hair apart. Set a price equal to one from the same or the 5 days before
    it when they differ by less than any real price tick, so "opens at yesterday's close" gives the same answer every day."""
    flat = v.ravel().tolist()
    for i in range(1, len(flat)):
        x = flat[i]
        tol = max(2e-4, 5e-7 * x)
        for j in range(i - 1, max(-1, i - 24), -1):
            if abs(flat[j] - x) <= tol:
                flat[i] = flat[j]
                break
    return np.array(flat).reshape(v.shape)


def scan(prices):
    """prices: long frame ticker/date/open/high/low/close. Returns (cases, every stock-day), with % change after AHEAD days."""
    cases, days = [], []
    for t, q in prices.groupby("ticker", sort=True):
        q = q.sort_values("date").reset_index(drop=True)
        ohlc = ["open", "high", "low", "close"]
        q[ohlc] = snap_ties(q[ohlc].to_numpy())
        base = q[["ticker", "date"]].copy()
        for k in AHEAD:
            base[f"d{k}"] = (q["close"].shift(-k) / q["close"] - 1) * 100
        keep = (q["date"] >= STATS_START) & (q.index >= 30)
        days.append(base[keep])
        for name, m in find_shapes(q["open"], q["high"], q["low"], q["close"]).items():
            cases.append(base[m & keep].assign(shape=name))
    return pd.concat(cases, ignore_index=True), pd.concat(days, ignore_index=True)


def after(df):
    """[average change, % of cases that went up, cases] for each horizon."""
    out = {}
    for k in AHEAD:
        s = df[f"d{k}"].dropna()
        out[f"d{k}"] = [round(float(s.mean()), 1), round(float((s > 0).mean() * 100)), int(len(s))] if len(s) else None
    return out


def fill_blank_days(d):
    """Yahoo sometimes ships a recent day with volume but blank prices. Rebuild it from hourly bars, and use the
    open / close refresh_daily.py already saved in stock_data.csv when it has them. The next run replaces it with
    Yahoo's own daily bar."""
    import yfinance as yf
    cutoff = finalized_cutoff()
    recent = (pd.Timestamp(cutoff) - pd.Timedelta(days=14)).strftime("%Y-%m-%d")
    gap = d[d["close"].isna() & d["volume"].notna() & (d["date"] >= recent) & (d["date"] < cutoff)]
    if gap.empty:
        return d
    raw = yf.download(sorted(gap["ticker"].unique()), start=gap["date"].min(), end=cutoff, interval="1h",
                      auto_adjust=True, progress=False, group_by="ticker", threads=4)
    saved = pd.read_csv(STOCK_CSV, dtype={"ticker": str}).set_index(["ticker", "date"]) if STOCK_CSV.exists() else None
    filled = 0
    for i in gap.index:
        t, day = d.at[i, "ticker"], d.at[i, "date"]
        if t not in raw.columns.get_level_values(0):
            continue
        x = raw[t].dropna(subset=["Close"])
        ts = x.index.tz_convert("America/New_York") if x.index.tz is not None else x.index
        x = x[ts.strftime("%Y-%m-%d") == day]
        if x.empty:
            continue
        o, c = x["Open"].iloc[0], x["Close"].iloc[-1]
        if saved is not None and (t, day) in saved.index:
            o, c = (new if pd.notna(new) else old for new, old in zip(saved.loc[(t, day), ["open", "close"]], (o, c)))
        d.loc[i, ["open", "high", "low", "close"]] = [o, max(x["High"].max(), o, c), min(x["Low"].min(), o, c), c]
        filled += 1
    print(f"candles: rebuilt {filled}/{len(gap)} blank days from hourly bars")
    return d


def download(tickers):
    import yfinance as yf
    end = (pd.Timestamp.today().normalize() + pd.Timedelta(days=1)).strftime("%Y-%m-%d")
    raw = yf.download(tickers, start=PRICE_START, end=end, auto_adjust=True, progress=False, group_by="ticker", threads=4)
    parts = []
    for t in tickers:
        if t not in raw.columns.get_level_values(0):
            continue
        x = raw[t][["Open", "High", "Low", "Close", "Volume"]].dropna(how="all").reset_index()
        x.columns = ["date", "open", "high", "low", "close", "volume"]
        x.insert(0, "ticker", t)
        parts.append(x)
    d = pd.concat(parts, ignore_index=True)
    d["date"] = pd.to_datetime(d["date"]).dt.strftime("%Y-%m-%d")
    d = fill_blank_days(d).dropna(subset=["open", "high", "low", "close"])
    return d.round(4)


def write_charts(prices, latest):
    """data/charts/<ticker>.json: a bit over 1 year of daily [date, open, high, low, close, volume]. Returns the tickers written."""
    CHARTS.mkdir(exist_ok=True)
    start = (pd.Timestamp(latest) - pd.DateOffset(months=12, days=7)).strftime("%Y-%m-%d")
    done = []
    for t in CHART_TICKERS:
        q = prices[(prices["ticker"] == t) & (prices["date"] >= start)].sort_values("date")
        if q.empty:
            continue
        q = q.assign(volume=q["volume"].fillna(0).astype("int64"))
        rows = q[["date", "open", "high", "low", "close", "volume"]].round(2).values.tolist()
        (CHARTS / f"{t}.json").write_text(json.dumps({"ticker": t, "rows": rows}, separators=(",", ":")))
        done.append(t)
    return done


def write_history(cases, mega):
    """Every shape since STATS_START and what that stock did next, newest first.
    Compact like bb_history.json: ticker and shape info live once, each row is an array in "fields" order."""
    names = list(SHAPES)
    ev = cases.sort_values(["date", "ticker"], ascending=False)
    num = lambda v: None if pd.isna(v) else round(float(v), 1) + 0.0   # + 0.0 turns -0.0 into 0.0
    rows = [[r.date, r.ticker, names.index(r.shape), *(num(getattr(r, f"d{k}")) for k in AHEAD)]
            for r in ev.itertuples(index=False)]
    HISTORY.write_text(json.dumps({
        "fields": ["date", "ticker", "shape", *(f"d{k}" for k in AHEAD)],
        "shapes": [[n, *SHAPES[n][2:]] for n in names],      # name, overall, kind, rank, way
        "tickers": {t: [mega.at[t, "sector"], mega.at[t, "industry"]] for t in ev["ticker"].unique()},
        "rows": rows}, separators=(",", ":")))
    print(f"candle_history.json: {len(rows)} shapes")


def build_candles():
    uni = pd.read_csv(UNIVERSE_CSV)
    mega = uni[uni["tier"] == "mega"].fillna("").set_index("ticker")
    prices = download(mega.index.tolist())
    prices = prices[prices["date"] < finalized_cutoff()]
    seen = prices.groupby("date")["ticker"].nunique()
    latest = seen[seen > .5 * len(mega)].index.max()
    prices = prices[prices["date"] <= latest]
    cases, days = scan(prices)
    stats = {n: after(cases[cases["shape"] == n]) for n in SHAPES}
    write_history(cases, mega)
    rows = []
    for t, name in cases.loc[cases["date"] == latest, ["ticker", "shape"]].itertuples(index=False):
        n, _, overall, kind, rank, way = SHAPES[name]
        rows.append({"ticker": t, "tier": "mega", "sector": mega.at[t, "sector"], "industry": mega.at[t, "industry"],
                     "shape": name, "overall": overall, "kind": kind, "rank": rank, "way": way, **stats[name]})
    payload = {"date": latest, "generated": pd.Timestamp.now().isoformat(timespec="seconds"), "from": STATS_START,
               "stocks": int(prices.loc[prices["date"] == latest, "ticker"].nunique()), "charts": write_charts(prices, latest), "normal": after(days), "rows": rows}
    OUT.write_text(json.dumps(payload))
    print(f"candles.json: {len(rows)} shapes on {latest} across {payload['stocks']} mega stocks")


if __name__ == "__main__":
    build_candles()
