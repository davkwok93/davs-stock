"""Download daily prices for the mega-cap stocks used by the ML candle plan.

Prices are adjusted for splits and dividends. Output: data/mega_prices.csv.gz
"""
import pandas as pd
import yfinance as yf

START = "2021-01-01"
u = pd.read_csv("data/universe.csv")
tickers = u.loc[u.tier == "mega", "ticker"].tolist()
raw = yf.download(tickers, start=START, auto_adjust=True, progress=False, group_by="ticker", threads=4)
parts = []
for t in tickers:
    x = raw[t].dropna(subset=["Close"]).reset_index()
    x.insert(0, "ticker", t)
    parts.append(x)
d = pd.concat(parts)[["ticker", "Date", "Open", "High", "Low", "Close", "Volume"]]
d.columns = [c.lower() for c in d.columns]
d.round(4).to_csv("data/mega_prices.csv.gz", index=False)
