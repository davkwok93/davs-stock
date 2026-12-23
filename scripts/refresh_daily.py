#!/usr/bin/env python3
"""DAILY job (run after US market close, or before the next open).

1. Read the >$10B universe (dashboard/data/universe.csv).
2. Pull the latest OHLCV from Yahoo (incremental: a short overlap window on
   normal runs, full backfill from WARMUP_START on the first run) and upsert
   the raw panel dashboard/data/stock_data.csv.
3. Recompute avg20 (trailing 20d, excl. today), per-day market cap, and the
   volume signal across the full per-ticker history.
4. Regenerate home.json (latest-day snapshot) and history.json (every signal
   event) fresh from the panel -- both are idempotent.

Per-day market cap = shares x close, where shares = current_cap / latest_close
(reuses the OHLCV already downloaded; no extra per-ticker API calls).
"""
import json
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import yfinance as yf

from common import (
    DATA, UNIVERSE_CSV, STOCK_CSV, HOME_JSON, HISTORY_JSON, BB_HISTORY_JSON,
    WARMUP_START, DISPLAY_START, AVG_WINDOW, SIG_WINDOW, VOL_MULT,
    tier_of, yahoo_url, add_avg20, add_bb, finalized_cutoff,
)

BATCH = 200
OVERLAP_DAYS = 30   # re-pull this many days on incremental runs, then dedupe


def load_universe():
    uni = pd.read_csv(UNIVERSE_CSV)
    cap_now = dict(zip(uni["ticker"], uni["market_cap"]))
    name = dict(zip(uni["ticker"], uni["name"]))
    tier = dict(zip(uni["ticker"], uni["tier"]))
    sector = dict(zip(uni["ticker"], uni.get("sector", "").fillna("") if "sector" in uni else []))
    industry = dict(zip(uni["ticker"], uni.get("industry", "").fillna("") if "industry" in uni else []))
    return uni["ticker"].astype(str).tolist(), cap_now, name, tier, sector, industry


def download_long(tickers, start, end):
    """Return a long DataFrame: ticker, date, open, close, volume."""
    frames = []
    for i in range(0, len(tickers), BATCH):
        chunk = tickers[i:i + BATCH]
        raw = yf.download(chunk, start=start, end=end, auto_adjust=True,
                          progress=False, group_by="ticker", threads=True)
        if raw is None or raw.empty:
            continue
        # normalise to a per-ticker long frame
        if isinstance(raw.columns, pd.MultiIndex):
            for t in chunk:
                if t not in raw.columns.get_level_values(0):
                    continue
                sub = raw[t][["Open", "Close", "Volume"]].dropna(how="all")
                if sub.empty:
                    continue
                sub = sub.reset_index().rename(columns={
                    "Date": "date", "Open": "open",
                    "Close": "close", "Volume": "volume"})
                sub["ticker"] = t
                frames.append(sub)
        else:  # single ticker came back flat
            sub = raw[["Open", "Close", "Volume"]].dropna(how="all")
            sub = sub.reset_index().rename(columns={
                "Date": "date", "Open": "open",
                "Close": "close", "Volume": "volume"})
            sub["ticker"] = chunk[0]
            frames.append(sub)
        print(f"  ...{min(i + BATCH, len(tickers))}/{len(tickers)} downloaded")
    if not frames:
        return pd.DataFrame(columns=["ticker", "date", "open", "close", "volume"])
    out = pd.concat(frames, ignore_index=True)
    out["date"] = pd.to_datetime(out["date"]).dt.strftime("%Y-%m-%d")
    return out[["ticker", "date", "open", "close", "volume"]]


def upsert_panel(tickers):
    """Merge fresh Yahoo data into stock_data.csv's raw OHLCV, return long df."""
    today = pd.Timestamp.today().normalize()
    end = (today + pd.Timedelta(days=1)).strftime("%Y-%m-%d")

    if STOCK_CSV.exists():
        old = pd.read_csv(STOCK_CSV, dtype={"ticker": str})
        old = old[["ticker", "date", "open", "close", "volume"]]
        last = pd.to_datetime(old["date"]).max()
        start = (last - pd.Timedelta(days=OVERLAP_DAYS)).strftime("%Y-%m-%d")
        print(f"Incremental pull from {start} (last panel date {last.date()})")
    else:
        old = pd.DataFrame(columns=["ticker", "date", "open", "close", "volume"])
        start = WARMUP_START
        print(f"First run: backfilling from {start}")

    fresh = download_long(tickers, start, end)
    # fresh values win, but a blank from Yahoo (e.g. a NaN close) never wipes a value we already had
    key = ["ticker", "date"]
    fresh = fresh.drop_duplicates(subset=key, keep="last").set_index(key)
    old = old.drop_duplicates(subset=key, keep="last").set_index(key)
    merged = fresh.combine_first(old).reset_index()
    merged = fill_missing_closes(merged, start, finalized_cutoff())
    merged = merged.sort_values(["ticker", "date"]).reset_index(drop=True)
    return merged[["ticker", "date", "open", "close", "volume"]]


