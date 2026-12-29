# ML candle: decisions so far

Planning notes that update `BACKTEST_PLAN.md`. Where the two differ, this file wins.
**Nothing runs until David says "let do this shit".** Do not ask for a go.

## Step 1: Data (done)
- 68 mega caps, daily open, high, low, close, volume, adjusted for splits and dividends.
- Jan 2022 to today, plus older prices from 2021 for the first look-backs.
- Saved in `data/mega_prices.csv.gz` (made by `scripts/get_mega_prices.py`), Jan 2021 to Dec 22, 2026.
  65 of the 68 have full history. SPCX (Jun 2026), SKHY (Jul 2026) and ANT (Nov 2026) are too new.
- 3 rows have an open or low that does not fit the day's range: SHEL 2021-05-05, SHEL 2023-01-24, TM 2026-12-22.
- **Learn Jan 2022 to Dec 2024 (753 days), Test Jan to Dec 2025 (250 days), 2026 saved for one final check.**
  2026 is now used up for the candle shapes (the CAN tab counts it). It is still unseen for the 27 boxes, XGBoost and
  CNN, except JNJ, AVGO, MU, BAC and NVS, whose 2026 boxes we have looked at.
  (David changed this from Learn to May 2025 / Test Jun to Dec 2025, because that test was too short.)

## Step 2: Three ways
1. David's rules (below)
2. XGBoost: small trees, 3 levels deep
3. Small 1D CNN on the last 20 raw candles

**Output card (each way):** expected change, chance it goes up, and comparison with the
68-stock average, for the next 5 and 20 trading days.
Signal: 20 days good + 5 days good or normal = Buy; 20 good + 5 bad = Buy, wait for a dip;
20 normal = No edge; 20 bad = Avoid / sell.

### Way 1: position + price + volume
| Part | Setting (for now) |
|---|---|
| Price | Best-fit slope of last 7 closes / their average. Up or down at 20 degrees, scale 1 day = 1%, so +/-0.364% a day |
| Volume | Best-fit slope of last 8 volumes / their average. Rising or falling at 10 degrees, scale 1 day = 10%, so +/-1.76% a day. A day at 2x or more the median of the 20 days before counts as that median |
| Low | Today's close in the bottom 30% of the last 60 closes' range |
| High | Today's close in the top 25% of the last 75 closes' range |
| Mid | Everything else, and any day that is both low and high |

Boxes (volume rising / flat / falling):
| | Rising | Flat | Falling |
|---|---|---|---|
| Low, price up | L1 Strong buy | L2 继续观察 | L3 谨慎 |
| Low, price flat | L4 Buy | L5 观察 | L6 等信号 |
| Low, price down | L7 先等止跌 | L8 观察 | L9 谨慎 |
| Mid, price up | M1 Strong buy | M2 继续观察 | M3 谨慎追高 |
| Mid, price flat | M4 设止损观察 | M5 观察 | M6 等放量 |
| Mid, price down | M7 先躲一下 | M8 偏谨慎 | M9 谨慎 |
| High, price up | H1 别追高 | H2 谨慎持有 | H3 不买 |
| High, price flat | H4 可卖出 | H5 卖出 | H6 减仓/卖出 |
| High, price down | H7 卖出 | H8 减仓 | H9 观望 |

Proposed groups for the test (not confirmed): Strong buy L1 M1, Buy L4, Stay away M7,
Sell H4 to H8, Wait the rest.

### Way 1: candle shapes, the first 8 (tested Dec 22, 2026, loose rules)
**Chosen first:**
- Up: morning star, three white soldiers, three inside up, three outside up
- Down: evening star, three black crows, three inside down, three outside down

Count every shape at any position. Only record whether the price was low, mid or high,
so the test can show if position matters. (David dropped the low-only / high-only filter.)

**Include everything (David): no shape is filtered out.** For each shape, record:
- Position on day 1: low, mid or high
- Size: move from day 1 open to day 3 close / average body of the 20 days before.
  Example: JNJ Jan 12-14 2026 = 12.73 / 1.35 = 9.4x
These are only recorded. The Learn data shows whether they matter. On JNJ alone, size of 3x or more
looked good in 2026 (5 of 6 up shapes rose) but not in 2022 to May 2025 (5 of 11).

**Number rules (Claude's guesses, used as they are; do not ask again):** average body = mean of |close - open| over the
20 days before the shape. Big = 1x or more, small = 0.5x or less.
- Morning star: big red; small, any color; big green closing above the middle of day 1's body. No gap needed
- Three white soldiers: 3 greens, each closing higher, none small, upper wick at most 30% of the day's range
- Three inside up: big red; green with its body inside day 1's body; green closing above day 1's open
- Three outside up: red; green whose body covers day 1's body; green closing above day 2's close
- The four down shapes are exact mirrors

### Way 1: candle shapes, the 26 (rules settled Dec 23, 2026)
The rules above were too loose. David chose
Thomas Bulkowski (thepatternsite.com) as the source, and the list is now the top 10 of his overall, reversal and
continuation rankings: 26 different shapes. Every shape also needs a rise or a fall before it.
- Tall, agreed: 1x the average body for shapes with 3 tall candles in a row (three white soldiers, three black crows,
  identical three crows); 1.5x for the other 13 shapes that use tall
- Small, agreed: at most 0.5x the average body
- Average body = mean of |close - open| over the 20 days before the shape
- Rise / fall before, agreed: best-fit slope of the 3 closes before the shape / their average. Rise above +0.364% a day,
  fall below -0.364%, flat in between (shape does not count). The 27 boxes keep their own 7 days
- Near, agreed: "closes near its high / low" = in the top / bottom 30% of that day's range (soldiers, crows, inverted
  hammer day 1); "opens near the last close" = within 0.25x the average body (identical three crows, deliberation)
