"""Checks the rules on made-up prices. No network. Run: python test_rules.py"""
import numpy as np, pandas as pd
import data

days = pd.bdate_range("2025-01-01", periods=300)
wave = np.sin(np.arange(300)) * 0.004
line = lambda total, w=1: pd.Series(100 * np.cumprod(np.full(300, (1 + total) ** (1 / 300)) + wave * w), days)
px = pd.DataFrame({
    "SPY": line(0.10), "AVGO": line(0.80), "NVDA": line(-0.40), "TGT": line(0.60), "KO": line(0.50),
    "GILD": line(0.40), "COP": line(-0.20), "PANW": line(2.00, w=20),
})
data.WATCHLIST = {"AVGO": "a", "NVDA": "b", "SPCX": "new"}
targets = {"TGT": 0.9, "KO": 1.2}
data.fundamentals_for = lambda t: {"target": float(px[t].iloc[-1]) * targets.get(t, 1.3)} if t in px else {}
px["GLD"] = px["NVDA"]
px["SPCX"] = px["AVGO"].where(np.arange(300) > 200)

v = {r["ticker"]: r["verdict"] for r in data.review(px)}
assert v == {"AVGO": "KEEP", "NVDA": "DROP", "SPCX": "WATCH"}, v

ranked = data.rank_ideas(px)
assert "PANW" not in ranked and "COP" not in ranked, ranked            # too wild, falling
s = data.sieve(px, [{"ticker": "AVGO"}])
assert (s["AVGO"], s["TGT"], s["PANW"], s["COP"]) == (3, 2, 1, 0), s     # idea, passed both, too wild, falling
got = [i["ticker"] for i in data.pick_ideas(px, [], "2026-01-01")]
assert got == ["AVGO", "KO", "GILD"], got                             # TGT: price above analysts' target

now  = px["GILD"].iloc[-1]
kept = data.pick_ideas(px, [{"ticker": "GILD", "since": "2025-12-01", "entry": 1, "exit": now * 0.95}], "2026-01-01")
g    = next(i for i in kept if i["ticker"] == "GILD")
assert g["since"] == "2025-12-01" and g["exit"] == now * 0.95          # the exit price never moves down
gone = data.pick_ideas(px[["SPY", "AVGO"]], [{"ticker": "AVGO", "since": "x", "entry": 1, "exit": 1e9}], "2026-01-01")
assert gone == []                                                      # fell below its exit price

r = data.track_record(px, {"TGT": days[100].date().isoformat(), "ZZZ": "2025-05-01"})
assert len(r) == 1 and r[0]["ret"] > r[0]["spy"]

import main
news = [{"about": "TGT", "headline": "Target sales rise 5.6%", "summary": "", "url": "https://a"},
        {"about": "KO", "headline": "Coke sales rise 9%", "summary": "", "url": "https://b"}]
facts = {"indices": {}, "stocks": [], "ideas": [{"ticker": "TGT", "pe": 17}, {"ticker": "KO"}]}
many = data.everyone(px)
assert many["AVGO"]["verdict"] == "KEEP" and many["NVDA"]["verdict"] == "DROP" and many["TGT"]["price"] > 0
assert many["GLD"]["name"] == "Gold" and many["GLD"]["sector"] == "Metals" and many["GLD"]["verdict"] == "DROP"
assert not any(i["ticker"] == "GLD" for i in data.pick_ideas(px, [], "2026-01-01"))   # a metal is never a buy idea
n = main.check_notes({"why": "Up 3%.", "ideas": {
    "TGT": {"why": "Sales rose 5.6%.", "risk": "Costs 17 times profit.", "source": 0},
    "KO":  {"why": "Sales rose 5.6%.", "risk": "Sugar.", "source": 0}}}, news, facts)
assert n["why"] == "" and n["ideas"]["TGT"] == {"does": "", "why": "Sales rose 5.6%.", "risk": "Costs 17 times profit.", "skip": False, "source": "https://a"}
assert n["ideas"]["KO"]["why"] == "" and n["ideas"]["KO"]["source"] == ""   # that figure is Target's
print("rules ok")
