# B) XGBoost: handoff

This is the full brief for the chat **"B) XGBoost"**. It continues chat "A) ML candle". Read this file first, then
`ML_CANDLE_PLAN.md` for background. Where they differ, this file wins.

## What David wants
Hands off. The data exists and the model is picked. Train it, check it honestly, and give predictions that say how good
each mega stock looks for the next few days. **When David sends the start message, that is the go for everything in
"The job". Do not stop to ask for choices this file already makes, or that have a sensible default.**

Stop and ask only for: money, anything on the live dashboard or the `main` branch, deleting something, or a problem that
makes the result meaningless.

## How to talk to David
- Short, simple words, no jargon. If a term is needed, explain it in one line with a small example.
- Answer the question asked. Do not add ideas, filters or features nobody asked for.
- Do not hide a bad result. "It does not work" is a useful answer.
- `a5` / `a10` = answer in at most 5 / 10 lines. `www` = the whole plan, written out.
- Charts: a button for "1 year in 1 line" and "Bigger", fit the window, no sideways scroll, show the rule or meaning next to it.
- HTML files: keep them under about 0.2 MB, a 1.5 MB one did not load in David's app.

## The data
- `data/mega_prices.csv.gz`: ticker, date, open, high, low, close, volume. 68 mega stocks, daily, Jan 2021 to Dec 22, 2026,
  adjusted for splits and dividends. **It is on the branch `claude/fervent-hawking-hq4v5m`, not on `main`.**
- 65 stocks have the full history. Leave SPCX, SKHY and ANT out of training, they are too new.
- 3 rows have an open or low that does not fit the day's range: SHEL 2021-05-05, SHEL 2023-01-24, TM 2026-12-22.
- For newer prices use `download()` in `scripts/candle_today.py` (on `main`). Yahoo sometimes sends a recent day with volume
  but blank prices, and that function already repairs it. Never use a day that has not closed yet.
- Known weakness: these are today's biggest companies, so the past looks better than it was. Always compare with the
  average of the same stocks on the same days, never with zero.

## The model
**XGBoost, small trees (3 levels deep).** Chosen over the CNN to start with, because there are only 65 stocks and a few
years, and a neural net needs more data than that.

**What it predicts, for each stock each day, after the close:**
| | Main | Second |
|---|---|---|
| How far ahead | 5 trading days | 20 trading days |
| Number 1 | Change compared with the average of all the stocks over the same days | same |
| Number 2 | Chance it does better than that average | same |

Also turn number 1 into an expected change in plain % (add the average change of a normal day), since that is what David reads.

