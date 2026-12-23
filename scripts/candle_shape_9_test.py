"""Test the 9 more common shapes of the 26: learn on 2022-2024, compare with 2025. 2026 is not used at all.

Input: data/mega_prices.csv.gz. Output: data/candle_shapes_9_list.csv, data/candle_shapes_9_results.csv
Rules are in ML_CANDLE_PLAN.md. Direction = the direction Bulkowski measured, not the one the name suggests.
"""
import numpy as np
import pandas as pd

DAYS = (5, 20, 60)
PERIODS = {"learn": ("2022-01-01", "2024-12-31"), "test": ("2025-01-01", "2025-12-31")}
# name: (days in the shape, needs rise 1 / fall -1 before, direction Bulkowski measured, his %)
SHAPES = {"Rising window": (2, 1, 1, 75), "Falling window": (2, -1, -1, 67), "Bearish engulfing": (2, 1, -1, 79),
          "Last engulfing top": (2, 1, 1, 68), "Two black gapping": (2, -1, -1, 68), "Three outside up": (3, -1, 1, 75),
          "Matching low": (2, -1, -1, 61), "Bearish doji star": (2, 1, 1, 69), "Three white soldiers": (3, -1, 1, 82)}


def find(o, h, l, c):
    s = lambda x, k: x.shift(k)
    b, r = (c - o).abs(), h - l
    g, d = c > o, c < o
    G, D = (lambda k: s(c, k) > s(o, k)), (lambda k: s(c, k) < s(o, k))
    slope = (c - s(c, 2)) / 2 / ((c + s(c, 1) + s(c, 2)) / 3) * 100
    avg = lambda n: s(b.rolling(20).mean(), n)
    a2, a3 = avg(2), avg(3)
    eng = D(1) & g & (o < s(c, 1)) & (c > s(o, 1))
    near = ((h - c) <= .3 * r).astype(int).rolling(3).sum() == 3
    out = {"Rising window": l > s(h, 1), "Falling window": h < s(l, 1),
           "Bearish engulfing": G(1) & d & (o >= s(c, 1)) & (c <= s(o, 1)) & (b > s(b, 1)),
           "Last engulfing top": eng,
           "Two black gapping": D(1) & d & (s(h, 1) < s(l, 2)) & (h < s(h, 1)),
           "Three outside up": eng.shift(1, fill_value=False) & (c > s(c, 1)),
           "Matching low": D(1) & d & (s(b, 1) >= 1.5 * a2) & ((c - s(c, 1)).abs() <= .1 * a2),
           "Bearish doji star": G(1) & (s(b, 1) >= 1.5 * a2) & (b <= .05 * r) & (np.minimum(o, c) > s(c, 1)) & (r - b <= s(b, 1)),
           "Three white soldiers": g & G(1) & G(2) & (b.rolling(3).min() >= a3) & s(o, 1).between(s(o, 2), s(c, 2))
           & o.between(s(o, 1), s(c, 1)) & (c > s(c, 1)) & (s(c, 1) > s(c, 2)) & near}
    return {k: m & (s(slope, SHAPES[k][0]) * SHAPES[k][1] > .364) for k, m in out.items()}


def breakout(c, top, bot, i):
    """1 if a later close goes above the top first, 0 if below the bottom first."""
    for v in c[i + 1:]:
        if v > top[i]: return 1.
        if v < bot[i]: return 0.
    return np.nan


def run():
    d = pd.read_csv("data/mega_prices.csv.gz")
    d = d[(d.groupby("ticker").date.transform("min") < "2021-02") & (d.date < "2026")]  # 2026 never enters
    cases, days = [], []
    for t, q in d.groupby("ticker"):
        q = q.reset_index(drop=True)
        o, h, l, c = q.open, q.high, q.low, q.close
        year = np.where(q.date < "2025", "learn", "test")
        base = q[["ticker", "date"]].assign(period=year)
        for k in DAYS:  # the outcome must end inside the same period
            base[f"chg{k}"] = ((c.shift(-k) / c - 1) * 100).where(pd.Series(year).shift(-k) == year)
        v = c.to_numpy()
        for n in (2, 3):
            top, bot = h.rolling(n).max().to_numpy(), l.rolling(n).min().to_numpy()
            base[f"brk{n}"] = [breakout(v, top, bot, i) if i > 25 else np.nan for i in range(len(q))]
        keep = q.date >= "2022"
        days.append(base[keep])
        for k, m in find(o, h, l, c).items():
            cases.append(base[m & keep].assign(shape=k, brk=base[f"brk{SHAPES[k][0]}"]))
    return pd.concat(cases), pd.concat(days)


def summary(cs, dy):
    rows = []
    for k in DAYS:
        col = f"chg{k}"
        same = dy.groupby(["period", "date"])[col].mean()
        for p in PERIODS:
            al = dy[dy.period == p]
            for nm, (n, _, sg, his) in SHAPES.items():
                x = cs[(cs["shape"] == nm) & (cs.period == p)].dropna(subset=[col])
                ex = (x[col] - pd.MultiIndex.from_frame(x[["period", "date"]]).map(same)) * sg
                m = ex.groupby(x.date.str[:7]).agg(["sum", "count"])  # cases in one month are not independent
                se = np.sqrt(((m["sum"] - ex.mean() * m["count"]) ** 2).sum() * len(m) / max(len(m) - 1, 1)) / len(ex)
                rows.append((k, p, nm, "up" if sg > 0 else "down", len(x), (x[col] * sg > 0).mean() * 100,
                             (al[col].dropna() * sg > 0).mean() * 100, x[col].mean(), al[col].mean(), ex.mean(), ex.mean() / se,
                             (x.brk.dropna() == (sg > 0)).mean() * 100, (al[f"brk{n}"].dropna() == (sg > 0)).mean() * 100, his))
    return pd.DataFrame(rows, columns=["days", "period", "shape", "direction", "cases", "right_pct", "normal_pct", "avg_change",
                                       "normal_change", "edge_vs_all_stocks", "t", "breakout_pct", "normal_breakout_pct", "bulkowski_pct"])


if __name__ == "__main__":
    cs, dy = run()
    cs.sort_values(["date", "ticker", "shape"]).drop(columns=["brk2", "brk3"]).round(2).to_csv("data/candle_shapes_9_list.csv", index=False)
    r = summary(cs, dy)
    r.round(2).to_csv("data/candle_shapes_9_results.csv", index=False)
    pd.set_option("display.width", 250); pd.set_option("display.max_columns", 30)
    print(cs["shape"].value_counts().to_dict(), "last date", dy.date.max())
    for k in DAYS: print(r[r.days == k].drop(columns=["days"]).round(2).to_string(index=False))
    print("whole 4 years, breakout:", {k: round((cs[cs["shape"] == k].brk.dropna() == (v[2] > 0)).mean() * 100) for k, v in SHAPES.items()},
          {n: round(dy[f"brk{n}"].mean() * 100) for n in (2, 3)})
