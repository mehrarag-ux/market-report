"""
Orchestrator: data -> short LLM notes -> render HTML + JSON -> save and email.
Every number comes from data.py. The LLM only explains.

  python main.py              build the report and email it
  python main.py --no-email   build it only
"""

import os, sys, json, re, time, smtplib, logging, datetime
import html as html_lib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
import requests
from dotenv import load_dotenv

from config import CONFIG, REPORTS_DIR, LOG_DIR
from data import build_report_data, headlines
from prompts import CALLS, narrative_prompt

load_dotenv()
os.makedirs(LOG_DIR, exist_ok=True)
os.makedirs(REPORTS_DIR, exist_ok=True)
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(message)s",
    handlers=[
        logging.FileHandler(os.path.join(LOG_DIR, "market_report.log")),
        logging.StreamHandler(sys.stdout),
    ],
)
log = logging.getLogger(__name__)

# ---- Email look ------------------------------------------------------------
# Tables and inline styles only: Gmail and Outlook drop almost everything else.
INK, INK2, LINE = "#14202a", "#4d5b66", "#d9e0e4"
UP, DOWN         = "#0b7a4b", "#c03325"
FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"
SUB  = f'style="margin:0 0 14px;font-size:15px;line-height:1.5;color:{INK2}"'
TBL  = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse"'
CALL = {"KEEP": ("#d8efe2", "#075c37"), "WATCH": ("#fbe9c4", "#6f4600"), "DROP": ("#fae0db", "#98241a")}
FLAG = {"GREEN": ("Fine", UP), "AMBER": ("Watch", "#9a6200"), "RED": ("Warning", DOWN)}


def esc(v):
    return html_lib.escape(str(v if v is not None else ""), quote=False)


def span(v, plain=False):
    """Signed percent. plain: no colour, for the VIX, where up is not good news."""
    if v is None:
        return f'<span style="color:{INK2}">n/a</span>'
    sign = "+" if v > 0 else "\u2212" if v < 0 else ""
    return f'<span style="color:{INK if plain else UP if v >= 0 else DOWN};white-space:nowrap">{sign}{abs(v):.2f}%</span>'


def money(v):
    return f"{v:,.2f}" if isinstance(v, (int, float)) else esc(v or "n/a")


def section(title, body):
    return (f'<h2 style="margin:44px 0 12px;font-size:24px;line-height:1.2;letter-spacing:-.02em;'
            f'color:{INK}">{title}</h2>{body}')


def cell(html, align="left", size=15, pad="11px 0 11px 10px"):
    return (f'<td align="{align}" style="text-align:{align};padding:{pad};border-bottom:1px solid {LINE};'
            f'font-size:{size}px;line-height:1.35;color:{INK};vertical-align:top">{html}</td>')


def table(heads, rows):
    """First column left, the rest right."""
    side = lambda i: "left" if i == 0 else "right"
    th = "".join(
        f'<th align="{side(i)}" style="text-align:{side(i)};padding:0 0 8px {0 if i == 0 else 10}px;'
        f'border-bottom:1px solid {LINE};font-size:13px;font-weight:500;color:{INK2}">{h}</th>'
        for i, h in enumerate(heads))
    body = "".join(
        "<tr>" + "".join(cell(c, side(i), pad="11px 0" if i == 0 else "11px 0 11px 10px") for i, c in enumerate(r)) + "</tr>"
        for r in rows)
    return f"<table {TBL}><tr>{th}</tr>{body}</table>"


def small(t):
    return f'<br><span style="font-size:13px;color:{INK2}">{t}</span>'


def badge(verdict):
    bg, fg = CALL[verdict]
    return (f'<span style="display:inline-block;padding:3px 10px;border-radius:6px;background:{bg};'
            f'color:{fg};font-size:14px;font-weight:700">{CALLS[verdict]}</span>')


# ---- The LLM's part ----------------------------------------------------------
def ask_gemini(model, prompt):
    r = requests.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", timeout=200,
                      headers={"x-goog-api-key": os.environ["GEMINI_API_KEY"]},
                      json={"contents": [{"parts": [{"text": prompt}]}],
                            "generationConfig": {"responseMimeType": "application/json"}})
    r.raise_for_status()
    return "".join(p.get("text", "") for p in r.json()["candidates"][0]["content"]["parts"])


def ask_claude(model, prompt):
    import anthropic
    resp = anthropic.Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"]).messages.create(
        model=model, max_tokens=CONFIG["max_tokens"], messages=[{"role": "user", "content": prompt}])
    return "".join(b.text for b in resp.content if b.type == "text")


