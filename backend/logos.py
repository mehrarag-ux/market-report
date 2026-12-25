"""
Company logos for the dashboard. Run it by hand after you add a stock to config.py:

  pip install pillow yfinance && python logos.py

Writes frontend/logos/<TICKER>.webp, wall.webp (all of them, small, in one file) and logos.json
(the order inside wall.webp, each company's main colour, and every name). A stock without a logo shows its ticker instead.
"""
import colorsys, io, json, os
from concurrent.futures import ThreadPoolExecutor

import requests
from PIL import Image, ImageDraw, ImageFont

from config import BASE_DIR, METALS, SECTOR_OF, WATCHLIST
from data import fundamentals_for

OUT, CELL, COLS = os.path.join(BASE_DIR, "..", "frontend", "logos"), 112, 14
URL = "https://static2.finnhub.io/file/publicdatany/finnhubimage/stock_logo/{}.png"


def fetch(t):
    r = requests.get(URL.format(t), timeout=30)
    if not r.ok:
        return t, None
    img  = Image.open(io.BytesIO(r.content)).convert("RGBA")
    flat = Image.new("RGBA", img.size, "white")
    flat.alpha_composite(img)
    return t, flat.convert("RGB")


# Funds have no logo of their own, so each metal gets its colour and its chemical symbol
METAL_ART = {"GLD": ("Au", "#d9a520"), "SLV": ("Ag", "#a3aab2"), "PPLT": ("Pt", "#74808d"), "PALL": ("Pd", "#a08f7c"), "CPER": ("Cu", "#b8683a")}


def metal_tile(symbol, colour):
    img = Image.new("RGB", (320, 320), colour)
    img.paste("white", mask=Image.linear_gradient("L").rotate(180).resize((320, 320)).point(lambda v: v // 4))
    ImageDraw.Draw(img).text((160, 160), symbol, fill="white", anchor="mm", font=ImageFont.truetype("Arial Bold", 150))
    return img


def main_colour(img):
    """The most common vivid colour, or None for a black and white logo."""
    seen = {}
    for n, c in img.resize((60, 60)).quantize(12).convert("RGB").getcolors():
        _, light, sat = colorsys.rgb_to_hls(*(v / 255 for v in c))
        if sat > 0.35 and 0.12 < light < 0.85:
            seen[c] = n
    return "#%02x%02x%02x" % max(seen, key=seen.get) if seen else None


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with ThreadPoolExecutor(8) as ex:
        got = {t: i for t, i in ex.map(fetch, sorted({*SECTOR_OF, *WATCHLIST, "AAPL", "PANW"})) if i}
    wall = Image.new("RGB", (COLS * CELL, -(-len(got) // COLS) * CELL), "white")
    for n, (t, img) in enumerate(got.items()):
        img.resize((320, 320), Image.LANCZOS).save(os.path.join(OUT, f"{t}.webp"), quality=82)
        wall.paste(img.resize((CELL, CELL), Image.LANCZOS), (n % COLS * CELL, n // COLS * CELL))
    for t, art in METAL_ART.items():
        metal_tile(*art).save(os.path.join(OUT, f"{t}.webp"), quality=82)
    todo = sorted({*SECTOR_OF, *WATCHLIST})
    with ThreadPoolExecutor(4) as ex:
        names = {**METALS, **{t: WATCHLIST.get(t) or f.get("name", t) for t, f in zip(todo, ex.map(fundamentals_for, todo))}}
    wall.save(os.path.join(OUT, "wall.webp"), quality=80)
    with open(os.path.join(OUT, "logos.json"), "w") as f:
        json.dump({"cell": CELL, "cols": COLS, "order": list(got), "colours": {**{t: main_colour(i) for t, i in got.items()}, **{t: c for t, (_, c) in METAL_ART.items()}}, "names": names}, f)
    print(len(got), "logos")
