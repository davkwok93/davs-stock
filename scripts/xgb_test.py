#!/usr/bin/env python3
"""XGBoost: pick settings on 2022-2024, test once on 2025, final check on 2026 only if 2025 passed.

  python scripts/xgb_test.py tune   -> data/xgb_settings.json (uses 2022-2024 only)
  python scripts/xgb_test.py test   -> data/xgb_results.json, data/xgb_picks.csv

Decided before the 2025 test was run:
- Ranking = predicted change against the all-stock average. Top 10 every day, held 5 (or 20) days.
- Cost = 0.1% to buy + 0.1% to sell = 0.2% per pick, as if every pick is bought and sold each time.
- Average over 5 seeds. Training answers are clipped at their 1% and 99% points so a few huge moves do not steer it.
- Passed = all of: top 10 after cost > 0 against the average; top 10 > bottom 10; monthly results give t >= 2
  (bigger than luck); still > 0 after cost without the best month; still > 0 after cost without the best stock.
- An answer must end inside its own period.
"""
import itertools
import json
import sys

import numpy as np
import pandas as pd
import xgboost as xgb

from xgb_features import AHEAD, TOO_NEW, answers, columns, inputs, load

COST, TOP, SEEDS = .2, 10, 5
GRID = [dict(n_estimators=n, min_child_weight=m, shapes=s) for n, m, s in itertools.product((100, 300), (100, 500), (False, True))]
FIXED = dict(max_depth=3, learning_rate=.03, subsample=.7, colsample_bytree=.5, reg_lambda=1, tree_method="hist", n_jobs=4)
SETTINGS, RESULTS, PICKS = "data/xgb_settings.json", "data/xgb_results.json", "data/xgb_picks.csv"
LOOKED = ("JNJ", "AVGO", "MU", "BAC", "NVS")


def table(d):
    f = inputs(d)
    return f, f[~f["ticker"].isin(TOO_NEW)].merge(answers(d), on=["ticker", "date"])


def span(x, k, a, b):
    """Rows from day a up to (not including) day b, whose answer also ends before b."""
    return x[(x["date"] >= a) & (x[f"end{k}"] < b)]


def fit(x, k, s, seeds=SEEDS):
    cols = columns(x, s["shapes"])
    p = {**FIXED, "n_estimators": s["n_estimators"], "min_child_weight": s["min_child_weight"]}
    y = x[f"rel{k}_y"]
    yc = y.clip(*y.quantile([.01, .99]))
    # min_child_weight counts rows for the change model; for the chance model a row weighs p(1-p) = 1/4
    reg = [xgb.XGBRegressor(**p, random_state=i).fit(x[cols], yc) for i in range(seeds)]
    cla = [xgb.XGBClassifier(**{**p, "min_child_weight": p["min_child_weight"] / 4}, random_state=i).fit(x[cols], (y > 0).astype(int))
           for i in range(seeds)]
    return cols, reg, cla


def predict(m, x):
    cols, reg, cla = m
    return (np.mean([r.predict(x[cols]) for r in reg], axis=0), np.mean([c.predict_proba(x[cols])[:, 1] for c in cla], axis=0))


def tune(x):
    folds = [("2022-01-01", "2023-01-01", "2024-01-01"), ("2022-01-01", "2024-01-01", "2025-01-01")]
    out = {"tried": len(GRID), "score": "average daily rank match between predicted and real, 2023 and 2024", "grid": {}}
    for k in AHEAD:
        rows = []
        for s in GRID:
            ic, top = [], []
            for a, b, c in folds:
                tr, va = span(x, k, a, b), span(x, k, b, c).copy()
                va["p"], _ = predict(fit(tr, k, s, 2), va)
                ic.append(va.groupby("date")[["p", f"rel{k}_y"]].apply(lambda g: g["p"].corr(g[f"rel{k}_y"], method="spearman")).mean())
                top.append(va[va.groupby("date")["p"].rank(ascending=False, method="first") <= TOP][f"rel{k}_y"].mean())
            rows.append({**s, "match_2023": ic[0], "match_2024": ic[1], "match": np.mean(ic), "top10_2023": top[0], "top10_2024": top[1]})
        r = pd.DataFrame(rows)
        print(k, "days\n", r.round(4).to_string())
        out[str(k)] = GRID[int(r["match"].idxmax())]
        out["grid"][str(k)] = r.round(4).to_dict("records")
    json.dump(out, open(SETTINGS, "w"), indent=1)
    print({k: out[str(k)] for k in AHEAD})


def by_month(p, col):
    """Average per day first (stocks move together), then per month."""
    return p.groupby("date")[col].mean().groupby(lambda i: i[:7]).mean()


def tstat(m):
    return float(m.mean() / (m.std(ddof=1) / np.sqrt(len(m)))) if len(m) > 2 else None


