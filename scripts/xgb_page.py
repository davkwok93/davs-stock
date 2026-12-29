#!/usr/bin/env python3
"""Builds xgb_report.html from data/xgb_today.json and data/xgb_results.json (results fixed: 2025 failed, 2026 not opened)."""
import json
import re

T = json.load(open("data/xgb_today.json"))
R = json.load(open("data/xgb_results.json"))
assert not R["ok"], "the page text is written for a failed test"
FIX = {"BRK-B": "Insurance and holdings"}
NAME = r"( Class [A-C])?( Common Stock| American Depositary| Ordinary Shares| New York Reg| \(DE\)| Subordinate| ADS).*$"
rows = [[t, re.sub(NAME, "", n).strip(), FIX.get(t) or (i if isinstance(i, str) else ""), *rest] for t, n, i, *rest in T["rows"]]
months = {k: [[m, round(a - .2, 2), b] for m, (a, b) in R["2025"][k]["xgb"]["by_month_plain"].items()] for k in ("5", "20")}
simple = {k: [["XGBoost", R["2025"][k]["xgb"]["top_net"]], ["Fell most in 5 days", R["2025"][k]["fell5"]["top_net"]],
              ["Rose most in 20 days", R["2025"][k]["rose20"]["top_net"]], ["Picked at random", -.2]] for k in ("5", "20")}
x = R["2025"]["5"]["xgb"]
sg = lambda v: f"{v:+.2f}%".replace("-", "−")
rules = [["Top 10 beat the average, after cost", x["top_net"] > 0, f"{sg(x['top_net'])} per 5 days"],
         ["Top 10 beat the 10 it liked least", x["top"] > x["bottom"], f"{sg(x['top'])} against {sg(x['bottom'])}, before cost"],
         ["Gain is bigger than luck", False, f"Luck score {x['t_months']:.2f}. It needed 2 or more"],
         ["Still a gain without the best month", False, f"{sg(x['net_without_best_month'])} without September"],
         ["Still a gain without the best stock", False, f"{sg(x['net_without_best_stock'])} without {x['best_stock']}"]]
assert x["best_month"] == "2025-09" and x["t_months"] < 2 and x["net_without_best_month"] < 0 and x["net_without_best_stock"] < 0
data = json.dumps(dict(rows=rows, months=months, simple=simple, rules=rules, looks={"5": T["looks_at5"], "20": T["looks_at20"]},
                       normal=T["normal"]), separators=(",", ":"))
page = open("scripts/xgb_page_template.html").read().replace("__DATA__", data.replace("<", "\\u003c"))
from datetime import date
page = page.replace("__DATE__", date.fromisoformat(T["date"]).strftime("%b %-d, %Y")).replace("__N__", str(len(rows)))
page = page.replace("__N5__", sg(T["normal"]["5"])).replace("__N20__", sg(T["normal"]["20"]))
open("xgb_report.html", "w").write(page)
print(len(page) // 1024, "KB")