def check_notes(narr, news, data):
    """Drop any note with a figure that is not in that stock's own headlines or numbers. Source numbers become links."""
    nums = lambda t: set(re.findall(r"\d+(?:[.,]\d+)*", t))
    rows = {"market": data["indices"], **{r["ticker"]: r for r in data["stocks"] + data.get("next", []) + data["ideas"]}}
    def ok(t, about):
        row   = rows.get(about) or {}
        whole = " ".join(str(abs(round(v))) for v in row.values() if isinstance(v, (int, float)))
        given = json.dumps(row) + f" {whole} " + " ".join(a["headline"] + " " + a["summary"] for a in news if a["about"] == about)
        if isinstance(t, str) and nums(t) <= nums(given) | {"500"}:
            return t
        log.warning(f"Dropped a note on {about}, figure not in its headlines: {t}")
        return ""
    ideas = {}
    for t, n in (narr.get("ideas") or {}).items():
        s, why = n.get("source"), ok(n.get("why") or "", t)
        mine   = type(s) is int and 0 <= s < len(news) and news[s]["about"] == t
        ideas[t] = {"does": ok(n.get("does") or "", t), "why": why, "risk": ok(n.get("risk") or "", t), "skip": n.get("skip") is True,
                    "source": news[s]["url"] if why and mine else ""}
    first = narr.get("first") or {}
    pick  = first.get("ticker")
    return {"why": ok(narr.get("why") or "", "market"), "ideas": ideas,
            "first": {"ticker": pick, "why": ok(first.get("why") or "", pick)} if pick in ideas else {},
            "stocks": {t: {k: ok(v.get(k) or "", t) for k in ("advice", "news")} for t, v in (narr.get("stocks") or {}).items()}}


def get_narrative(data) -> dict:
    """Short notes from the first LLM that answers. The report still goes out without them."""
    news = headlines(data)
    if not news:
        log.error("No AI notes today: no headlines")
        return {}
    prompt = narrative_prompt(data, news)
    models = [(ask_gemini, m) for m in CONFIG["gemini_models"]] + [(ask_claude, CONFIG["claude_model"])]
    for ask, model in models + [(None, "")] + models[:-1]:
        if not ask:
            time.sleep(60)      # the free models are often busy for a minute, so try each once more
            continue
        try:
            raw  = ask(model, prompt)
            narr = check_notes(json.loads(raw[raw.index("{"): raw.rindex("}") + 1]), news, data)
            log.info(f"Notes by {model} from {len(news)} headlines")
            return narr
        except Exception as e:
            log.warning(f"{model} gave no notes: {str(e)[:200]}")
    log.error("No AI notes today: every model failed")
    return {}


def plain_reason(i):
    """Used when the LLM gave no reason."""
    return f"Up {i['m6']:.0f}% in six months and {i['y1']:.0f}% in a year, and still near its high."


def add_notes(data, narr):
    notes = narr.get("ideas") or {}
    news  = narr.get("stocks") or {}
    for i in data["ideas"] + data["next"]:
        n = notes.get(i["ticker"]) or {}
        i["why"], i["risk"], i["source"] = n.get("why") or plain_reason(i), n.get("risk") or "", n.get("source") or ""
        i["does"] = n.get("does") or ""
    for s in data["stocks"]:
        s.update(news.get(s["ticker"]) or {"advice": "", "news": ""})
    first = narr.get("first") or {}
    data["first"] = first if first.get("why") and any(i["ticker"] == first["ticker"] for i in data["ideas"]) else {}
    data["why"] = narr.get("why") or ""


def record_line(rows):
    """One sentence on how every past call did."""
    if not rows:
        return ""
    avg  = lambda k: sum(r[k] for r in rows) / len(rows)
    won  = sum(r["ret"] > r["spy"] for r in rows)
    sign = lambda v: f"{'+' if v > 0 else chr(8722) if v < 0 else ''}{abs(v):.1f}%"
    return (f"{won} of {len(rows)} past calls beat the S&P 500. "
            f"On average they returned {sign(avg('ret'))}, the index {sign(avg('spy'))}.")


# ---- Email -------------------------------------------------------------------
def verb(v):
    return "closed" if v is None else "rose" if v > 0 else "fell" if v < 0 else "held at"


def render_skyline(closes, days=60, height=84):
    """Three months of the S&P 500 as the ground line. Table cells, so it shows with images blocked."""
    ys = [c for c in closes if c is not None][-days:]
    if len(ys) < 2:
        return ""
    lo, top = min(ys), max(ys) - min(ys) or 1
    bars = "".join(
        f'<td valign="bottom" style="padding:0;vertical-align:bottom;font-size:0;line-height:0"><div style="height:{round(10 + (height - 10) * (y - lo) / top)}px;'
        f'background:{"#ffd23f" if i == len(ys) - 1 else "#ffffff"}"></div></td>'
        for i, y in enumerate(ys))
    return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;'
            f'table-layout:fixed"><tr height="{height}">{bars}</tr></table>')