def _one_ticker(t, start, end):
    """Per-ticker re-pull: daily bars first, then hourly bars rolled up to a day
    (a different Yahoo path) for any day whose daily close is still blank."""
    out = {}
    try:
        h = yf.Ticker(t).history(start=start, end=end, interval="1d", auto_adjust=True)
        for ts, r in h.iterrows():
            if pd.notna(r["Close"]):
                out[ts.strftime("%Y-%m-%d")] = (r["Open"], r["Close"])
    except Exception as e:
        print(f"  {t}: daily re-pull failed ({e})")
    try:
        h = yf.Ticker(t).history(start=start, end=end, interval="1h", auto_adjust=True)
        h = h.dropna(subset=["Close"])
        if not h.empty:
            day = h.index.strftime("%Y-%m-%d")
            for d, g in h.groupby(day):
                if d not in out:
                    out[d] = (g["Open"].iloc[0], g["Close"].iloc[-1])
    except Exception as e:
        print(f"  {t}: hourly re-pull failed ({e})")
    return t, out


def fill_missing_closes(merged, start, today):
    """Yahoo's bulk download sometimes returns a day with volume but blank prices
    (seen 2026-09-22). Re-pull just those tickers one at a time and fill the gaps."""
    gap = merged[(merged["close"].isna()) & (merged["volume"].notna())
                 & (merged["date"] >= start) & (merged["date"] < today)]
    if gap.empty:
        return merged
    tickers = sorted(gap["ticker"].unique())
    days = sorted(gap["date"].unique())
    print(f"Blank closes on {len(days)} day(s) {days[:5]} for {len(tickers)} tickers; re-pulling one by one")
    end = (pd.Timestamp(days[-1]) + pd.Timedelta(days=1)).strftime("%Y-%m-%d")
    with ThreadPoolExecutor(max_workers=8) as ex:
        got = dict(ex.map(lambda t: _one_ticker(t, days[0], end), tickers))
    filled = 0
    for i in gap.index:
        t, d = merged.at[i, "ticker"], merged.at[i, "date"]
        hit = got.get(t, {}).get(d)
        if hit is not None:
            if pd.isna(merged.at[i, "open"]):
                merged.at[i, "open"] = hit[0]
            merged.at[i, "close"] = hit[1]
            filled += 1
    print(f"  filled {filled}/{len(gap)} blank closes")
    return merged


def enrich(panel, cap_now):
    """Add avg20, per-day market_cap, and the signal flag per ticker."""
    parts = []
    for t, g in panel.groupby("ticker", sort=False):
        g = g.sort_values("date").copy()
        g["avg20"] = add_avg20(g["volume"])
        # shares implied by the current cap and the latest close we have
        latest_close = g["close"].dropna().iloc[-1] if g["close"].notna().any() else None
        cap = cap_now.get(t)
        if latest_close and latest_close > 0 and cap and cap > 0:
            shares = cap / latest_close
            g["market_cap"] = g["close"] * shares
        else:
            g["market_cap"] = pd.NA
        g["signal"] = (g["avg20"] > 0) & (g["volume"] >= VOL_MULT * g["avg20"])
        # Bollinger Bands + signed proximity gaps (transient; not saved to CSV).
        _mid, lower, upper = add_bb(g["close"])
        g["bb_lower"] = lower
        g["bb_upper"] = upper
        g["gap_low"] = (g["close"] - lower) / lower * 100.0    # <=0 => closed at/below lower
        g["gap_high"] = (upper - g["close"]) / upper * 100.0   # <=0 => closed at/above upper
        g["bb_low"] = g["gap_low"] <= 0
        g["bb_high"] = g["gap_high"] <= 0
        parts.append(g)
    return pd.concat(parts, ignore_index=True)


def save_panel(panel):
    cols = ["ticker", "date", "open", "close", "volume", "market_cap", "avg20"]
    out = panel[cols].copy()
    out.to_csv(STOCK_CSV, index=False)
    print(f"Saved {len(out)} rows -> {STOCK_CSV.name}")