**What it may look at** (only things known at that day's close):
- Returns over the last 1, 3, 5, 10, 20 and 60 days, and the same compared with the all-stock average
- The 7-day price slope and 8-day volume slope, the position in the 60-day and 75-day range, exactly as in `ML_CANDLE_PLAN.md`
- Volume against its 20-day average, average daily range, how much it has swung over 20 days
- Today's candle: body, upper wick, lower wick, gap from yesterday, each divided by the 20-day average body or range
- The average of all the stocks: its 5 and 20 day change, and its swings
- Optional: which of the 26 candle shapes it made (`find_shapes()` in `scripts/candle_today.py`)

No company names or tickers as inputs, and no raw prices: the model would memorize which stocks won.

## The job
1. **Build the inputs and the answers.** Test that no input uses a later day: recompute some days from data cut off at that
   day and check that the inputs are identical.
2. **Learn on 2022 to 2024.** Pick the settings only inside these years, moving forward in time (for example learn on 2022,
   check on 2023; learn on 2022 to 2023, check on 2024). Never shuffle days. Leave out the last 5 or 20 days before each cut,
   because their answers reach over it. Try a small number of settings and write down how many.
3. **Test once on 2025**, with the settings fixed. Report it whatever it says.
4. **Final check once on 2026**, only if 2025 passed. JNJ, AVGO, MU, BAC and NVS have been looked at in 2026, so also show
   the result without those five.
5. **Compare with simple things** on the same days: picking at random, buying what rose most over the last 20 days, buying
   what fell most over the last 5 days. If XGBoost does not beat those, it adds nothing.
6. **Make today's predictions** for all stocks with enough history, from a model trained on everything up to now, using the same settings.

## What counts as "it works" (decided before running)
All of these, for the 5-day prediction, in 2025:
- The 10 stocks it likes most do better than the average of all stocks, after 0.1% cost per buy and sell
- They also do better than the 10 it likes least
- The gain is bigger than luck: count by month or week, not by stock-day, because stocks move together
- It is not one lucky month or one stock: still positive without the best month and without the best stock

If it fails, say so plainly and still show today's list, marked **"did not pass the test, do not trade on it"**. Do not keep
changing the model until 2025 looks good: that is just finding luck.

## What David gets
1. A short answer: does it work, yes or no, and how much better than normal, in plain numbers.
2. One HTML page:
   - Today's list, best to worst: ticker, industry, expected change after 5 and 20 days, chance to beat the average
   - How it did in 2025 (and 2026): top 10 against the average, month by month
   - What the model looks at most, in plain words
3. Scripts in `scripts/`, results in `data/`, and a short result section added to this file.

## What we already know
- 26 candle shapes were tested on this data. None clearly beat the other stocks in both 2022-2024 and 2025, so do not expect
  much from candle inputs alone.
- Percentages like "75% right" from books mostly come from an easy way of counting. Compare with a normal day: a stock is up
  about 54% of the time after 5 days and 57% after 20 days with no signal at all.
- The 27 boxes (chat A) are not tested. Their groups are not confirmed. Do not change them here.

## Rules for the project
- Work on your own branch, commit and push there. Do not touch `main` or the live dashboard without David's yes.
- The dashboard (Vol, BB, CAN) belongs to chat A and other chats.
- No pull request unless David asks. No keys or personal details in the project, the site is public.

## Result (run Dec 28, 2026)
**It does not work well enough to trade. 5-day test on 2025: 2 of 5 rules met, so FAILED.** 2025 was run once.

| 2025, 5 days ahead | Result | OK? |
|---|---|---|
| Top 10 against the average, after 0.2% cost (0.1% buy + 0.1% sell) | +0.04% | yes |
| Top 10 against bottom 10, before cost | +0.24% against -0.30% | yes |
| Bigger than luck (monthly t of 2 or more, set before the run) | t = 0.06 | no |
| Without the best month (Sep) | -0.13% | no |
| Without the best stock (AMD) | -0.05% | no |

- Its picks beat the average 51% of the time; any stock on any day does so 49% of the time
- Same test for simple rules, after cost: fell most in 5 days +0.06%, rose most in 20 days -0.21%, random -0.20%. XGBoost adds nothing
- 20 days ahead: +0.16% after cost, also luck. Fell most in 5 days +0.51%, rose most in 20 days +0.23%
- Learning years: 8 settings tried per time span. The order was backwards in 2023 and barely right in 2024
- **2026 was not tested**, because 2025 failed. It is still unseen as a test for XGBoost. Today's list does learn from 2026
- It looks mostly at how jumpy a stock is and its past change. Candles, shapes and volume count for almost nothing
- Data note: the saved file misses 2 dividends of RY (Oct 2025, Jan 2026), about 0.7% each. Too small to change the result.
  Today's list uses fresh prices

Files: `xgb_report.html` (the page), `scripts/xgb_features.py` (inputs + no-future check), `scripts/xgb_test.py` (tune, test),
`scripts/xgb_today.py` (today's list), `scripts/xgb_page.py`, `data/xgb_settings.json`, `data/xgb_results.json`,
`data/xgb_picks.csv`, `data/xgb_today.json`. Needs `pip install xgboost scikit-learn yfinance pandas`.
