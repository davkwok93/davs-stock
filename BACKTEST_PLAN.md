# Backtest plan: candle patterns on mega caps (train / validate / test)

Handoff for a new chat. Paste this file (or point the new chat at `BACKTEST_PLAN.md` in the
`davkwok93/davs-stock` repo) and say **go**.

## Goal
Find out whether a few candlestick patterns on mega-cap stocks predict what the price does next,
tested honestly: tune on old data, confirm once on data the rules never saw.

## Data to get
- **Stocks:** mega caps only (market cap ≥ $200B): the `mega` tier in `data/universe.csv` (68 tickers as of Dec 2026).
- **History:** 4+ years of **daily** bars, **Jan 2022 → today**. Download from Dec 2021 so the
  20-day averages are ready on the first Jan 2022 day.
- **Fields:** open, high, low, close, volume.
- **Source:** Yahoo via `yfinance` (`yf.download(..., group_by="ticker")`). Daily bars work from the
  cloud session. Errors about `fc.yahoo.com` / `guce.yahoo.com` (cookie/crumb) are harmless for
  `download`. Note: the dashboard's own `data/stock_data.csv` has **no high/low** and only ~14
  months, so it can't be used for this.
- Save the download somewhere durable (e.g. a CSV committed under `research/`), not only the
  scratchpad, which can be wiped.

## Split (by date, never shuffled)
| Chunk | Dates | Use |
|---|---|---|
| **Train** | Jan 2022 – May 2025 | find / build the patterns |
| **Validate** | Jun 2025 – Dec 2025 | compare settings and pick one |
| **Test** | Jan 2026 – now | check the chosen setting **once**; no changes after |

- A signal belongs to the chunk its **signal date** falls in.
- **No gap/embargo** between chunks (user's choice). Signals near a boundary may be scored with
  a few days from the next chunk; that's accepted.
- Same date cutoffs for all stocks.
- Every number used on a day must come from that day or earlier (20-day averages exclude the
  current day).

## Candle building blocks
- Body = |close − open|
- Upper wick = high − max(open, close)
- Lower wick = min(open, close) − low
- Range = high − low
- Normal range = average range of the **previous 20** trading days
- Wick vs avg = upper wick ÷ normal range

## Patterns to test
**1. Inverted hammer (user's latest rule):**
- upper wick ≥ **5×** body
- upper wick ≥ **60%** of range
- lower wick ≤ **10%** of range
- no size rule (wick vs avg shown for info only)
- Report separately: after a drop (prior 10 days < 0, the classic bounce setup) vs after a rise
  (shooting star). Report green vs red.
- Older variant for comparison: wick ≥ 2× body, ≥ 60% of range, lower ≤ 15%, wick ≥ 1.0× normal range.

**2. "Pattern A + green recovery"** (from the user's chart):
- a big red day in the prior 2–6 days: close < open, body ≥ 1.0× normal range, volume ≥ 1.2× its 20-day avg
- after it, at least 1 green candle, and the day before the spike closes above the red day's close
- spike day: opens ≥ +0.5% above the prior close (gap up), upper wick ≥ 1.0× normal range and
  ≥ 2× body, lower wick ≤ 25% of range

**3. "Version C":** prior 5 days down ≥ 3%, then a spike day like above (gap up ≥ +0.5%,
upper wick ≥ 1.0× normal range and ≥ 2× body, lower wick ≤ 25%).

## What to measure
- Forward return from the signal day's close at **+1, +5, +10, +20** trading days.
- Per chunk: number of signals, average, median, **% that went up**.
- Always next to a **baseline**: (a) any mega stock on any day, and (b) the same setup with any
  candle (e.g. any day after a ≥3% drop), so a rising market can't fool us.
- Validate: tune the numbers (e.g. 2×/3×/5× body, 1.0×/0.8× wick) and pick one per pattern.
- Test: run the picked setting once and report it as-is.

## Earlier findings (all stocks, Nov 2024 – Dec 2026, no split — for reference only)
- Version C: 20-day win rate 66% vs 56% for any post-drop day (161 cases).
- Pattern A + green: better than its baseline at 1–10 days (≈60% up), fades by 20 days (46%).
- These were found by looking at all the data, so they need the honest Test check above.

## How the user likes to work
- **Explain the rule in plain numbers and wait for "go" before running** anything big.
- "a5" / "a10" = answer in at most 5 / 10 lines.
- Plain, simple wording; tables with real numbers; no jargon without a short explanation.
- Dashboard code changes: commit and push to `main` without asking (GitHub Pages serves it).
