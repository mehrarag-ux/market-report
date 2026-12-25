"""
The trust layer. Every number in the report comes from here, never from the LLM.
  - Prices       : Yahoo in one go. Twelve Data and FRED fill in whatever Yahoo misses.
  - Analyst data : Yahoo.
  - Headlines    : Finnhub. They are the only news the LLM sees.

Optional env vars, used only when Yahoo misses something:
  TWELVEDATA_API_KEY  - free at https://twelvedata.com
  FRED_API_KEY        - free at https://fred.stlouisfed.org/docs/api/api_key.html

Needed for the notes:
  FINNHUB_API_KEY     - free at https://finnhub.io
"""

import datetime, glob, json, logging, os, re, time
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
import requests

from config import (
    INDICES, TNX, WATCHLIST, METALS, SECTOR_OF, IDEAS,
    SECTOR_ETFS, REPORTS_DIR, core_tickers,
)

log        = logging.getLogger(__name__)
MKT        = "SPY"
CACHE_FILE = os.path.join(REPORTS_DIR, "closes_cache.pkl")
TD_BASE    = "https://api.twelvedata.com"

FRED_MAP = {
    "^VIX": "VIXCLS",
    "^TNX": "DGS10",
}

_SESSION = requests.Session()
_SESSION.headers.update({"User-Agent": "Mozilla/5.0 (compatible; market-report/1.0)"})


def last_session() -> datetime.date:
    """The last US session that has closed. Uses the closing bell, so it is right in any timezone."""
    now = pd.Timestamp.now(tz="UTC")
    try:
        import pandas_market_calendars as mcal
        s = mcal.get_calendar("NYSE").schedule(start_date=(now - pd.Timedelta(days=10)).date(), end_date=now.date())
        return s[s["market_close"] < now].index[-1].date()
    except Exception as e:
        log.warning(f"market calendar fallback ({e})")
        d = (now - pd.Timedelta(hours=21)).date()
        return d - datetime.timedelta(days=max(0, d.weekday() - 4))


# ---- Twelve Data batch fetch ----------------------------------------------
def _td_fetch_batch(symbols: list, start: datetime.date, end: datetime.date, td_key: str) -> dict:
    """
    Fetch daily closes in chunks of 8, free tier limit is 8 credits/minute.
    """
    CHUNK  = 8
    PAUSE  = 61
    frames = {}
    chunks = [symbols[i:i+CHUNK] for i in range(0, len(symbols), CHUNK)]

    for idx, chunk in enumerate(chunks):
        if idx > 0:
            log.info(f"TD rate-limit pause {PAUSE}s before chunk {idx+1}/{len(chunks)}")
            time.sleep(PAUSE)

        params = {
            "symbol":     ",".join(chunk),
            "interval":   "1day",
            "start_date": start.isoformat(),
            "end_date":   end.isoformat(),
            "outputsize": 365,
            "apikey":     td_key,
            "format":     "JSON",
        }
        try:
            r = _SESSION.get(f"{TD_BASE}/time_series", params=params, timeout=30)
            if r.status_code == 429:  # credits used up this minute; skipping would drop 8 stocks
                log.info(f"TD rate limited, retrying chunk {idx+1} in {PAUSE}s")
                time.sleep(PAUSE)
                r = _SESSION.get(f"{TD_BASE}/time_series", params=params, timeout=30)
            r.raise_for_status()
            j = r.json()
        except Exception as e:
            log.warning(f"TD chunk {idx+1} failed: {e}")
            continue

        if len(chunk) == 1:
            j = {chunk[0]: j}

        for sym, data in j.items():
            if isinstance(data, dict) and data.get("status") == "error":
                log.warning(f"TD error for {sym}: {data.get('message','')}")
                continue
            values = data.get("values") if isinstance(data, dict) else None
            if not values:
                log.warning(f"TD: no values for {sym}")
                continue
            try:
                s = (
                    pd.DataFrame(values)
                    .assign(datetime=lambda d: pd.to_datetime(d["datetime"]))
                    .set_index("datetime")["close"]
                    .astype(float)
                    .sort_index()
                    .rename(sym)
                )
                frames[sym] = s
            except Exception as e:
                log.warning(f"TD parse failed {sym}: {e}")

    return frames