def render_hero(data):
    """The block takes the colour of the session, like the dashboard's sky."""
    spy, qqq, vix = (next((m for n, m in data["indices"].items() if k in n), {}) for k in ("S&P", "Nasdaq", "VIX"))
    d    = spy.get("day")
    bg   = "#3d4a5c" if d is None or abs(d) < 0.1 else "#14573b" if d > 0 else "#8c2a16"
    pct  = lambda v: "n/a" if v is None else f"{abs(v):.2f}%"
    v    = vix.get("price")
    fear = "" if v is None else (
        f"<br>Fear index {'high' if v >= 28 else 'elevated' if v >= 20 else 'calm'} at {v:.1f}.")
    day  = datetime.date.fromisoformat(data["session"])
    sky  = render_skyline(data["series"]["closes"]["SPY"])
    ground = f'<tr><td bgcolor="{bg}" style="padding:0;background:{bg}">{sky}</td></tr>' if sky else ""
    return (
        f'<table {TBL}><tr><td bgcolor="{bg}" style="background:{bg};padding:30px 28px 28px;border-radius:14px 14px 0 0">'
        f'<p style="margin:0 0 10px;font-size:15px;color:#ffffff">{day.strftime("%A, %B")} {day.day}, {day.year}</p>'
        f'<h1 style="margin:0;font-size:30px;line-height:1.18;letter-spacing:-.025em;font-weight:600;color:#ffffff">'
        f'The S&amp;P 500 {verb(d)} {pct(d)} and the Nasdaq 100 {verb(qqq.get("day"))} '
        f'{pct(qqq.get("day"))}.{fear}</h1></td></tr>'
        f'{ground}</table>'
    )


def short_date(iso):
    d = datetime.date.fromisoformat(iso)
    return f"{d.strftime('%b')} {d.day}"


def render_idea(i):
    target = f", analysts' target {money(i['target'])} ({i['upside']:+.0f}%)".replace("(-", "(\u2212") if i.get("target") else ""
    report = f". Reports {'around ' if i.get('earnings_estimated') else ''}{short_date(i['earnings'])}" if i.get("earnings") else ""
    risk   = f'<br><span style="color:{INK2}">Risk: {esc(i["risk"])}</span>' if i["risk"] else ""
    return (
        f'<table {TBL}><tr><td style="padding:16px 0 6px;font-size:15px;color:{INK}">'
        f'<strong style="font-size:19px">{esc(i["ticker"])}</strong>&nbsp; <span style="color:{INK2}">{esc(i["name"])}</span></td>'
        f'<td align="right" style="text-align:right;padding:16px 0 6px;font-size:19px;color:{INK}"><strong>{money(i["price"])}</strong></td></tr>'
        f'<tr><td colspan="2" style="padding:0 0 16px;border-bottom:1px solid {LINE};font-size:16px;line-height:1.5;color:{INK}">'
        f'{esc(i["why"])}{risk}<br><strong>Sell below {money(i["exit"])}</strong>{esc(target)}{report}.</td></tr></table>')


def render_stocks(rows, head="Stock"):
    order = {"KEEP": 0, "WATCH": 1, "DROP": 2}
    rows  = sorted(rows, key=lambda r: (order[r["verdict"]], -(r["m6"] or 0)))
    return table([head, "Close", "Day", "6 months", ""],
                 [[f"<strong>{esc(r['ticker'])}</strong>" + (small(esc(r["name"])) if r["name"] != r["ticker"] else ""), money(r["price"]), span(r["day"]), span(r["m6"]), badge(r["verdict"])]
                  for r in rows])