def build_home(panel, name, tier, sector, industry):
    """Latest-COMPLETE-day snapshot per ticker (robust to partial/NaN-close pulls)."""
    disp = panel[panel["date"] >= DISPLAY_START].copy()
    # latest FINALIZED trading day: majority of tickers have a close, and its session is over (ET)
    today = finalized_cutoff()
    complete = disp.groupby("date")["close"].apply(lambda s: s.notna().mean() > 0.5)
    ok = [d for d in complete[complete].index if d < today]
    global_date = max(ok) if ok else disp["date"].max()
    # volume can be ahead of prices (Yahoo sometimes ships a day's volume with blank closes);
    # the Vol numbers only need volume, so they use the latest finalized day that HAS volume
    has_vol = disp.groupby("date")["volume"].apply(lambda s: s.notna().mean() > 0.5)
    vok = [d for d in has_vol[has_vol].index if d < today]
    vol_date = max(max(vok), global_date) if vok else global_date
    rows = []
    for t, g in disp.groupby("ticker", sort=False):
        g = g.sort_values("date")
        gc = g[(g["close"].notna()) & (g["date"] <= global_date)]
        if gc.empty:
            continue
        last = gc.iloc[-1]                       # last row WITH a real close (price / BB)
        gv = g[(g["volume"].notna()) & (g["date"] <= vol_date)]
        vrow = gv.iloc[-1] if not gv.empty else last   # last row WITH volume (Vol numbers)
        if pd.isna(vrow["avg20"]) or vrow["avg20"] <= 0:
            continue
        upto = g[g["date"] <= global_date]
        sig180 = int(g[g["date"] <= vrow["date"]]["signal"].tail(SIG_WINDOW).sum())
        bb_low180 = int(upto["bb_low"].tail(SIG_WINDOW).sum())
        bb_high180 = int(upto["bb_high"].tail(SIG_WINDOW).sum())
        rows.append({
            "ticker": t,
            "name": name.get(t, ""),
            "tier": tier.get(t, ""),
            "sector": sector.get(t, ""),
            "industry": industry.get(t, ""),
            "date": last["date"],
            "vol_date": vrow["date"],
            "price": None if pd.isna(last["close"]) else round(float(last["close"]), 2),
            "volume": None if pd.isna(vrow["volume"]) else int(vrow["volume"]),
            "avg20": None if pd.isna(vrow["avg20"]) else round(float(vrow["avg20"])),
            "vpct": round(float(vrow["volume"] / vrow["avg20"] - 1) * 100, 1),
            "market_cap": None if pd.isna(last["market_cap"]) else float(last["market_cap"]),
            "sig180": sig180,
            # Bollinger Bands: band levels, signed proximity gaps, flags, 180d counts
            "bb_lower": None if pd.isna(last["bb_lower"]) else round(float(last["bb_lower"]), 2),
            "bb_upper": None if pd.isna(last["bb_upper"]) else round(float(last["bb_upper"]), 2),
            "gap_low": None if pd.isna(last["gap_low"]) else round(float(last["gap_low"]), 1),
            "gap_high": None if pd.isna(last["gap_high"]) else round(float(last["gap_high"]), 1),
            "bb_low": bool(last["bb_low"]) if not pd.isna(last["bb_lower"]) else False,
            "bb_high": bool(last["bb_high"]) if not pd.isna(last["bb_upper"]) else False,
            "bb_low180": bb_low180,
            "bb_high180": bb_high180,
            "yahoo_url": yahoo_url(t),
        })
    payload = {"date": global_date, "vol_date": vol_date, "generated": pd.Timestamp.now().isoformat(timespec="seconds"),
               "rows": rows}
    HOME_JSON.write_text(json.dumps(payload, indent=None))
    print(f"home.json: {len(rows)} names, prices as of {global_date}, volume as of {vol_date}")