# ---- FRED fetch -----------------------------------------------------------
def _fred_fetch(yahoo_sym: str, fred_id: str,
                start: datetime.date, end: datetime.date) -> pd.Series | None:
    api_key = os.getenv("FRED_API_KEY", "")
    url = (
        f"https://api.stlouisfed.org/fred/series/observations"
        f"?series_id={fred_id}"
        f"&observation_start={start.isoformat()}"
        f"&observation_end={end.isoformat()}"
        f"&file_type=json"
        + (f"&api_key={api_key}" if api_key else "")
    )
    for attempt in range(3):
        try:
            r = _SESSION.get(url, timeout=30)
            r.raise_for_status()
            obs = r.json().get("observations", [])
            if not obs:
                log.warning(f"FRED: no observations for {fred_id}")
                return None
            return (
                pd.DataFrame(obs)
                .replace(".", float("nan"))
                .assign(date=lambda d: pd.to_datetime(d["date"]))
                .set_index("date")["value"]
                .astype(float)
                .dropna()
                .sort_index()
                .rename(yahoo_sym)
            )
        except Exception as e:
            log.warning(f"FRED attempt {attempt+1} failed {yahoo_sym} ({fred_id}): {e}")
            if attempt < 2:
                time.sleep(10)
    return None


# ---- Main fetch: Yahoo first, backups for the gaps ---------------------------
def fetch_closes(tickers: list) -> pd.DataFrame:
    """Daily closes for a bit over a year, up to the last finished session."""
    import yfinance as yf
    end    = last_session()
    start  = end - datetime.timedelta(days=400)
    closes = pd.DataFrame()
    try:
        closes = yf.download(tickers, start=start, end=end + datetime.timedelta(days=1),
                             auto_adjust=False, progress=False)["Close"].dropna(axis=1, how="all")
        closes.index = pd.to_datetime(closes.index).tz_localize(None)
    except Exception as e:
        log.warning(f"Yahoo failed: {e}")

    fresh  = {c for c in closes if closes[c].last_valid_index().date() >= end}
    gaps   = [t for t in tickers if t not in fresh]  # all of them, if Yahoo blocks the runner: about 25 minutes
    frames = {}
    if gaps:
        log.warning(f"Yahoo has no fresh price for {len(gaps)} tickers ({gaps[:8]}), using backups")
        # Twelve Data leaves out the end date itself, so ask for one more day
        frames = _td_fetch_batch([t for t in gaps if t not in FRED_MAP], start, end + datetime.timedelta(days=1),
                                 os.getenv("TWELVEDATA_API_KEY", ""))
        for t in set(gaps) & set(FRED_MAP):
            s = _fred_fetch(t, FRED_MAP[t], start, end)
            if s is not None:
                frames[t] = s
        closes = pd.concat([closes.drop(columns=[t for t in frames if t in closes]), pd.DataFrame(frames)], axis=1).sort_index()
    closes = closes.loc[:pd.Timestamp(end)]

    if MKT in closes:
        closes.to_pickle(CACHE_FILE)
        log.info(f"Fetched {closes.shape[1]}/{len(tickers)} tickers x {closes.shape[0]} days")
        return closes
    if os.path.exists(CACHE_FILE):
        log.warning("No fresh prices, using the last saved ones")
        return pd.read_pickle(CACHE_FILE)
    raise RuntimeError("No prices and no saved copy")


# ---- Numbers for one stock ---------------------------------------------------
def _pct(now, then):
    return None if then is None or pd.isna(then) or not then else round(float(now / then - 1) * 100, 2)


def metrics_for(series: pd.Series) -> dict:
    s = series.dropna()
    if len(s) < 2:
        return {}
    ago  = lambda n: s.iloc[-(n + 1)] if len(s) > n else None
    year = s.iloc[-252:]
    last = float(s.iloc[-1])
    return {
        "price": round(last, 2),
        "day":   _pct(last, ago(1)),
        "m1":    _pct(last, ago(21)),
        "m6":    _pct(last, ago(126)),
        "y1":    _pct(last, ago(252)),
        "hi52":  round(float(year.max()), 2),
        "lo52":  round(float(year.min()), 2),
        "vs200": _pct(last, s.iloc[-200:].mean()) if len(s) >= 200 else None,
    }


_NAME = re.compile(r"\s-\sNew York.*|[,\s]+(\(?The\)?|Inc|Incor\w*|Corp|Corpor\w*|Company|Companies|Comp|Co|plc|Ltd|LLC|Limited|N\.V|Holdings?|Class [A-C]|"
                   r"Common St\w*|New|US|\(Hold\w*|Manufactur\w*|Group|Global|Financial)\b\.?(?=\W|$)|^The\s", re.I)


