#!/usr/bin/env python3
"""Today's XGBoost list: fresh prices, learn on everything since 2022 with the settings already picked, predict the last
finished day. Writes data/xgb_today.json."""
import json
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb

import xgb_features as F
from candle_today import download
from common import finalized_cutoff
from xgb_test import SETTINGS, fit, predict, span, table

GROUPS = {"How jumpy the stock is (daily range and swings)": ["range20", "swing20"],
          "What all the stocks together did lately": F.MARKET,
          "Its change over 20 and 60 days": ["ret20", "ret60", "rel20", "rel60"],
          "Its change over 1 to 10 days": [f"{a}{k}" for a in ("ret", "rel") for k in (1, 3, 5, 10)] + ["price_slope7"],
          "Where the price sits, low or high, in 60 and 75 days": ["pos60", "pos75"],
          "Volume": ["vol_slope8", "vol_vs20"],
          "Today's candle (body, wicks, gap)": ["body", "upper", "lower", "gap"]}


def fresh():
    old = pd.read_csv(F.PRICES)
    want = sorted(old["ticker"].unique())
    d = download(want)
    for _ in range(3):             # Yahoo sometimes drops a stock: ask again for the missing ones
        miss = sorted(set(want) - set(d["ticker"]))
        if not miss:
            break
        d = pd.concat([d, download(miss)], ignore_index=True)
    assert set(want) == set(d["ticker"]), f"no prices for {set(want) - set(d['ticker'])}"
    d = d[d["date"] < finalized_cutoff()]
    seen = d.groupby("date")["ticker"].nunique()
    d = d[d["date"] <= seen[seen > .9 * d["ticker"].nunique()].index.max()].sort_values(["ticker", "date"]).reset_index(drop=True)
    ohlc = d[["open", "high", "low", "close"]]
    d["high"], d["low"] = ohlc.max(axis=1), ohlc.min(axis=1)
    return d


def main():
    d = fresh()
    day = d["date"].max()
    f, x = table(d)
    now = f[(f["date"] == day) & (f["days"] > 75)].reset_index(drop=True)
    st = json.load(open(SETTINGS))
    out = {"date": day, "normal": {}, "learned_rows": {}}
    for k in F.AHEAD:
        tr = span(x, k, "2022-01-01", "9999")
        m = fit(tr, k, st[str(k)])
        now[f"rel{k}_p"], now[f"chance{k}"] = predict(m, now)
        normal = tr[f"chg{k}"].mean()
        now[f"exp{k}"] = now[f"rel{k}_p"] + normal
        out["normal"][k] = round(float(normal), 2)
        out["learned_rows"][k] = len(tr)
        # how much each input moves the prediction, on average
        cols, reg, _ = m
        sh = np.mean([np.abs(r.get_booster().predict(xgb.DMatrix(tr[cols]), pred_contribs=True)[:, :-1]).mean(0) for r in reg], axis=0)
        s = pd.Series(sh / sh.sum() * 100, index=cols)
        g = {a: float(s[b].sum()) for a, b in GROUPS.items()}
        shapes = float(s[[c for c in cols if c.startswith("shape: ")]].sum())
        if st[str(k)]["shapes"]:
            g["The 26 candle shapes"] = shapes
        assert abs(sum(g.values()) - 100) < .01
        out[f"looks_at{k}"] = {a: round(b, 1) for a, b in sorted(g.items(), key=lambda i: -i[1])}
    u = pd.read_csv("data/universe.csv").drop_duplicates("ticker").set_index("ticker")
    now = now.sort_values("rel5_p", ascending=False)
    out["left_out"] = sorted(set(d["ticker"]) - set(now["ticker"]))
    out["rows"] = [[r.ticker, u["name"].get(r.ticker, ""), u["industry"].get(r.ticker, ""), round(float(r.exp5), 2), round(float(r.chance5) * 100),
                    round(float(r.exp20), 2), round(float(r.chance20) * 100), r.ticker in F.TOO_NEW] for r in now.itertuples()]
    Path("data/xgb_today.json").write_text(json.dumps(out, indent=None))
    print({a: b for a, b in out.items() if a != "rows"})
    print(pd.DataFrame(out["rows"]).to_string())
    return d


if __name__ == "__main__":
    d = main()
    old = pd.read_csv(F.PRICES)
    m = d.merge(old, on=["ticker", "date"], suffixes=("", "_old"))
    r = (m["close"] / m["close_old"]).groupby(m["ticker"]).agg(["min", "max"])
    print("fresh vs saved prices, biggest wobble of the ratio inside one stock:", round(float((r["max"] / r["min"] - 1).max() * 100), 3), "%")
    print(d.groupby("date")["ticker"].nunique().tail(5).to_dict(), (r["max"]/r["min"]).nlargest(5).to_dict())
