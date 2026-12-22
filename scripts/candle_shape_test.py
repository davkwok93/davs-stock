"""Test the 8 three-candle shapes: learn on 2022-2024, compare with 2025.

Input: data/mega_prices.csv.gz. Output: data/candle_shapes_list.csv, data/candle_shapes_results.csv
Rules are in ML_CANDLE_PLAN.md.
"""
import numpy as np
import pandas as pd

DAYS = (5, 20, 60)
PERIODS = {"learn": ("2022-01-01", "2024-12-31"), "test": ("2025-01-01", "2025-12-31")}
NAMES = {"star": ("Morning star", "Evening star"), "three": ("Three white soldiers", "Three black crows"),
         "inside": ("Three inside up", "Three inside down"), "outside": ("Three outside up", "Three outside down")}
E = 2e-4  # prices are rounded to 4 decimals, so treat smaller differences as equal


def find(o, h, l, c, avg):
    """Up shapes ending on each day. avg = average body of the 20 days before day 1."""
    s = lambda x, k: x.shift(k)
    body, green, red = (c - o).abs(), c > o + E, c < o - E
    rng, wick = h - l, h - np.maximum(o, c)
    big, small = (lambda k: s(body, k) >= avg), (lambda k: s(body, k) <= .5 * avg)
    g, r = (lambda k: s(green, k).eq(True)), (lambda k: s(red, k).eq(True))
    out = {"star": r(2) & big(2) & small(1) & g(0) & big(0) & (c > (s(o, 2) + s(c, 2)) / 2)}
    t = g(2) & g(1) & g(0) & (s(c, 1) > s(c, 2)) & (c > s(c, 1))
    for k in range(3):
        t &= ~small(k) & (s(wick, k) <= .3 * s(rng, k) + E)
    out["three"] = t & avg.notna()
    out["inside"] = r(2) & big(2) & g(1) & (s(o, 1) >= s(c, 2) - E) & (s(c, 1) <= s(o, 2) + E) & g(0) & (c > s(o, 2))
    out["outside"] = r(2) & g(1) & (s(o, 1) <= s(c, 2) + E) & (s(c, 1) >= s(o, 2) - E) & g(0) & (c > s(c, 1)) & avg.notna()
    return out


def run():
    d = pd.read_csv("data/mega_prices.csv.gz", parse_dates=["date"])
    cases, days = [], []
    for t, q in d.groupby("ticker"):
        q = q.reset_index(drop=True)
        o, h, l, c = q.open, q.high, q.low, q.close
        avg = (c - o).abs().rolling(20).mean().shift(3)
        lo, hi = c.rolling(60).min(), c.rolling(60).max()
        lo2, hi2 = c.rolling(75).min(), c.rolling(75).max()
        low, high = (c - lo) / (hi - lo) <= .30, (c - lo2) / (hi2 - lo2) >= .75
        pos = pd.Series(np.where(low & ~high, "low", np.where(high & ~low, "high", "mid"))).shift(2)
        fw = pd.DataFrame({f"chg{k}": (c.shift(-k) / c - 1) * 100 for k in DAYS})
        days.append(pd.concat([q[["ticker", "date"]], fw], axis=1))
        for side, sh in ((0, find(o, h, l, c, avg)), (1, find(-o, -l, -h, -c, avg))):
            for k, m in sh.items():
                i = np.flatnonzero(m.to_numpy())
                sg = 1 if side == 0 else -1
                x = pd.concat([q.loc[i, ["ticker", "date", "close"]], fw.loc[i]], axis=1)
                x.insert(2, "shape", NAMES[k][side]); x.insert(3, "says", ("up", "down")[side])
                x["position"] = pos[i]
                x["size"] = (sg * (c - o.shift(2)) / avg)[i].round(2)
                cases.append(x)
    return pd.concat(cases), pd.concat(days)


def summary(cs, dy):
    rows = []
    for k in DAYS:
        col = f"chg{k}"
        for p, (a, b) in PERIODS.items():
            q, al = cs[cs.date.between(a, b)].dropna(subset=[col]), dy[dy.date.between(a, b)].dropna(subset=[col])
            mean = al.groupby("date")[col].mean()
            for up, dn in NAMES.values():
                for nm, sg in ((up, 1), (dn, -1)):
                    x = q[q["shape"] == nm]
                    rows.append((k, p, nm, "up" if sg == 1 else "down", len(x), (x[col] * sg > 0).mean() * 100, x[col].mean(),
                                 (x[col] - x.date.map(mean)).mean()))
            for nm, sg in (("Any normal day, up", 1), ("Any normal day, down", -1)):
                rows.append((k, p, nm, "up" if sg == 1 else "down", len(al), (al[col] * sg > 0).mean() * 100, al[col].mean(), 0.))
    return pd.DataFrame(rows, columns=["days", "period", "shape", "says", "cases", "right_pct", "avg_change", "vs_all_stocks"])


if __name__ == "__main__":
    cs, dy = run()
    keep = cs[cs.date.between(PERIODS["learn"][0], PERIODS["test"][1])].copy()
    keep.insert(0, "period", np.where(keep.date < "2025", "learn", "test"))
    sg = np.where(keep.says == "up", 1, -1)
    for k in DAYS:
        keep[f"right{k}"] = np.where(keep[f"chg{k}"] * sg > 0, "yes", "no")
    keep.sort_values(["date", "ticker", "shape"]).round(2).to_csv("data/candle_shapes_list.csv", index=False)
    r = summary(cs, dy)
    r.round(3).to_csv("data/candle_shapes_results.csv", index=False)
    print(len(keep), keep.ticker.nunique(), keep.period.value_counts().to_dict(), "missing outcomes", int(keep[["chg5", "chg20", "chg60"]].isna().sum().sum()))
    pd.set_option("display.width", 200)
    w = r.pivot(index=["days", "says", "shape"], columns="period", values=["cases", "right_pct", "avg_change", "vs_all_stocks"])
    print(w.round(2).to_string())