def tidy_name(name: str) -> str:
    """'Eli Lilly and Company' becomes 'Eli Lilly'."""
    return re.sub(r"(\s+and|[\s,.&()]+)+$", "", _NAME.sub("", name)) or name


def fundamentals_for(sym: str) -> dict:
    """Analyst target, forward P/E and next earnings. Empty when Yahoo refuses."""
    import yfinance as yf
    try:
        i = yf.Ticker(sym).info
    except Exception as e:
        log.warning(f"fundamentals failed {sym}: {e}")
        return {}
    ts   = i.get("earningsTimestampStart") or i.get("earningsTimestamp")
    when = datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).date() if ts else None
    return {
        "name":     tidy_name(i.get("shortName") or sym),
        "target":   i.get("targetMeanPrice"),
        "analysts": i.get("numberOfAnalystOpinions"),
        "pe":       round(i["forwardPE"], 1) if (i.get("forwardPE") or 0) > 0 else None,
        "earnings": when.isoformat() if when and when >= datetime.date.today() else None,
        "earnings_estimated": bool(i.get("isEarningsDateEstimate")),
    }


# ---- Buy ideas -----------------------------------------------------------------
def price_tests(closes: pd.DataFrame):
    """Prices with a full year of history, and who passes each test: above its 200-day average, then near its high and steady."""
    px     = closes[[t for t in SECTOR_OF if t in closes]].ffill(limit=3)
    px     = px.loc[:, px.iloc[-253:].notna().all()]
    now    = px.iloc[-1]
    rising = now > px.iloc[-200:].mean()
    strong = (now >= IDEAS["near_high"] * px.iloc[-252:].max()) & (px.pct_change().iloc[-126:].std() * 252 ** 0.5 < IDEAS["max_vol"])
    return px, rising, strong


def sieve(closes: pd.DataFrame, ideas: list) -> dict:
    """How far each company got, for the dashboard: 0 not rising, 1 not near its high or not steady, 2 passed both, 3 is an idea."""
    _, rising, strong = price_tests(closes)
    picked = {i["ticker"] for i in ideas}
    return {t: 3 if t in picked else int(rising.get(t, False)) + int(rising.get(t, False) and strong.get(t, False))
            for t in SECTOR_OF}


def rank_ideas(closes: pd.DataFrame) -> list:
    """
    Strongest first. Price strength over 6 and 12 months, leaving out the last month, is the
    best documented signal for holding a stock 3 to 12 months. Filters: above the 200-day
    average, near the 52-week high, and not wildly volatile.
    """
    px, rising, strong = price_tests(closes)
    if len(px) < 253 or px.empty:
        return []
    month = px.iloc[-22]
    score = (month / px.iloc[-127]).rank(pct=True) + (month / px.iloc[-253]).rank(pct=True)
    return list(score[rising & strong].sort_values(ascending=False).index)


def exit_price(series: pd.Series) -> float:
    """Sell below this: a fall 1.5 times the stock's normal monthly swing, between 8% and 20%."""
    s    = series.dropna()
    fall = 1.5 * s.pct_change().iloc[-126:].std() * 21 ** 0.5
    return round(float(s.iloc[-1]) * (1 - min(max(fall, 0.08), 0.20)), 2)


def upside(price, target):
    return round((target / price - 1) * 100, 1) if price and target else None


