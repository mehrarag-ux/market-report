# 📈 MarketLens — Daily Market Intelligence

Daily automated stock market report — verified numbers from real APIs, AI-written narrative, emailed at 07:00 SGT and viewable on a live dashboard.

---

## What the report shows

The site has two views. The site always opens at the top of **Home**. Bookmark the address ending in `/#dashboard` to open the dashboard directly.

**Dashboard** fits one screen with no scrolling: your money, what to do next, what to buy now and why, who is next in line, your stocks, the market, dates to watch, and a box to ask questions. On a phone it is split into tabs.

**Home** is one page you scroll through:

1. **How the picks were found.** A globe of every company we check. Scrolling removes the ones that fail each test, until the picks are left.
2. **AI's first choice.** The one pick the AI would look at first, and why.
3. **Today's picks.** Five stocks to hold for 12 months at most: why to buy, what could go wrong, and what $1,000 could become.
4. **The market today.** What moved, how nervous investors are, how many industries rose, and interest rates.
5. **Your stocks.** Each stock you follow is marked Consider selling, Watch or Keep, with the last 6 months next to it. Open one for the AI advice. Five metals (gold, silver, platinum, palladium, copper) get the same marks. They are never buy ideas.
6. **How past picks did.** Every buy call since December 24, 2026 against the S&P 500. Hidden until there is something to show.

Click any stock for its price history, news and numbers. The email holds the same picks, stocks and results in short form.

The round button at the top right changes light or dark, the background and the colour.

The shares you own stay in your browser (`localStorage`). They are never sent anywhere. The chat gets only the percent of your money in each stock.

## How it works

```
cron-job.org (06:00 SGT, Mon-Fri)
  -> GitHub Actions
     -> data.py      prices and analyst targets, the rules, the track record
     -> prompts.py   asks Gemini for short notes on the headlines
     -> main.py      renders the email and the dashboard data, then sends the email
     -> git push     Vercel updates the dashboard
```

Numbers and notes stay separate. The LLM never supplies a price, a ranking or a verdict. It can only explain an idea, or veto one with a reason to avoid it, such as a buyout. It reads only the headlines it is given, and a note with a figure that is not in them is dropped. Four Gemini models are tried in turn, then Claude, then the Gemini models once more after a minute. If all fail, the report still goes out with plain reasons.

### The rules (`data.py`)

| Rule | How it works |
|---|---|
| Buy ideas | Ranks about 170 large US stocks by price strength over 6 and 12 months, leaving out the last month. Keeps those above their 200-day average, within 15% of their 52-week high and not too volatile, with an analyst target at least 5% above the price. One per sector. |
| Sell below | 1.5 times the stock's normal monthly swing, between 8% and 20% under the price. It moves up with the price and never down. |
| Staying on the list | An idea stays until it falls below its sell price or fails a rule, so the list does not change every day. |
| Keep / Watch / Consider selling | Two tests: above its 200-day average, and ahead of the S&P 500 over six months. Both is Keep, one is Watch, none is Consider selling. |

`python test_rules.py` checks these rules without the network. `node test_money.mjs` checks the sums on the dashboard.

The logos in `frontend/logos/` come from `python logos.py` (needs `pillow`). Run it again after changing the list of companies.

### Data sources

- **Yahoo** (`yfinance`): prices and analyst data.
- **Finnhub**: headlines from the last 30 days.
- **Twelve Data** and **FRED**: used only for tickers Yahoo misses. If Yahoo blocks GitHub entirely, this backup takes about 25 minutes.

---

## Setup

### 1. Credentials

Add these to GitHub repo secrets and your local `.env`:

| Variable | Where to get it |
|---|---|
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey (free) |
| `FINNHUB_API_KEY` | https://finnhub.io (free) |
| `ANTHROPIC_API_KEY` | https://console.anthropic.com (optional, used only when Gemini fails) |
| `TWELVEDATA_API_KEY` | https://twelvedata.com (free — 800 req/day) |
| `FRED_API_KEY` | https://fred.stlouisfed.org/docs/api/api_key.html (free) |
| `GMAIL_ADDRESS` | Your Gmail address |
| `GMAIL_APP_PASSWORD` | Google Account → Security → App Passwords |

### 2. GitHub Actions Workflow (`.github/workflows/daily.yml`)

Triggered via `workflow_dispatch` (called by cron-job.org at 06:00 SGT Mon–Fri). Runs on `ubuntu-latest`, installs dependencies, executes `python main.py`, then commits any new reports back to the repo.

### 3. Deploy Dashboard to Vercel

1. Push repo to GitHub
2. Vercel → Add New Project → import repo
3. `vercel.json` routes `/reports/*` to `frontend/reports/`
4. Vercel → Settings → Environment Variables → add `GEMINI_API_KEY`, then redeploy. The chat (`api/ask.py`) needs it. The rest works without it
5. Dashboard live at `https://your-project.vercel.app`

Every time GitHub Actions runs and pushes new report files, Vercel auto-deploys.

### 4. Set up cron-job.org

Create a free job at https://cron-job.org to POST to your GitHub Actions workflow URL at 22:00 UTC (06:00 SGT) Monday–Friday.

---

## Run Locally

```bash
cd backend
pip install -r requirements.txt
cp env.example .env          # fill in your keys
python main.py --no-email    # build only, takes under a minute
python main.py               # build and email everyone in config.py
python serve.py              # the site and its chat on http://localhost:8060
```

## Changing the stocks

Edit `config.py`. `WATCHLIST` is the list you follow. `UNIVERSE` is where ideas come from. `METALS` is the list of metal funds, and `logos.py` draws their icons.

---

## Not Financial Advice

Auto-generated. Prices from public APIs. Commentary AI-generated. Do your own research.