- Same price, agreed: within 0.1x the average body (matching low: the two closes; bullish separating lines: the two opens)
- Doji, agreed: body at most 5% of that day's range (morning doji star, bearish doji star, bullish abandoned baby; the
  inverted hammer must not be one)
- Wicks, agreed: long = at least 2x that day's body; little or no = at most 10% of the day's range; no wicks = each at
  most 5% of the range; fairly short (bearish doji star) = both added up at most 1x day 1's body
- Downward price trend of days 2 to 4, agreed: day 4 closes below day 2 (mat hold, rising 3 methods); falling 3 methods
  is the mirror, day 4 closes above day 2
- All 26 shapes now have full rules. The 9 with more than 30 cases were tested Dec 23, 2026 (learn 2022-2024, test 2025,
  2026 not used, direction = the one Bulkowski measured). **None clearly beat the other stocks on the same days in both
  periods.** Our breakout percentages are close to his, but most of that is because the price already closes near that
  edge. Files: `scripts/candle_shape_9_test.py`, `data/candle_shapes_9_list.csv`, `data/candle_shapes_9_results.csv`
- Counts, 65 stocks, 2022-2025: rising window 1,687, falling window 1,217, bearish engulfing 1,013, last engulfing top 810,
  two black gapping 485, three outside up 378, matching low 62, bearish doji star 52, three white soldiers 38. The other
  17 have under 30 cases (4 have none), too few to test
- Not decided: whether the 26, or these 9, replace the old 8 in the plan

**Boxes and candle shapes stay separate (David).** They are not combined.

**Saved for later:**
- 3 candles, turning up: stick sandwich,
  unique three river bottom
- 3 candles, turning down: evening doji star, bearish abandoned baby, two crows,
  upside gap two crows, advance block
- 3 candles, either way: tri-star
- 3 candles, continuing: downside tasuki gap, gap three methods, side-by-side white lines
- 1 candle: big green, big red, hammer, hanging man, shooting star, doji, spinning top
- 2 candles: bullish engulfing

## CAN tab on the dashboard (live Dec 23, 2026)
- Dashboard button Vol | BB | CAN: which mega stocks made one of the 26 shapes on the latest day. `scripts/candle_today.py`,
  run at the end of the daily refresh, writes `data/candles.json`
- Hover (or tap) a shape name: drawing + one-line rule. Graph button with 1M / 3M / 6M / 1Y popup: UNH, COST and BAC only
  for now (`CHART_TICKERS`), with volume bars. History page has CAN too: every shape since 2022, what that stock did 5 / 20
  days later, and a filter for UP / up / down / DOWN
- Direction = the one Bulkowski found: big and bright = reversal, small and lighter = continuation
- The 5 and 20 day numbers use 2022 to now, so 2026 is no longer unseen for the shapes

## Charts (David's rule, applies to every graph)
- Always have a button to switch between "1 year in 1 line" and a bigger view (half a year per line)
- Fit the window with no sideways scroll, thin lines, and show the rule next to the shape

## Step 3: How to test
**System: input -> model -> output.** Candle shapes first, the 27 boxes later.

### Candle shapes (agreed)
1. Learn: find every shape on every stock. Check the price 5, 20 and 60 trading days after its last candle.
   For each shape: how often it went the way the shape says, and the average change. That is the prediction.
2. Test: do the same on the new dates. That is what really happened.
3. Compare predicted with real, for both numbers. No good/OK/bad labels. A gap near 0 means the prediction
   was accurate; the real result shows whether the shape is useful.

David gets: a list of every shape found (stock, date, shape, 5/20/60-day result) and a results page
(each shape, the average of all 8, and any normal day for comparison).

### Candle shape result (run Dec 22, 2026)
4,551 cases in 2022-2024 and 1,399 in 2025, on 65 stocks. **None of the 8 shapes clearly beat a normal day in both periods.**
All 8 together were right about half the time (2025: 52% / 50% / 53% after 5 / 20 / 60 days).
Closest: evening star and three inside down after 60 days. Those stocks did worse than the other stocks in both periods,
but most still rose, and the 2025 result could be luck. 2026 was not scanned.
Files: `scripts/candle_shape_test.py`, `data/candle_shapes_list.csv`, `data/candle_shapes_results.csv`.

### Still open
- The 27 boxes: how to test them
- How to score the 3 ways, signal cutoffs, what result would convince us
- Compare on 2025: price 7 vs 10 days; volume 8 days/10 degrees vs 10 days/15 degrees vs
  7 days/20 degrees vs simple average
- Whether the old data should correct the box labels

## Caution
Settings were picked by eye on JNJ, partly on 2026 dates, so Test is not fully unseen for JNJ.

## Shortcuts David uses
- `www` = flowchart link + the whole plan. `a5` / `a10` = at most 5 / 10 lines.