def pick_ideas(closes: pd.DataFrame, previous: list, session: str, skip=()) -> list:
    """The ideas, then the next in line. Yesterday's ideas stay until they break a rule, so the list does not churn."""
    last   = lambda t: closes[t].dropna().iloc[-1] if t in closes else 0
    old    = {i["ticker"]: i for i in previous if last(i["ticker"]) >= i["exit"]}
    broke  = {i["ticker"] for i in previous} - set(old)
    ranked = [t for t in rank_ideas(closes) if t not in skip and t not in broke]
    stay   = [t for t in ranked[: len(ranked) // 2 + 1] if t in old]
    ideas, sectors = [], set()
    for t in stay + [t for t in ranked if t not in stay]:
        if SECTOR_OF[t] in sectors:
            continue
        m, f = metrics_for(closes[t]), fundamentals_for(t)
        up   = upside(m["price"], f.get("target"))
        if up is not None and up < (0 if t in old else IDEAS["min_upside"]):
            continue
        was = old.get(t, {})
        sectors.add(SECTOR_OF[t])
        ideas.append({
            "ticker": t, "name": f.get("name", t), "sector": SECTOR_OF[t], **m, **f, "upside": up,
            "since": was.get("since", session), "entry": was.get("entry", m["price"]),
            "exit": max(was.get("exit", 0), exit_price(closes[t])),
        })
        if len(ideas) == IDEAS["show"] + IDEAS["next"]:
            break
    return ideas


# ---- Review of the stocks you follow -------------------------------------------
def verdict(m: dict, mkt: float) -> str:
    """Two tests: is it above its 200-day average, and did it beat the S&P 500 over six months?"""
    if m["vs200"] is None or m["m6"] is None:
        return "WATCH"
    return ("DROP", "WATCH", "KEEP")[int(m["vs200"] > 0) + int(m["m6"] > mkt)]


def everyone(closes: pd.DataFrame) -> dict:
    """Every company and metal we check, in short, so the dashboard can value and judge any of them."""
    mkt = metrics_for(closes[MKT])["m6"]
    out = {}
    for t, sector in {**SECTOR_OF, **dict.fromkeys(METALS, "Metals")}.items():
        m = metrics_for(closes[t]) if t in closes else {}
        if m:
            out[t] = {"sector": sector, **({"name": METALS[t]} if t in METALS else {}), **{k: m[k] for k in ("price", "day", "m1", "m6", "y1")}, "verdict": verdict(m, mkt)}
    return out


def review(closes: pd.DataFrame) -> list:
    mkt  = metrics_for(closes[MKT])["m6"]
    syms = [t for t in WATCHLIST if t in closes]
    with ThreadPoolExecutor(4) as ex:
        fund = dict(zip(syms, ex.map(fundamentals_for, syms)))
    rows = []
    for t in syms:
        m = metrics_for(closes[t])
        rows.append({**fund[t], "ticker": t, "name": WATCHLIST[t], **m, "verdict": verdict(m, mkt),
                     "upside": upside(m["price"], fund[t].get("target"))})
    return rows


# ---- How past calls did ----------------------------------------------------------
def past_calls() -> dict:
    """First time each stock was called a buy: {ticker: date}. Reads the saved reports."""
    first = {}
    for path in sorted(glob.glob(os.path.join(REPORTS_DIR, "report_*.json"))):
        with open(path) as f:
            r = json.load(f)
        for i in r["ideas"]:
            first.setdefault(i["ticker"], r["session"])
    return first


def track_record(closes: pd.DataFrame, calls: dict) -> list:
    """Each call from the close on its day until now, next to the S&P 500 over the same days."""
    rows = []
    for t, day in calls.items():
        if t not in closes:
            continue
        both = closes[[t, MKT]].dropna()
        i    = both.index.searchsorted(pd.Timestamp(day), side="right") - 1
        if i < 0 or i == len(both) - 1:
            continue
        rows.append({"ticker": t, "date": both.index[i].date().isoformat(),
                     "ret": _pct(both[t].iloc[-1], both[t].iloc[i]), "spy": _pct(both[MKT].iloc[-1], both[MKT].iloc[i])})
    return sorted(rows, key=lambda r: r["ret"] - r["spy"], reverse=True)


# ---- Headlines for the LLM -------------------------------------------------------
_BIG = re.compile(r"earnings|revenue|sales|profit|guidance|outlook|forecast|raises|cuts|grade|FDA|approv|merger|"
                  r"acqui|buyout|takeover|probe|investigat|lawsuit|fraud|restat|tariff|\d%", re.I)


def headlines(data: dict) -> list:
    """Last 30 days for each idea and followed stock, and the session itself for the market. Weightiest first."""
    end   = datetime.date.fromisoformat(data["session"])
    names = {r["ticker"]: r["name"] for r in data["stocks"] + data["next"] + data["ideas"]}
    ideas = {i["ticker"] for i in data["ideas"]}

    def fetch(t):
        try:
            r = _SESSION.get("https://finnhub.io/api/v1/company-news", timeout=20,
                             headers={"X-Finnhub-Token": os.environ["FINNHUB_API_KEY"]},
                             params={"symbol": t, "to": datetime.date.today().isoformat(),
                                     "from": (end if t == MKT else end - datetime.timedelta(days=30)).isoformat()})
            r.raise_for_status()
            rows = r.json()
        except Exception as e:
            log.warning(f"no headlines for {t}: {type(e).__name__}")
            return []
        about = re.compile(r"S&P 500|Nasdaq|Dow|Wall Street|[Ss]tocks|Treasur" if t == MKT
                           else rf"\b({re.escape(t)}|{re.escape(names[t].split()[0])})\b")
        rows  = {a["headline"]: a for a in rows if about.search(a["headline"])}.values()
        rows  = sorted(rows, key=lambda a: (bool(_BIG.search(a["headline"])), a["datetime"]), reverse=True)
        return [{"about": "market" if t == MKT else t, "date": datetime.date.fromtimestamp(a["datetime"]).isoformat(),
                 "headline": a["headline"], "summary": a["summary"][:200], "url": a["url"]}
                for a in rows[:20 if t in ideas or t == MKT else 8]]

    with ThreadPoolExecutor(4) as ex:
        return [a for rows in ex.map(fetch, [MKT, *names]) for a in rows]


# ---- Early Warning ---------------------------------------------------------
def early_warning(closes: pd.DataFrame) -> dict:
    sig = []
    def add(name, status, meaning):
        sig.append({"name": name, "status": status, "meaning": meaning})

    vix = float(closes["^VIX"].dropna().iloc[-1]) if "^VIX" in closes else None
    if vix is not None:
        st = "GREEN" if vix < 20 else "AMBER" if vix <= 28 else "RED"
        add("VIX (fear gauge)", st,
            f"{vix:.1f} - {'calm' if st=='GREEN' else 'rising stress' if st=='AMBER' else 'high fear'}")

    secs = [c for c in SECTOR_ETFS if c in closes]
    ups  = sum(1 for c in secs if closes[c].dropna().iloc[-1] > closes[c].dropna().iloc[-2])
    if secs:
        ratio = ups / len(secs)
        st = "GREEN" if ratio >= 0.6 else "AMBER" if ratio >= 0.4 else "RED"
        add("Breadth (sectors up)", st,
            f"{ups}/{len(secs)} sectors green - "
            f"{'broad' if st=='GREEN' else 'mixed' if st=='AMBER' else 'narrow'}")

    sp = closes[MKT].dropna()
    if len(sp) >= 50:
        ma    = sp.tail(50).mean()
        above = (sp.iloc[-1] / ma - 1) * 100
        st    = "GREEN" if above <= 10 else "AMBER"
        add("S&P vs 50-day avg", st, f"{above:+.1f}% vs trend")

    if TNX in closes and not closes[TNX].dropna().empty:
        y  = float(closes[TNX].dropna().iloc[-1])
        st = "GREEN" if y < 4.5 else "AMBER" if y <= 5 else "RED"
        add("10Y Treasury yield", st, f"{y:.2f}%")

    bad     = sum(1 for s in sig if s["status"] in ("AMBER", "RED"))
    overall = "WARNING" if bad >= 3 else "CAUTION" if bad == 2 else "HEALTHY"
    return {"signals": sig, "overall": overall}


# ---- Price history for the dashboard charts ---------------------------------
def series_for_frontend(closes: pd.DataFrame, tickers) -> dict:
    """One row per US session (days SPY traded). Missing closes become null."""
    df = closes[closes[MKT].notna()].iloc[-260:]
    return {
        "dates":   [d.date().isoformat() for d in df.index],
        "sectors": SECTOR_ETFS,
        "closes":  {
            c: [None if pd.isna(v) else round(float(v), 2) for v in df[c]]
            for c in sorted(tickers) if c in df
        },
    }


# ---- Top-level builder ------------------------------------------------------
def previous_ideas(session: str) -> list:
    """Ideas from the newest report before this session."""
    for path in sorted(glob.glob(os.path.join(REPORTS_DIR, "report_*.json")), reverse=True):
        with open(path) as f:
            r = json.load(f)
        if r["date"] < session:
            return r.get("ideas", [])
    return []


def build_report_data(skip=()) -> dict:
    calls   = past_calls()
    closes  = fetch_closes(sorted({*core_tickers(), *SECTOR_OF, *calls}))
    session = closes[MKT].last_valid_index().date().isoformat()
    ranked  = pick_ideas(closes, previous_ideas(session), session, skip)
    ideas   = ranked[: IDEAS["show"]]
    shown   = {*core_tickers(), *calls, *(i["ticker"] for i in ranked)}
    return {
        "session": session,
        "indices": {name: metrics_for(closes[s]) for s, name in INDICES.items() if s in closes},
        "warning": early_warning(closes),
        "ideas":   ideas,
        "next":    ranked[IDEAS["show"]:],
        "everyone": everyone(closes),
        "sieve":   sieve(closes, ideas),
        "stocks":  review(closes),
        "record":  track_record(closes, calls),
        "series":  series_for_frontend(closes, shown),
    }