def build_history(panel, tier, sector, industry):
    """Every volume event >= +100% from DISPLAY_START onward (the +100-200%
    band plus the >=200% signals). The page filters by band."""
    events = []
    for t, g in panel.groupby("ticker", sort=False):
        g = g.sort_values("date").reset_index(drop=True)
        # true signals (>=200%) in the 180 trading days BEFORE each day
        before = g["signal"].rolling(SIG_WINDOW, min_periods=1).sum().shift(1)
        for i, r in g.iterrows():
            if r["date"] < DISPLAY_START or pd.isna(r["avg20"]) or r["avg20"] <= 0:
                continue
            vp = (r["volume"] / r["avg20"] - 1) * 100
            if vp < 100:
                continue
            events.append({
                "date": r["date"],
                "ticker": t,
                "tier": tier.get(t, ""),
                "sector": sector.get(t, ""),
                "industry": industry.get(t, ""),
                "avg20": round(float(r["avg20"])),
                "volume": None if pd.isna(r["volume"]) else int(r["volume"]),
                "vpct": round(float(vp), 1),
                "market_cap": None if pd.isna(r["market_cap"]) else float(r["market_cap"]),
                "sig180_before": int(0 if pd.isna(before.iloc[i]) else before.iloc[i]),
            })
    events.sort(key=lambda e: (e["date"], e["ticker"]), reverse=True)
    payload = {"generated": pd.Timestamp.now().isoformat(timespec="seconds"),
               "count": len(events), "rows": events}
    HISTORY_JSON.write_text(json.dumps(payload, indent=None))
    print(f"history.json: {len(events)} signal events")


BB_HIST_MAX_GAP = 5.0   # keep days within this % of a band (feeds the 0 / 2 / 5% chips)


def build_bb_history(panel, tier, sector, industry):
    """Every day from DISPLAY_START onward where the close finished within
    BB_HIST_MAX_GAP % of the lower or upper Bollinger Band (gap <= 0 = touched).

    Compact layout (this file is ~165k rows): per-ticker info lives once in
    "tickers", and each row is an array in the order given by "fields"."""
    p = panel[(panel["date"] >= DISPLAY_START) & panel["bb_lower"].notna()]
    parts = []
    for side, gap_col in (("low", "gap_low"), ("high", "gap_high")):
        s = p[p[gap_col] <= BB_HIST_MAX_GAP]
        parts.append(pd.DataFrame({
            "date": s["date"], "ticker": s["ticker"], "side": side,
            "price": s["close"].round(2), "bb_lower": s["bb_lower"].round(2),
            "bb_upper": s["bb_upper"].round(2), "pct": s[gap_col].round(1),
            "cap_m": (pd.to_numeric(s["market_cap"], errors="coerce") / 1e6).round(0),  # $M
        }))
    ev = pd.concat(parts).sort_values(["date", "ticker"], ascending=False)
    ev = ev.astype(object).where(ev.notna(), None)
    fields = ["date", "ticker", "side", "price", "bb_lower", "bb_upper", "pct", "cap_m"]
    rows = ev[fields].values.tolist()
    for r in rows:
        if r[7] is not None:
            r[7] = int(r[7])
    tickers = {t: [tier.get(t, ""), sector.get(t, ""), industry.get(t, "")]
               for t in ev["ticker"].unique()}
    payload = {"generated": pd.Timestamp.now().isoformat(timespec="seconds"),
               "count": len(rows), "max_gap": BB_HIST_MAX_GAP,
               "fields": fields, "tickers": tickers, "rows": rows}
    BB_HISTORY_JSON.write_text(json.dumps(payload, indent=None, separators=(",", ":")))
    print(f"bb_history.json: {len(rows)} band events (within {BB_HIST_MAX_GAP}%)")


def build_prices(panel):
    """Daily closes from DISPLAY_START -> prices.json (portfolio worth chart, per-day)."""
    p = panel.copy()
    p["date"] = pd.to_datetime(p["date"])
    wide = p.pivot_table(index="date", columns="ticker", values="close")
    daily = wide[wide.index >= DISPLAY_START]
    dates = [d.strftime("%Y-%m-%d") for d in daily.index]
    close = {}
    for t in daily.columns:
        col = daily[t]
        if col.notna().sum() == 0:
            continue
        close[t] = [None if pd.isna(v) else round(float(v), 2) for v in col.values]
    payload = {"generated": pd.Timestamp.now().isoformat(timespec="seconds"),
               "dates": dates, "close": close}
    (DATA / "prices.json").write_text(json.dumps(payload, indent=None))
    print(f"prices.json: {len(close)} tickers x {len(dates)} days")


def main():
    tickers, cap_now, name, tier, sector, industry = load_universe()
    print(f"Universe: {len(tickers)} tickers")
    panel = upsert_panel(tickers)
    panel = enrich(panel, cap_now)
    save_panel(panel)
    build_home(panel, name, tier, sector, industry)
    build_history(panel, tier, sector, industry)
    build_bb_history(panel, tier, sector, industry)
    build_prices(panel)
    try:                       # CAN tab; a problem here must never block the main data
        from candle_today import build_candles
        build_candles()
    except Exception as e:
        print(f"candles.json not updated: {e!r}")
    print("DONE.")


if __name__ == "__main__":
    main()
