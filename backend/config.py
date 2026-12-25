"""
Static configuration only. No logic, no fetching.
NOTE: INDICES use ETF proxies (SPY/QQQ) because the backup source, the Twelve Data
free tier, does not support raw index symbols (^GSPC, ^NDX).
"""

import os

BASE_DIR    = os.path.dirname(__file__)
LOG_DIR     = os.path.join(BASE_DIR, "logs")
REPORTS_DIR = os.path.join(BASE_DIR, "..", "frontend", "reports")

CONFIG = {
    "to_emails": [
        "mehrarag@gmail.com",
        "pranav2vis@gmail.com",
        "khyatibgupta234@gmail.com",
        "bharatdgupta@gmail.com",
        "mmohnot@gmail.com",
    ],
    "from_name":    "Daily Market Report",
    # Tried in this order. Each Gemini model has its own free quota. Claude is the last resort.
    "gemini_models": ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
    "claude_model": "claude-sonnet-4-6",
    "max_tokens":   8000,
}

INDICES = {
    "SPY":  "S&P 500 (SPY)",
    "QQQ":  "Nasdaq 100 (QQQ)",
    "^VIX": "VIX",
}
TNX = "^TNX"

# The stocks you follow. Every report marks each one Keep, Watch or Drop.
WATCHLIST = {
    "SPCX":  "SpaceX",
    "NVDA":  "Nvidia",
    "MU":    "Micron",
    "AMD":   "AMD",
    "AVGO":  "Broadcom",
    "INTC":  "Intel",
    "SWKS":  "Skyworks",
    "GFS":   "GlobalFoundries",
    "ANET":  "Arista Networks",
    "GOOGL": "Alphabet",
    "MSFT":  "Microsoft",
    "IBM":   "IBM",
    "C":     "Citigroup",
    "WQTM":  "Quantum ETF",
}

# Funds that follow one metal each. They trade like stocks, so the same prices and the same Keep, Watch or Drop rule work.
METALS = {
    "GLD":  "Gold",
    "SLV":  "Silver",
    "PPLT": "Platinum",
    "PALL": "Palladium",
    "CPER": "Copper",
}

# Buy ideas come from this list: large, heavily traded US stocks. At most one idea per group.
UNIVERSE = {
    "Chips":     "NVDA AVGO AMD MU INTC QCOM TXN AMAT LRCX KLAC ADI MRVL ARM ASML TSM NXPI MCHP MPWR TER ON SWKS GFS",
    "Software":  "MSFT ORCL CRM ADBE NOW PLTR PANW CRWD FTNT ZS SNPS CDNS INTU IBM ACN DDOG SNOW APP SHOP",
    "Hardware":  "AAPL ANET CSCO DELL HPE WDC STX SNDK GLW APH CIEN COHR LITE VRT",
    "Internet":  "GOOGL META AMZN NFLX DIS CMCSA UBER DASH ABNB BKNG MELI TMUS VZ T",
    "Health":    "LLY JNJ MRK ABBV PFE AMGN GILD VRTX REGN BMY ISRG TMO ABT DHR SYK BSX MDT UNH CVS CI ELV",
    "Finance":   "JPM BAC WFC C GS MS SCHW BLK AXP V MA COF PGR CB SPGI BX KKR HOOD COIN BRK-B",
    "Energy":    "XOM CVX COP SLB EOG WMB KMI",
    "Power":     "GEV ETN PWR CEG VST NRG NEE SO DUK",
    "Industry":  "CAT DE GE RTX LMT NOC GD BA HON UNP UPS FDX MMM EMR PH TT CMI URI WM AXON RKLB SPCX",
    "Consumer":  "WMT COST HD LOW TGT TJX NKE SBUX MCD CMG MAR TSLA PG KO PEP PM MO MDLZ CL MNST",
    "Materials": "LIN SHW FCX NEM NUE",
}
SECTOR_OF = {t: s for s, ts in UNIVERSE.items() for t in ts.split()}

# How an idea is picked. See rank_ideas() in data.py.
IDEAS = {
    "show":       5,
    "next":       5,     # how many more to show as next in line
    "max_vol":    0.70,  # skip stocks that swing more than 70% a year
    "near_high":  0.85,  # price at least 85% of its 52-week high
    "min_upside": 5,     # average analyst target at least 5% above the price
}

SECTOR_ETFS = {
    "XLK":  "Technology",
    "XLF":  "Financials",
    "XLE":  "Energy",
    "XLV":  "Health Care",
    "XLY":  "Consumer Disc",
    "XLP":  "Consumer Staples",
    "XLI":  "Industrials",
    "XLB":  "Materials",
    "XLU":  "Utilities",
    "XLRE": "Real Estate",
    "XLC":  "Communications",
}


def core_tickers():
    """What every report needs, whatever the ideas are."""
    return sorted({*INDICES, TNX, *WATCHLIST, *METALS, *SECTOR_ETFS})