def score(v, k, by):
    """How the 10 highest / lowest stocks by column `by` did."""
    y = f"rel{k}_y"
    r = v.groupby("date")[by].rank(ascending=False, method="first")
    n = v.groupby("date")[by].transform("count")
    top, bot = v[r <= TOP], v[r > n - TOP]
    daily = top.groupby("date")[y].mean()
    mon = by_month(top, y) - COST
    best_stock = top.groupby("ticker")[y].sum().idxmax()
    no_stock = top[top["ticker"] != best_stock].groupby("date")[y].mean().mean() - COST
    weeks = [daily.iloc[i::k] - COST for i in range(k)]      # one pick day every k days: no overlap
    net = daily.mean() - COST
    out = {"top": daily.mean(), "top_net": net, "bottom": bot.groupby("date")[y].mean().mean(),
           "top_plain": top.groupby("date")[f"chg{k}"].mean().mean(), "all_plain": v.groupby("date")[f"chg{k}"].mean().mean(),
           "beat_avg_pct": (top[y] > 0).mean() * 100, "normal_beat_pct": (v[y] > 0).mean() * 100,
           "up_pct": (top[f"chg{k}"] > 0).mean() * 100, "normal_up_pct": (v[f"chg{k}"] > 0).mean() * 100,
           "t_months": tstat(mon), "t_no_overlap": float(np.mean([tstat(w) for w in weeks])),
           "months_up": int((mon > 0).sum()), "months": len(mon), "best_month": mon.idxmax(),
           "net_without_best_month": daily[daily.index.str[:7] != mon.idxmax()].mean() - COST,
           "best_stock": best_stock, "net_without_best_stock": no_stock,
           "next_open_net": top.groupby("date")[f"relo{k}_y"].mean().mean() - COST, "days": len(daily)}
    out = {a: (round(float(b), 3) if isinstance(b, (float, np.floating)) else b) for a, b in out.items()}
    out["by_month"] = {a: round(float(b), 3) for a, b in mon.items()}
    out["by_month_plain"] = {a: [round(float(t), 2), round(float(u), 2)] for (a, t), u in
                             zip(by_month(top, f"chg{k}").items(), by_month(v, f"chg{k}"))}
    return out


def luck(v, k, n=2000):
    """Same test with 10 random stocks each non-overlapping period: how often does luck do as well?"""
    piv = v.pivot(index="date", columns="ticker", values=f"rel{k}_y").dropna(axis=1).to_numpy()
    rng = np.random.default_rng(0)
    res = []
    for i in range(n):
        w = piv[i % k::k]
        idx = rng.random(w.shape).argsort(axis=1)[:, :TOP]
        res.append(np.take_along_axis(w, idx, 1).mean())
    return np.array(res)


def passed(s):
    c = {"top 10 beats the average after cost": s["top_net"] > 0, "top 10 beats bottom 10": s["top"] > s["bottom"],
         "bigger than luck (monthly t >= 2)": s["t_months"] >= 2,
         "still positive without the best month": s["net_without_best_month"] > 0,
         "still positive without the best stock": s["net_without_best_stock"] > 0}
    return {a: bool(b) for a, b in c.items()}


def period(x, train_from, start, stop, st, drop=()):
    res, picks = {}, []
    for k in AHEAD:
        v = span(x, k, start, stop).copy()
        v["pred"], v["chance"] = predict(fit(span(x, k, train_from, start), k, st[str(k)]), v)
        v = v[~v["ticker"].isin(drop)].copy()
        v["rose20"], v["fell5"] = v["ret20"], -v["ret5"]
        s = score(v, k, "pred")
        r = luck(v, k)
        s["random_as_good_pct"] = round(float((r >= s["top"]).mean() * 100), 1)
        s["rank_match"] = round(float(v.groupby("date")[["pred", f"rel{k}_y"]].apply(
            lambda g: g["pred"].corr(g[f"rel{k}_y"], method="spearman")).mean()), 4)
        b = pd.cut(v["chance"], [0, .45, .475, .5, .525, .55, 1])
        cal = v.assign(hit=v[f"rel{k}_y"] > 0).groupby(b, observed=True).agg(said=("chance", "mean"), real=("hit", "mean"), n=("hit", "size"))
        s["chance_check"] = (cal * [100, 100, 1]).round(1).values.tolist()
        res[str(k)] = {"xgb": s, "rose20": score(v, k, "rose20"), "fell5": score(v, k, "fell5"),
                       "random": {"top": 0.0, "top_net": -COST}, "passed": passed(s)}
        v["rank"] = v.groupby("date")["pred"].rank(ascending=False, method="first").astype(int)
        picks.append(v[v["rank"] <= TOP].assign(days=k)[["date", "days", "rank", "ticker", "pred", "chance", f"chg{k}", f"rel{k}_y"]]
                     .set_axis(["date", "days", "rank", "ticker", "predicted_vs_avg", "chance", "real_change", "real_vs_avg"], axis=1))
    return res, pd.concat(picks)


def show(name, r):
    for k in r:
        print(f"\n== {name}, {k} days ==")
        print(pd.DataFrame({m: {a: b for a, b in r[k][m].items() if not isinstance(b, (dict, list))} for m in ("xgb", "rose20", "fell5")}).to_string())
        print(r[k]["xgb"]["by_month"], r[k]["xgb"]["chance_check"], r[k]["passed"], sep="\n")


def test(x):
    st = json.load(open(SETTINGS))
    res = {}
    res["2025"], picks = period(x[x["date"] < "2026"], "2022-01-01", "2025-01-01", "2026-01-01", st)
    show("2025", res["2025"])
    ok = all(res["2025"]["5"]["passed"].values())
    print("\n5-day test on 2025:", "PASSED" if ok else "FAILED")
    if ok:      # learn on 2022-2025, same settings
        res["2026"], p = period(x, "2022-01-01", "2026-01-01", "2027-01-01", st)
        res["2026 without the 5"], _ = period(x, "2022-01-01", "2026-01-01", "2027-01-01", st, LOOKED)
        picks = pd.concat([picks, p])
        for n in ("2026", "2026 without the 5"):
            show(n, res[n])
    res["ok"] = ok
    json.dump(res, open(RESULTS, "w"), indent=1)
    picks.round(3).to_csv(PICKS, index=False)


if __name__ == "__main__":
    _, x = table(load())
    if sys.argv[1] == "tune":
        tune(x[(x["date"] >= "2022") & (x["date"] < "2025")])
    else:
        test(x[x["date"] >= "2022"])