def render_email(data):
    hot    = [s for s in data["warning"]["signals"] if s["status"] != "GREEN"]
    checks = ("Market warning signs: all clear." if not hot else "Market warning signs: " + "; ".join(
        f'{esc(s["name"])} <strong style="color:{FLAG[s["status"]][1]}">{esc(s["meaning"].split(" - ")[0])}</strong>' for s in hot) + ".")
    ideas  = "".join(map(render_idea, data["ideas"])) or f"<p {SUB}>No stock passes every test today.</p>"
    metals = [{"ticker": t, **m} for t, m in data["everyone"].items() if m["sector"] == "Metals"]
    parts  = [
        render_hero(data),
        f'<p style="margin:26px 0 8px;font-size:19px;line-height:1.45;color:{INK}">{esc(data["why"])}</p>' if data["why"] else "",
        f'<p style="margin:18px 0 0;font-size:15px;line-height:1.5;color:{INK2}">{checks}</p>',
        section("Buy ideas, 12 months at most", ideas),
        section("Your stocks", f'<p {SUB}>Keep: rising and ahead of the S&amp;P 500 over six months. Consider selling: neither.</p>' + render_stocks(data["stocks"])),
        section("Metals", f'<p {SUB}>Funds that follow the price of each metal. Same rule as your stocks.</p>' + render_stocks(metals, "Fund")) if metals else "",
        section("How past calls did", f'<p {SUB}>{esc(record_line(data["record"]))}</p>') if data["record"] else "",
        f'<p style="margin:44px 0 0;font-size:13px;line-height:1.5;color:{INK2}">Prices and analyst targets come from Yahoo. '
        f'Ideas are ranked by a fixed rule, and the notes are written by AI. This is not financial advice. You can lose money.</p>',
    ]
    return (
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Daily market report</title>'
        '<style>@media(max-width:560px){h1{font-size:25px!important}}</style></head>'
        f'<body style="margin:0;padding:0;background:#ffffff;{FONT}">'
        f'<table {TBL}><tr><td align="center" style="padding:16px 12px 48px">'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;text-align:left;{FONT}">'
        f'<tr><td>{"".join(parts)}</td></tr></table></td></tr></table></body></html>'
    )


# ---- Save and send -------------------------------------------------------------
def write_json(name, obj, **kw):
    with open(os.path.join(REPORTS_DIR, name), "w") as f:
        json.dump(obj, f, **kw)


def save_report(html, data):
    """The dashboard draws report_<date>.json and series.json. frontend/app.js owns the markup."""
    ds, now = data["session"], datetime.datetime.now(datetime.timezone.utc).isoformat()
    report  = {"date": ds, "generated": now, **{k: v for k, v in data.items() if k != "series"}}
    write_json("series.json", data["series"], separators=(",", ":"))
    for name in (f"report_{ds}", "latest"):
        write_json(f"{name}.json", report, indent=1)
        with open(os.path.join(REPORTS_DIR, f"{name}.html"), "w", encoding="utf-8") as f:
            f.write(html)
    try:
        with open(os.path.join(REPORTS_DIR, "index.json")) as f:
            idx = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        idx = []
    idx = [{"date": ds, "session": ds, "file": f"report_{ds}.html", "generated_at": now}] + [r for r in idx if r["date"] != ds]
    write_json("index.json", idx[:30], indent=2)
    log.info(f"Saved report for {ds}: {len(data['ideas'])} ideas, {len(data['stocks'])} stocks")


def generate_pdf(html, ds):
    try:
        from weasyprint import HTML, CSS
        p = os.path.join(REPORTS_DIR, f"report_{ds}.pdf")
        HTML(string=html).write_pdf(p, stylesheets=[CSS(string="@page{size:A4;margin:1.2cm}")])
        return p
    except Exception as e:
        log.warning(f"PDF skipped: {e}")
        return None


def send_email(html, session, pdf=None):
    u, pw = os.getenv("GMAIL_ADDRESS"), os.getenv("GMAIL_APP_PASSWORD")
    if not u or not pw:
        raise EnvironmentError("GMAIL creds missing")
    label = datetime.date.fromisoformat(session).strftime("%A, %B %d, %Y")
    msg   = MIMEMultipart("mixed")
    msg["Subject"] = f"Daily Market Report - {label}"
    msg["From"]    = f"{CONFIG['from_name']} <{u}>"
    msg["To"]      = ", ".join(CONFIG["to_emails"])
    alt = MIMEMultipart("alternative")
    alt.attach(MIMEText(f"Daily market report for {label}. View in HTML.", "plain"))
    alt.attach(MIMEText(html, "html"))
    msg.attach(alt)
    if pdf:
        from email.mime.application import MIMEApplication
        with open(pdf, "rb") as f:
            att = MIMEApplication(f.read(), _subtype="pdf")
        att.add_header("Content-Disposition", "attachment", filename=f"MarketReport_{session}.pdf")
        msg.attach(att)
    with smtplib.SMTP_SSL("smtp.gmail.com", 465) as s:
        s.login(u, pw)
        s.sendmail(u, CONFIG["to_emails"], msg.as_string())
    log.info(f"Email sent to {len(CONFIG['to_emails'])} recipients")


def main():
    log.info("Daily market report, starting")
    try:
        data = build_report_data()
        narr = get_narrative(data)
        skip = [t for t, n in (narr.get("ideas") or {}).items() if n.get("skip")]
        if skip:
            log.info(f"AI vetoed {skip}, picking replacements")
            data = build_report_data(skip)
        add_notes(data, narr)
        html = render_email(data)
        save_report(html, data)
        if "--no-email" not in sys.argv:
            send_email(html, data["session"], generate_pdf(html, data["session"]))
        log.info("Completed")
    except Exception as e:
        log.exception(f"Failed: {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()
