/* MarketLens. Plain ES module, no build step.
   Data: /reports/index.json (list), /reports/report_<date>.json (one report), /reports/series.json (a year of closes),
   /logos (made by backend/logos.py). */

import { Dash, Own, readOwn, quote } from './dashboard.js';
import { initTheme } from './theme.js';

export const FINNHUB_KEY = 'd80dkv9r01qq9ln3g0ugd80dkv9r01qq9ln3g0v0';
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.28,.11,.32,1)';

export const S = { index: [], series: null, date: null, view: null, logos: { order: [], colours: {} }, list: [] };

/* ---------- helpers ---------- */
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = v => { if (typeof v === 'number') return v; const m = String(v ?? '').replace(/,/g, '').match(/[-+]?\d*\.?\d+/); return m ? parseFloat(m[0]) : null; };
export const money = n => n == null ? '–' : '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dollars = n => '$' + Math.round(n).toLocaleString('en-US');
export const signed = (n, d = 0) => n == null ? '–' : (+n.toFixed(d) > 0 ? '+' : +n.toFixed(d) < 0 ? '−' : '') + Math.abs(n).toFixed(d) + '%';
export const tone = n => n == null || Math.abs(n) < .005 ? 'flat' : n > 0 ? 'up' : 'down';
export const day = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o);
const DAY = { month: 'long', day: 'numeric' };
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (v, a, b) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const word = n => WORDS[n] ?? String(n);
export const plural = (n, one, many = one + 's') => n === 1 ? one : many;
const getJSON = async u => { try { const r = await fetch(u, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch { return null; } };
export const hasLogo = t => t in S.logos.colours;
export const icon = (t, cls = '') => `<span class="ic ${cls}" data-ic="${esc(t)}" aria-hidden="true">${hasLogo(t) ? `<img src="/logos/${esc(t)}.webp" alt="" loading="lazy" decoding="async" onerror="this.outerHTML='<b>${esc(t)}</b>'">` : `<b>${esc(t)}</b>`}</span>`;

function tween(ms, step, done, ease = p => 1 - Math.pow(1 - p, 4)) {
  if (REDUCED.matches || ms === 0) { step(1); done?.(); return () => {}; }
  const t0 = performance.now(); let id;
  const f = t => { const p = clamp((t - t0) / ms, 0, 1); step(ease(p)); p < 1 ? id = requestAnimationFrame(f) : done?.(); };
  id = requestAnimationFrame(f);
  return () => cancelAnimationFrame(id);
}

/* ---------- segmented control ---------- */
function segmented(host, opts, value, onChange) {
  host.innerHTML = '<i></i>' + opts.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join('');
  const mark = v => {
    let on; $$('button', host).forEach(b => { const is = b.dataset.v == v; b.setAttribute('aria-pressed', is); if (is) on = b; });
    if (on) { const i = $('i', host); i.style.width = on.offsetWidth + 'px'; i.style.transform = `translateX(${on.offsetLeft}px)`; }
  };
  host.onclick = e => { const b = e.target.closest('button'); if (b) { mark(b.dataset.v); onChange(+b.dataset.v); } };
  mark(value); 
}

/* ---------- market data ---------- */
const closes = t => S.series?.closes[t];
const at = (t, i) => { const c = closes(t); if (!c) return null; for (let k = i; k >= Math.max(0, i - 3); k--) if (c[k] != null) return c[k]; return null; };
export const chg = (t, i, n = 1) => { const c = closes(t); if (!c || c[i] == null) return null; let k = i - 1, seen = 0; for (; k >= 0; k--) if (c[k] != null && ++seen === n) return (c[i] / c[k] - 1) * 100; return null; };
export const sessionOf = date => {
  const e = S.index.find(r => r.date === date), D = S.series?.dates;
  if (!D) return null;
  const i = e?.session ? D.indexOf(e.session) : -1;
  if (i >= 0) return i;
  let k = D.length - 1; while (k > 0 && D[k] >= date) k--; return k;
};
/* last session with a real trade; older than the report means the feed went quiet */
const lastTrade = (t, i) => { const c = closes(t); if (!c) return null; let k = i; while (k >= 0 && c[k] == null) k--; return k < 0 ? null : k; };
/* Trim to a window ending at session i, dropping gaps */
function slice(t, i, n) {
  const c = closes(t), out = { d: [], v: [] }; if (!c) return out;
  for (let k = Math.max(0, i - n); k <= i; k++) if (c[k] != null) { out.d.push(S.series.dates[k]); out.v.push(c[k]); }
  return out;
}

/* The AI's first choice goes to the front, and the numbers the page needs most get short names */
function normalise(r) {
  const g = k => Object.entries(r.indices).find(([n]) => n.includes(k))?.[1]?.day, top = r.first?.ticker;
  return { ...r, ideas: [...r.ideas].sort((a, b) => (b.ticker === top) - (a.ticker === top)), head: { spy: g('S&P'), qqq: g('Nasdaq') }, signals: r.warning.signals };
}
export const find = t => { const v = S.view, e = v?.everyone?.[t]; return v && ([...v.ideas, ...v.stocks, ...(v.next || [])].find(x => x.ticker === t) || (e && { ticker: t, name: S.logos.names?.[t], ...e })); };
export const nameOf = t => find(t)?.name || S.logos.names?.[t] || t;

/* ---------- scroll: one smoothed position drives every scrubbed animation ---------- */
const Scroll = {
  y: 0, jobs: [],
  init() { this.y = scrollY; addEventListener('scroll', () => this.wake(), { passive: true }); addEventListener('resize', () => { this.jobs.forEach(j => j.size?.()); this.wake(); }); },
  wake() { this.raf ??= requestAnimationFrame(() => this.tick()); },
  tick() {
    this.raf = null; if (Dash.on) return; const d = scrollY - this.y; this.y = REDUCED.matches || Math.abs(d) < .4 ? scrollY : this.y + d * .15;
    let more = this.y !== scrollY; for (const j of this.jobs) if (j.frame(this.y, scrollY - this.y)) more = true;
    if (more && !document.hidden) this.wake();
  },
};
document.addEventListener('visibilitychange', () => Scroll.wake());

/* ---------- the globe: every company we check. Scrolling removes the ones that fail a test ----------
   level: 0 is not rising, 1 is rising, 2 is also near its high and steady, 3 is a pick */
const GOLD = Math.PI * (3 - Math.sqrt(5));
const ball = n => Array.from({ length: n }, (_, k) => { const y = 1 - (k + .5) / n * 2, r = Math.sqrt(1 - y * y); return [Math.cos(k * GOLD) * r, y, Math.sin(k * GOLD) * r]; });
const CUTS = [[.35, .47], [.55, .65], [.73, .83]]; /* when level 0, 1 and 2 leave */
const Globe = {
  spin: 0, turn: 0, art: new Map(),
  async init() {
    this.c = $('#globe'); this.x = this.c.getContext('2d'); this.wall = new Image(); this.wall.src = '/logos/wall.webp'; await this.wall.decode().catch(() => {});
    this.size(); Scroll.jobs.push(this);
    let x0 = null; const pin = $('.pin');
    pin.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && !e.target.closest('a,button')) { x0 = e.clientX; pin.setPointerCapture(e.pointerId); pin.classList.add('drag'); } });
    pin.addEventListener('pointermove', e => { if (x0 == null) return; this.turn = (e.clientX - x0) * .0042; this.spin += this.turn; x0 = e.clientX; Scroll.wake(); });
    for (const k of ['pointerup', 'pointercancel']) pin.addEventListener(k, () => { x0 = null; pin.classList.remove('drag'); });
  },
  size() { const r = Math.min(devicePixelRatio || 1, 2), c = this.c; this.w = c.clientWidth; this.h = c.clientHeight; c.width = this.w * r; c.height = this.h * r; this.x.setTransform(r, 0, 0, r, 0, 0); this.x.imageSmoothingQuality = 'high'; const s = $('#top'); this.top = s.offsetTop; this.len = s.offsetHeight - this.h; const B = $$('.say').map(e => e.offsetTop + e.offsetHeight); this.b0 = B[0] || 0; this.b1 = Math.max(0, ...B.slice(1)); },
  /* one rounded tile per company, drawn once */
  tile(t, img, sx = 0, sy = 0, sw = img?.naturalWidth) {
    const n = img && sw > 200 ? 320 : 128, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.beginPath(); x.roundRect(1, 1, n - 2, n - 2, n * .235); x.save(); x.clip();
    if (img) x.drawImage(img, sx, sy, sw, sw, 0, 0, n, n); else { x.fillStyle = '#e8e8ed'; x.fillRect(0, 0, n, n); x.fillStyle = '#1d1d1f'; x.font = `600 ${n * .25}px -apple-system,system-ui,sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, n / 2, n / 2 + 2); }
    x.restore(); x.lineWidth = n / 90; x.strokeStyle = 'rgba(128,128,128,.3)'; x.stroke(); this.art.set(t, c);
  },
  load(v) {
    const L = S.logos, lv = v.sieve || Object.fromEntries(L.order.map(t => [t, 0])), picks = v.ideas.map(i => i.ticker);
    this.story = !!v.sieve && picks.length > 0; this.picks = picks;
    const names = Object.keys(lv); let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (const t of names) if (!this.art.has(t)) { const k = L.order.indexOf(t); k < 0 || !this.wall.naturalWidth ? this.tile(t) : this.tile(t, this.wall, k % L.cols * L.cell, Math.floor(k / L.cols) * L.cell, L.cell); }
    for (const t of picks) if (hasLogo(t)) { const i = new Image(); i.onload = () => { this.tile(t, i); Scroll.wake(); }; i.src = `/logos/${t}.webp`; }
    /* where each company sits on the ball while 173, then fewer, are left */
    const order = names.map(t => [rnd(), t]).sort((a, b) => a[0] - b[0]).map(p => p[1]), sets = [0, 1, 2].map(k => order.filter(t => lv[t] >= k)), pos = [new Map(sets[0].map((t, i) => [t, ball(sets[0].length)[i]]))];
    /* survivors move to the nearest free spot, so the ball closes its gaps without a scramble */
    for (const s of sets.slice(1)) { const left = new Set(s), was = pos.at(-1), m = new Map(); for (const b of ball(s.length)) { let best, d = 9; for (const t of left) { const a = was.get(t), e = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (e < d) d = e, best = t; } left.delete(best); m.set(best, b); } pos.push(m); }
    this.n = [...sets.map(s => s.length), picks.length];
    this.dots = order.map(t => ({ t, lv: lv[t], off: rnd(), at: pos.map(m => m.get(t)), k: picks.indexOf(t) }));
    this.size(); Scroll.wake();
  },
  frame(y) {
    if (!this.dots) return false; const p = this.story ? clamp((y - this.top) / this.len) : 0; Says.frame(this.story ? p : 0);
    if (y > this.top + this.len + this.h) return false;
    if (!REDUCED.matches) { this.spin += .0011 + this.turn * .9; this.turn *= .93; if (Math.abs(this.turn) < 1e-4) this.turn = 0; }
    const { x, w, h, n, b0, b1 } = this, small = w < 700, open = smooth(p, .025, .17), row = smooth(p, .83, .94), g1 = smooth(p, ...CUTS[0]), g2 = smooth(p, ...CUTS[1]);
    /* the ball always starts below the words, whatever the screen */
    const R0 = h > w ? w * .66 : Math.min(w * .4, h * .74), R1 = Math.min(w * (small ? .4 : .3), (h - b1) * .42), R = mix(R0, R1, open), cy = mix(b0 + R0 * 1.12 + 24, b1 + (h - b1) * .49, open), cx = w / 2, a = this.spin + p * 5.2, ca = Math.cos(a), sa = Math.sin(a), tilt = -.32, ct = Math.cos(tilt), st = Math.sin(tilt);
    const area = [n[0], n[1], n[2]].map(k => clamp(2.35 / Math.sqrt(k || 1), .17, .4)), side = mix(mix(area[0], area[1], g1), area[2], g2) * R;
    this.rowY = Math.max(h * .56, b1 + 90); const gap = small ? w / (n[3] + .35) : Math.min(196, (w - 80) / n[3]), big = small ? gap * .8 : Math.min(128, gap * .72), out = [];
    for (const d of this.dots) {
      const c = CUTS[d.lv], life = c ? 1 - smooth(p, c[0] + d.off * (c[1] - c[0]) * .62, c[0] + (.38 + d.off * .62) * (c[1] - c[0])) : 1; if (life <= .002) continue;
      let q = d.at[0]; if (d.at[1] && g1) q = q.map((v, i) => mix(v, d.at[1][i], g1)); if (d.at[2] && g2) q = q.map((v, i) => mix(v, d.at[2][i], g2));
      const l = Math.hypot(...q) || 1, X = q[0] / l, Y = q[1] / l, Z = q[2] / l, x1 = X * ca + Z * sa, z1 = Z * ca - X * sa, y2 = Y * ct - z1 * st, z2 = z1 * ct + Y * st, f = 1 / (1.5 - z2 * .32);
      let px = cx + x1 * R * f * 1.45, py = cy + y2 * R * f * 1.45, s = side * f * 1.35 * (.35 + .65 * life), al = (z2 < 0 ? mix(.3, .1, clamp(-z2 * 1.4)) : mix(.3, 1, clamp(z2 * 3.2))) * life;
      py += (1 - life) ** 2 * 150;
      if (d.k >= 0 && row) { const e = smooth(row, d.k * .06, .7 + d.k * .06); px = mix(px, cx + (d.k - (n[3] - 1) / 2) * gap, e); py = mix(py, this.rowY, e); s = mix(s, big, e); al = mix(al, 1, e); }
      out.push([z2 + (d.k >= 0 ? row * 3 : 0), px, py, s, al, d.t]);
    }
    out.sort((p, q) => p[0] - q[0]); x.clearRect(0, 0, w, h);
    for (const [, px, py, s, al, t] of out) { if (py - s > h) continue; x.globalAlpha = al; x.drawImage(this.art.get(t), px - s / 2, py - s / 2, s, s); } x.globalAlpha = 1;
    const F = $('#five'), on = this.story ? smooth(p, .92, .965) : 0; F.style.opacity = on; F.classList.toggle('on', on > .5);
    if (this.rowKey !== gap + '/' + h + this.picks) { this.rowKey = gap + '/' + h + this.picks; F.style.setProperty('--gap', gap + 'px'); F.style.setProperty('--big', big + 'px'); F.style.top = this.rowY - big / 2 + 'px'; }
    return !REDUCED.matches && y < this.top + this.len + this.h * .9;
  },
};

/* The sentence above the globe. Each one owns a stretch of the scroll */
const Says = {
  load(v) {
    const n = Globe.n, k = v.ideas.length, d = day(v.session, DAY);
    const title = k ? `${word(k)} ${plural(k, 'stock')} worth a look.` : 'Nothing to buy today.';
    const sub = k ? `Chosen from ${n[0]} of America’s largest companies, using prices from ${d}.` : `We checked ${n[0]} companies. None passed every test on ${d}.`;
    const T = [[title, `${sub}</p><p class="cta">${k ? '<a class="btn" href="#picks">See the picks</a>' : ''}<a class="more" href="#dashboard">Open the dashboard</a>`, 0, .035]];
    if (Globe.story) T.push(
      [`We start with ${n[0]}.`, 'The largest companies in America, from Apple to Walmart.', .18, .33],
      [`${n[1]} are going up.`, 'They cost more today than their average price since spring. The others drop out.', .38, .53],
      [`${n[2]} are strong and steady.`, 'They are within 15% of their highest price in a year, without wild jumps.', .58, .71],
      [`${word(k)} ${k === 1 ? 'is' : 'are'} left.`, 'The strongest in their industry, with room to grow. AI then reads the news on each one.', .77, 2]);
    this.t = T; $('#top').classList.toggle('short', !Globe.story);
    $('#says').innerHTML = T.map(([h, s], i) => `<div class="say">${i ? `<h2>${h}</h2>` : `<h1>${h}</h1>`}<p>${s}</p></div>`).join(''); this.el = $$('.say');
    $('#five').innerHTML = v.ideas.map(i => `<button type="button" data-t="${esc(i.ticker)}"><span>${esc(i.name)}</span></button>`).join('');
  },
  frame(p) {
    if (p === this.p) return; this.p = p;
    this.t.forEach(([, , a, b], i) => {
      const inn = i ? smooth(p, a - .035, a + .015) : 1, out = smooth(p, b - .015, b + .03), o = inn * (1 - out), e = this.el[i];
      e.style.opacity = o; e.style.visibility = o < .01 ? 'hidden' : 'visible'; e.style.transform = `translate3d(0,${((1 - inn) * 46 - out * 46).toFixed(1)}px,0) scale(${(1 - out * .04).toFixed(3)})`;
    });
  },
};

/* ---------- sections ---------- */
const head = (t, s = '') => `<header class="hd"><h2>${t}</h2>${s ? `<p>${s}</p>` : ''}</header>`;

/* words light up as you scroll past them */
const scrub = t => `<p class="scrub"><span class="sr">${esc(t)}</span><span aria-hidden="true">${esc(t).split(' ').map(w => `<i>${w}</i>`).join(' ')}</span></p>`;

function first(v) {
  const f = v.first, i = f?.ticker && find(f.ticker); if (!i) return '';
  return `<section class="first" id="first"><button type="button" class="pop" data-t="${esc(i.ticker)}" aria-label="Open ${esc(i.name)}">${icon(i.ticker, 'xl')}</button><h2>If you only look at one, look at ${esc(i.name)}.</h2>${scrub(f.why)}<p class="tiny">Chosen by AI from the five picks, using this month’s news.</p></section>`;
}

/* What $1,000 could turn into. Up is up, down is down, and both are to scale */
function plan(x) {
  if (!x.exit) return '';
  const dn = (x.exit / x.price - 1) * 100, up = x.upside > 0 ? x.upside : null;
  const span = Math.max(24, up ?? 0, -dn), H = p => Math.max(56, Math.abs(p) / span * 190);
  return `<div class="plan" style="--u:${up == null ? 0 : H(up)}px;--d:${H(dn)}px">
    <h4>If you put in $1,000</h4>
    <div class="bars">
      ${up == null ? '' : `<div class="pl u"><i></i><p><b>${dollars(1000 + up * 10)}</b> if the price reaches ${money(x.target)}, the average guess of ${x.analysts} analysts.</p></div>`}
      <div class="pl n"><i></i><p><b>$1,000</b> today, at ${money(x.price)} a share.</p></div>
      <div class="pl d"><i></i><p><b>${dollars(1000 + dn * 10)}</b> if it falls to ${money(x.exit)}. Sell there, so a small loss stays small.</p></div>
    </div></div>`;
}
function picks(v) {
  if (!v.ideas.length) return `<section id="picks">${head('No picks today.', 'No company passed every test. Waiting is fine too.')}</section>`;
  const cards = v.ideas.map(x => {
    const c = S.logos.colours[x.ticker] || '#86868b', top = v.first?.ticker === x.ticker;
    return `<article class="pick" style="--c:${c}"><div class="card"><div class="l">
      <div class="who">${icon(x.ticker, 'lg')}<div><h3>${esc(x.name)}</h3><p>${esc(x.does || '')}</p></div></div>
      ${top ? '<p class="badge">AI’s first choice</p>' : ''}
      <h4>Why buy it</h4><p>${esc(x.why)}</p>
      ${x.risk ? `<h4>What could go wrong</h4><p>${esc(x.risk)}</p>` : ''}
      <button type="button" class="more" data-t="${esc(x.ticker)}">More about ${esc(x.name)}</button></div>
      <div class="r">${plan(x) || `<div class="plan"><h4>Price that day</h4><p class="huge">${money(x.price)}</p></div>`}</div></div></article>`;
  }).join('');
  return `<section id="picks" class="gray">${head('Today’s picks.', 'Plan to hold each one for up to 12 months. Only use money you won’t need soon.')}<div class="deck">${cards}</div></section>`;
}

/* limits mirror early_warning() in backend/data.py */
function market(v, i) {
  const s = k => v.signals.find(x => k.test(x.name)), d = v.head.spy, T = [];
  const mv = n => n == null ? 'did not trade' : Math.abs(n) < .1 ? 'barely moved' : `${n > 0 ? 'went up' : 'went down'} ${Math.abs(n).toFixed(1)}%`;
  T.push(`<div class="tile wide ${tone(d)}"><p class="huge">${signed(d, 1)}</p><h3>The market ${mv(d)}.</h3><p>That is the S&amp;P 500, the 500 biggest companies in America together. Technology stocks ${mv(v.head.qqq)}.</p></div>`);
  let x, n;
  if ((x = s(/VIX/i)) && (n = num(x.meaning)) != null) T.push(`<div class="tile"><div class="gauge" style="--p:${clamp((n - 10) / 30) * 100}%"><i></i></div><h3>Investors are ${n >= 28 ? 'scared' : n >= 20 ? 'nervous' : 'calm'}.</h3><p>The fear index is ${n.toFixed(0)}. Above 20 means nervous, above 28 means scared.</p></div>`);
  if ((x = s(/Breadth/i)) && (n = x.meaning.match(/(\d+)\s*\/\s*(\d+)/))) { const [, a, b] = n.map(Number); T.push(`<div class="tile"><div class="pips">${Array.from({ length: b }, (_, k) => `<i class="${k < a ? 'on' : ''}" style="--k:${k}"></i>`).join('')}</div><h3>${a === b ? 'Every industry went up.' : a === 0 ? 'Every industry went down.' : `${a} of ${b} industries went up.`}</h3><p>${a / b >= .6 ? 'The rise was broad, which is a healthy sign.' : a / b >= .4 ? 'The day was mixed.' : 'Most of the market fell.'}</p></div>`); }
  if ((x = s(/10Y|Treasury/i)) && (n = num(x.meaning)) != null) T.push(`<div class="tile ${n > 5 ? 'warn' : ''}"><p class="huge">${n.toFixed(1)}%</p><h3>${n > 5 ? 'Interest rates are high.' : n >= 4.5 ? 'Interest rates are a little high.' : 'Interest rates are fine.'}</h3><p>${n >= 4.5 ? 'Safe savings pay well, so fewer people buy stocks. This is the main thing to watch.' : 'They are not holding stocks back.'}</p></div>`);
  return `<section id="market">${head('The market today.')}${v.why ? scrub(v.why) : ''}<div class="bento">${T.join('')}</div></section>`;
}

const GROUPS = [['DROP', 'Consider selling', 'Falling, and doing worse than the market.'], ['WATCH', 'Watch', 'A mixed picture, or too new to judge.'], ['KEEP', 'Keep', 'Going up, and doing better than the market.']];
export const CALL = { KEEP: 'Keep', WATCH: 'Watch', DROP: 'Consider selling' };
export const metals = v => Object.entries(v.everyone || {}).filter(([, e]) => e.sector === 'Metals').map(([ticker, e]) => ({ ticker, ...e }));
/* one card, one row for each answer. The reason for each stock is a press away */
function stocks(v) {
  if (!v.stocks.length) return '';
  const G = GROUPS.map(([k, t, s]) => [k, t, s, v.stocks.filter(x => x.verdict === k).sort((a, b) => k === 'DROP' ? a.m6 - b.m6 : (b.m6 ?? -999) - (a.m6 ?? -999))]).filter(g => g[3].length), M = metals(v);
  const say = G.map(g => `${g[3].length} to ${g[0] === 'DROP' ? 'consider selling' : g[1].toLowerCase()}`).join(', ').replace(/^./, c => c.toUpperCase());
  if (M.length) { const by = GROUPS.map(([k, t]) => [t, M.filter(x => x.verdict === k).map(x => x.name.toLowerCase())]).filter(x => x[1].length); G.push(['', 'Metals', by.length === 1 ? `${by[0][0]}${M.length > 1 ? ', all of them' : ''}.` : by.map(([t, n]) => `${t}: ${n.join(', ')}.`).join(' '), M]); }
  S.list = G.flatMap(g => g[3].map(x => x.ticker));
  return `<section id="stocks" class="gray">${head('Your stocks.', `${say}. The number is how far each price moved in 6 months.`)}
    <div class="shelf">${G.map(([k, t, s, rows]) => `<div class="group"><div><h3 class="call ${k}">${t}</h3><p>${s}</p></div><ul>${rows.map(x => `<li><button type="button" class="row" data-t="${esc(x.ticker)}">${icon(x.ticker)}<span><b>${esc(x.name)}</b><span class="${tone(x.m6)}">${signed(x.m6)}</span></span></button></li>`).join('')}</ul></div>`).join('')}</div>
    <p class="tiny">Open any of them to see why.</p></section>`;
}

/* Every past pick starts on the line. Winners rise and losers sink, to scale */
function results(v) {
  const r = v.record; if (!r?.length) return '';
  const avg = k => r.reduce((a, x) => a + x[k], 0) / r.length, won = r.filter(x => x.ret > x.spy).length, top = Math.max(...r.map(x => Math.abs(x.ret)));
  const verb = n => `${n < 0 ? 'lost' : 'made'} ${Math.abs(n).toFixed(0)}%`;
  return `<section id="results">${head('How past picks did.', `${won} of ${r.length} beat the market. On average they ${verb(avg('ret'))}, while the market ${verb(avg('spy'))}.`)}
    <div class="lift"><hr>${r.map((x, k) => `<div class="bal ${tone(x.ret)}" style="--y:${(-x.ret / top).toFixed(3)};--k:${k}"><button type="button" data-t="${esc(x.ticker)}" aria-label="${esc(nameOf(x.ticker))}, ${signed(x.ret)}">${icon(x.ticker)}<b>${signed(x.ret)}</b></button></div>`).join('')}</div>
    <p class="tiny">The line is the price on the day we picked it.</p></section>`;
}

const N = 160; /* points per drawn line */
/* Line chart that morphs between stocks and ranges, with a crosshair */
function lineChart(host, height, refs = []) {
  host.className = 'chart'; host.style.height = height + 'px';
  host.innerHTML = `<svg role="img"><line class="base"/><g class="refs"></g><path class="ln"/><text class="lo"></text><text class="hi"></text><g class="x" visibility="hidden"><line class="cur"/></g><circle class="dot" r="5"/><text class="tip" text-anchor="middle"></text></svg>`;
  const svg = $('svg', host), q = s => $(s, svg); let data, ys, geo, stop;
  const lay = s => {
    const w = host.clientWidth, h = height, lo = Math.min(...s.v, ...refs.map(r => r.v)), hi = Math.max(...s.v, ...refs.map(r => r.v));
    const x1 = w - (refs.length ? 104 : 10); return { w, h, x1, y: v => h - 24 - (v - lo) / (hi - lo || 1) * (h - 58), lo: Math.min(...s.v), hi: Math.max(...s.v) };
  };
  const sample = (s, g) => Array.from({ length: N }, (_, k) => { const p = k / (N - 1) * (s.v.length - 1), i = Math.floor(p); return g.y(s.v[i] + ((s.v[i + 1] ?? s.v[i]) - s.v[i]) * (p - i)); });
  const X = i => i / (data.v.length - 1) * geo.x1;
  const rest = () => { q('.x').setAttribute('visibility', 'hidden'); q('.tip').textContent = ''; q('.dot').setAttribute('cx', geo.x1); q('.dot').setAttribute('cy', ys.at(-1)); };
  const set = (s, instant) => {
    if (s.v.length < 2) { host.innerHTML = '<p class="flat">No price history for this stock.</p>'; return; }
    data = s; const first = !ys, from = ys; geo = lay(s); const to = sample(s, geo), up = s.v.at(-1) >= s.v[0];
    host.classList.toggle('up', up); host.classList.toggle('down', !up);
    svg.setAttribute('aria-label', `Price from ${money(s.v[0])} on ${s.d[0]} to ${money(s.v.at(-1))} on ${s.d.at(-1)}. Low ${money(geo.lo)}, high ${money(geo.hi)}.`);
    const b = q('.base'); b.setAttribute('x2', geo.x1); b.setAttribute('y1', geo.y(s.v[0])); b.setAttribute('y2', geo.y(s.v[0]));
    let ly = -99; q('.refs').innerHTML = [...refs].sort((a, b) => b.v - a.v).map(r => { const y = geo.y(r.v), ty = Math.max(y + 4, ly + 17); ly = ty; return `<line class="ref" x1="0" x2="${geo.x1 + 6}" y1="${y}" y2="${y}"/><text x="${geo.x1 + 12}" y="${ty}">${esc(r.label)}</text>`; }).join('');
    const li = s.v.indexOf(geo.lo), hi = s.v.indexOf(geo.hi), pt = (el, i, dy, v) => { const x = X(i); el.setAttribute('x', clamp(x, 0, geo.x1)); el.setAttribute('text-anchor', x < 40 ? 'start' : x > geo.x1 - 40 ? 'end' : 'middle'); el.setAttribute('y', geo.y(v) + dy); el.textContent = money(v); };
    pt(q('.lo'), li, 19, geo.lo); pt(q('.hi'), hi, -10, geo.hi); if (refs.some(r => Math.abs(geo.y(r.v) - geo.y(geo.hi) + 14) < 16)) q('.hi').textContent = '';
    stop?.(); const draw = y => q('.ln').setAttribute('d', 'M' + y.map((v, k) => `${(k / (N - 1) * geo.x1).toFixed(1)},${v.toFixed(1)}`).join('L'));
    if (first) { ys = to; draw(ys); rest(); if (!REDUCED.matches && !instant) q('.ln').animate([{ clipPath: 'inset(-10% 100% -10% 0)' }, { clipPath: 'inset(-10% -1% -10% 0)' }], { duration: 900, easing: EASE }); return; }
    stop = tween(instant ? 0 : 480, e => { ys = to.map((y, k) => from[k] + (y - from[k]) * e); draw(ys); rest(); });
  };
  host.addEventListener('pointermove', e => {
    if (!data) return; const r = host.getBoundingClientRect(), i = clamp(Math.round((e.clientX - r.left) / geo.x1 * (data.v.length - 1)), 0, data.v.length - 1), x = X(i), y = geo.y(data.v[i]);
    q('.x').setAttribute('visibility', 'visible'); const c = q('.cur'); c.setAttribute('x1', x); c.setAttribute('x2', x); c.setAttribute('y1', 20); c.setAttribute('y2', geo.h - 6);
    q('.dot').setAttribute('cx', x); q('.dot').setAttribute('cy', y); const t = q('.tip'); t.setAttribute('x', clamp(x, 80, geo.w - 80)); t.setAttribute('y', 12); t.textContent = `${money(data.v[i])}  ${day(data.d[i], { month: 'short', day: 'numeric', year: 'numeric' })}`;
  });
  host.addEventListener('pointerleave', () => data && rest());
  new ResizeObserver(() => data && geo && host.clientWidth !== geo.w && set(data, true)).observe(host);
  return { set };
}


/* ---------- one stock, up close ---------- */
export const Sheet = {
  n: 126,
  fill(t) {
    this.t = t; const d = $('#sheet'), i = sessionOf(S.date), x = find(t) || {}, price = x.price ?? at(t, i), ix = S.view.ideas.some(y => y.ticker === t), nx = !ix && S.view.next?.some(y => y.ticker === t), k = this.list.indexOf(t);
    const f = [x.target && [`${x.analysts} analysts expect`, `${money(x.target)} <small class="${tone(x.upside)}">${signed(x.upside)}</small>`], x.exit && ['Sell if it falls to', `${money(x.exit)} <small class="down">${signed((x.exit / price - 1) * 100)}</small>`], ['Last month', x.m1 ?? chg(t, i, 21)], ['Last 6 months', x.m6 ?? chg(t, i, 126)], ['Last year', x.y1], x.pe && ['Price to profit', `${x.pe.toFixed(0)} times`], x.earnings && ['Next results', `${x.earnings_estimated ? '<small>around</small> ' : ''}${day(x.earnings, { month: 'short', day: 'numeric' })}`]].filter(a => a && a[1] != null);
    const words = ix || nx ? [['Why buy it', x.why], ['What could go wrong', x.risk]] : [['What this is', x.sector === 'Metals' && `A fund that follows the price of ${x.name.toLowerCase()}. You buy and sell it like a stock. Its price is for one share, not for the metal itself.`], [x.advice ? 'What to do' : 'Why', x.advice || GROUPS.find(g => g[0] === x.verdict)?.[2]], ['In the news', x.news]];
    const o = Own.all[t] || {}, amt = ix && x.exit ? Own.amount(x) : null, q = quote(t);
    $('#sheetIn').innerHTML = `<div class="bar"><div class="who">${icon(t, 'lg')}<div><h2 id="sheetTitle">${esc(nameOf(t))}</h2><p>${esc(x.does || t)}</p></div></div><div class="go">${k < 0 ? '' : '<button class="ib" type="button" data-step="-1" aria-label="Previous stock"><svg viewBox="0 0 20 20"><path d="M12 4l-6 6 6 6"/></svg></button><button class="ib" type="button" data-step="1" aria-label="Next stock"><svg viewBox="0 0 20 20"><path d="M8 4l6 6-6 6"/></svg></button>'}<button class="ib" type="button" data-close aria-label="Close"><svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg></button></div></div>
      <div class="duo"><div class="lft"><div class="px"><p><b>${money(price)}</b> <span>on ${day(S.series.dates[lastTrade(t, i) ?? i], DAY)}</span><span id="now"></span></p>
      ${ix ? '<p class="call KEEP">Buy</p>' : nx ? '<p class="call WATCH">Next in line</p>' : x.verdict ? `<p class="call ${x.verdict}">${CALL[x.verdict]}</p>` : ''}</div>
      <div class="words">${words.filter(w => w[1]).map(([h, p]) => `<div><h3>${h}</h3><p>${esc(p)}</p></div>`).join('')}${/^https:\/\//.test(x.source || '') ? `<a class="more" href="${esc(x.source)}" target="_blank" rel="noopener">Read the news story</a>` : ''}</div>
      <div class="mine" data-t0="${esc(t)}"><h3>You own</h3><label><input inputmode="decimal" data-k="n" value="${o.n || ''}" placeholder="0"><span>shares</span></label><label><span>paid $</span><input inputmode="decimal" data-k="p" value="${o.p || ''}" placeholder="0"><span>each</span></label><p class="note" id="mineSay"></p></div></div>
      <div class="rgt"><div class="chd"><h3>Price</h3><div class="seg" role="group" aria-label="Period"></div></div><div class="ch"></div>
      <dl>${f.map(([a, b]) => `<div><dt>${a}</dt><dd>${typeof b === 'number' ? `<span class="${tone(b)}">${signed(b)}</span>` : b}</dd></div>`).join('')}</dl></div></div>`;
    this.mine(amt);
    if (!d.open) d.showModal(); d.scrollTop = 0;
    this.chart = lineChart($('.ch', d), innerWidth < 860 ? clamp(innerHeight * .17, 90, 170) : clamp(innerHeight * .27, 150, 250)); this.chart.set(slice(t, i, this.n));
    segmented($('.seg', d), [[21, 'Month'], [126, '6 months'], [252, 'Year']], this.n, v => { this.n = v; this.chart.set(slice(this.t, sessionOf(S.date), v)); });
    this.live(t, price);
  },
  mine(amt) {
    const w = Own.worth().rows.find(r => r.t === this.t), e = $('#mineSay'); if (!e) return;
    e.innerHTML = w?.worth ? `Worth ${dollars(w.worth)}${w.gain == null ? '' : `, <b class="${tone(w.gain)}">${w.gain < 0 ? 'down' : 'up'} ${dollars(Math.abs(w.gain))}</b>`}.` : amt ? `About ${dollars(amt)} would keep a bad outcome near 1% of your money.` : 'Saved only in this browser.';
  },
  /* today's price, only when it differs from the report's */
  async live(t, price) {
    if (Dash.on || !/^[A-Z]{1,5}$/.test(t)) return; try { const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${t}&token=${FINNHUB_KEY}`), q = r.ok && (await r.json()).c; if (q && this.t === t && Math.abs(q / price - 1) > .0005) $('#now').textContent = `, now ${money(q)}`; } catch {}
  },
  /* the logo you pressed grows into the sheet */
  open(t, from) {
    if (!S.view || !closes(t) && !find(t)) return; const I = [...S.view.ideas, ...(S.view.next || [])].map(y => y.ticker); this.list = I.includes(t) ? I : S.list;
    const a = from && $('[data-ic]', from); if (!a || !document.startViewTransition || REDUCED.matches) return this.fill(t);
    a.style.viewTransitionName = 'logo'; document.documentElement.classList.add('to-sheet');
    const vt = document.startViewTransition(() => { a.style.viewTransitionName = ''; this.fill(t); $('.who [data-ic]', $('#sheet')).style.viewTransitionName = 'logo'; });
    vt.finished.finally(() => { document.documentElement.classList.remove('to-sheet'); const b = $('.who [data-ic]', $('#sheet')); if (b) b.style.viewTransitionName = ''; });
  },
  step(n) { const L = this.list, k = L.indexOf(this.t); if (k >= 0) this.fill(L[(k + n + L.length) % L.length]); },
  close() { const d = $('#sheet'); if (!d.open) return; if (REDUCED.matches) return d.close(); d.classList.add('bye'); setTimeout(() => { d.classList.remove('bye'); d.close(); }, 200); },
};

/* ---------- things that move with the scroll ---------- */
const Deck = {
  size() { const vh = innerHeight; this.P = $$('.pick').map((e, k) => { const c = e.firstElementChild, h = c.offsetHeight, top = Math.min(64 + k * 10, vh - h - 14); e.style.top = top + 'px'; return { e, c, top }; }); },
  frame(y, lag) {
    if (!this.P?.length || REDUCED.matches) return false; const vh = innerHeight, box = $('.deck').getBoundingClientRect(); if (box.top > vh * 1.2 || box.bottom < -vh) return false;
    const E = this.P.map(o => clamp(1 - (o.e.getBoundingClientRect().top + lag - o.top) / (vh * .82)));
    this.P.forEach((o, k) => {
      const e = E[k], q = 1 - (1 - e) ** 2.2, over = E[k + 1] ?? 0; /* in: the page tips up and opens. over: the next one covers it */
      o.c.style.transform = `perspective(1500px) translate3d(0,${((1 - q) * 40).toFixed(1)}px,0) rotateX(${((1 - q) * 24).toFixed(2)}deg) scale(${(mix(.84, 1, q) - over * .05).toFixed(4)})`;
      o.c.style.setProperty('--dim', (over * .1).toFixed(3)); o.e.classList.toggle('in', e > .72);
    }); return false;
  },
};
const Words = {
  size() { this.W = $$('.scrub').map(p => ({ p, w: $$('i', p) })); },
  frame(y, lag) { for (const { p, w } of this.W || []) { const r = p.getBoundingClientRect(), t = clamp((innerHeight * .88 - r.top - lag) / (innerHeight * .42 + r.height * .5)) * (w.length + 4); if (REDUCED.matches) { w.forEach(i => i.style.opacity = 1); continue; } w.forEach((i, k) => i.style.opacity = mix(.18, 1, clamp((t - k) / 4)).toFixed(2)); } return false; },
};
const Lift = {
  size() { this.el = $('.lift'); },
  frame(y, lag) { if (!this.el) return false; const r = this.el.getBoundingClientRect(), t = REDUCED.matches ? 1 : clamp((innerHeight * .82 - r.top - lag) / (innerHeight * .5)); $$('.bal', this.el).forEach((b, k) => { const e = smooth(t, k * .025, .62 + k * .025); b.style.setProperty('--e', e.toFixed(3)); }); return false; },
};
const Links = {
  size() {}, frame() {
    let on = null; $$('#links a').forEach(a => { const s = $(a.hash); if (s && (s.getBoundingClientRect().top < innerHeight * .4 || scrollY + innerHeight > document.documentElement.scrollHeight - 4)) on = a; });
    $$('#links a').forEach(a => a === on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')); $('#nav').classList.toggle('line', scrollY > 8); return false;
  },
};
/* small one-time entrances */
const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); } }), { rootMargin: '0px 0px -12% 0px' });

/* ---------- page ---------- */
function render() {
  const v = S.view, i = sessionOf(S.date), order = [first(v), picks(v), market(v, i), stocks(v), results(v)];
  Globe.load(v); Says.load(v); Says.p = null; $('#report').innerHTML = order.join('');
  $('#links').innerHTML = [['picks', 'Picks'], ['market', 'Market'], ['stocks', 'Your stocks'], ['results', 'Results']].filter(([id]) => $('#' + id)).map(([id, n]) => `<a href="#${id}">${n}</a>`).join('');
  $('#foot').innerHTML = `<div><p>This is not financial advice, and you can lose money. Prices and analyst guesses come from Yahoo. Fixed rules choose the picks, and AI reads the news and writes the explanations. A fast fall can skip past the price where you planned to sell.</p><p>${v.generated ? `Written ${new Date(/[Z+]/.test(v.generated.slice(10)) ? v.generated : v.generated + 'Z').toLocaleString('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. ` : ''}<a href="/reports/report_${S.date}.html">See the email version</a></p></div>`;
  $$('.tile, .row, .hd, .first .ic', $('#report')).forEach(e => seen.observe(e)); Globe.size(); Scroll.jobs.forEach(j => j.size()); Scroll.wake();
}
/* Reports are named by the session they price, not the day they were sent */
const label = (date, o) => { const i = sessionOf(date); return day(i == null ? date : S.series.dates[i], o); };
function dates() {
  $('#pick').parentElement.hidden = S.index.length < 2;
  $('#pickLabel').textContent = label(S.date, { month: 'short', day: 'numeric' });
  $('#menu').innerHTML = S.index.map((r, k) => { const i = sessionOf(r.date), c = chg('SPY', i), twin = i != null && S.index.some((x, j) => j !== k && sessionOf(x.date) === i); return `<button type="button" role="option" aria-selected="${r.date === S.date}" data-d="${r.date}"><span>${label(r.date, { weekday: 'short', month: 'short', day: 'numeric' })}${twin ? ` <small>sent ${day(r.date, { month: 'short', day: 'numeric' })}</small>` : ''}</span>${c == null ? '' : `<span class="${tone(c)}">${signed(c, 1)}</span>`}</button>`; }).join('');
}
let token = 0;
async function go(date, start) {
  const my = ++token; S.date = date; dates(); const r = await getJSON(`/reports/report_${date}.json`); if (my !== token) return;
  if (!r) return;
  const show = () => { S.view = normalise(r); render(); };
  if (start || REDUCED.matches || !document.startViewTransition) show(); else await document.startViewTransition(() => { scrollTo({ top: 0, behavior: 'instant' }); Scroll.y = 0; show(); }).updateCallbackDone;
  const u = new URL(location); date === S.index[0].date ? u.searchParams.delete('report') : u.searchParams.set('report', date); if (!start && !Dash.on) u.hash = ''; history.replaceState(null, '', u);
}

function menu(open) {
  const m = $('#menu'), b = $('#pick'); b.setAttribute('aria-expanded', open);
  if (open) { m.classList.add('closed'); m.hidden = false; m.offsetWidth; m.classList.remove('closed'); $('[aria-selected=true]', m)?.focus({ preventScroll: true }); }
  else if (!m.hidden) { m.classList.add('closed'); setTimeout(() => m.classList.contains('closed') && (m.hidden = true), 180); }
}
document.addEventListener('click', e => {
  const c = s => e.target.closest(s); let b;
  if (c('#pick')) return menu($('#menu').hidden);
  if ((b = c('#menu [data-d]'))) { menu(false); $('#pick').focus(); if (b.dataset.d !== S.date) go(b.dataset.d); return; }
  if (!$('#menu').hidden) menu(false);
  if ((b = c('[data-step]'))) return Sheet.step(+b.dataset.step);
  if (c('[data-close]') || e.target.id === 'sheet') return Sheet.close();
  if ((b = c('[data-t]')) && !c('#sheet')) return Sheet.open(b.dataset.t, b.closest('.pick') || b);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#menu').hidden) { menu(false); $('#pick').focus(); }
  if (e.target.closest('#menu') && /Arrow(Up|Down)/.test(e.key)) { e.preventDefault(); (e.key === 'ArrowDown' ? e.target.nextElementSibling : e.target.previousElementSibling)?.focus(); }
  if ($('#sheet').open && /Arrow(Left|Right)/.test(e.key) && !e.target.closest('.seg,input')) Sheet.step(e.key === 'ArrowRight' ? 1 : -1);
});
$('#sheet').addEventListener('input', e => { const b = e.target.closest('.mine'); if (b) { readOwn(b.dataset.t0, b); Sheet.mine(); } });
$('#sheet').addEventListener('cancel', e => { e.preventDefault(); Sheet.close(); });

/* Two views. The site always opens at the top of Home. Only an address ending in #dashboard opens the dashboard */
let place = 0;
function view(to, start) {
  const dash = to === 'dashboard', was = Dash.on; if (dash === was && !start) return;
  const swap = () => {
    if (dash && !was) place = scrollY; document.body.dataset.view = dash ? 'dash' : 'home'; $$('#views a').forEach(a => a.toggleAttribute('aria-current', (a.hash === '#dashboard') === dash));
    if (dash) { scrollTo({ top: 0, behavior: 'instant' }); if (S.date !== S.index[0].date) go(S.index[0].date, true).then(() => Dash.enter()); else Dash.enter(); }
    else { Dash.leave(); if (S.view) { Scroll.jobs.forEach(j => j.size()); scrollTo({ top: start ? 0 : place, behavior: 'instant' }); Scroll.y = scrollY; Scroll.wake(); } }
  };
  start || REDUCED.matches || !document.startViewTransition ? swap() : document.startViewTransition(swap);
}
addEventListener('hashchange', () => { if (location.hash === '#dashboard') view('dashboard'); else if (Dash.on) { const h = location.hash; view('home'); setTimeout(() => h.length > 1 && $(h)?.scrollIntoView(), 60); } });

(async () => {
  initTheme($('#look'), $('#lookPop'));
  const [idx, series, logos] = await Promise.all([getJSON('/reports/index.json'), getJSON('/reports/series.json'), getJSON('/logos/logos.json')]);
  S.index = idx || []; S.series = series?.dates?.length ? series : null; if (logos) S.logos = logos;
  if (!S.index.length || !S.series) { $('#top').classList.add('short'); $('.date').hidden = true; $('#says').innerHTML = '<div class="say"><h1>No report yet.</h1><p>The first one arrives after the next trading day in New York.</p></div>'; return; }
  await Globe.init(); Scroll.jobs.push(Deck, Words, Lift, Links); Scroll.init();
  const q = new URLSearchParams(location.search).get('report'); await go(S.index.some(r => r.date === q) ? q : S.index[0].date, true);
  Dash.init(); const dash = location.hash === '#dashboard';
  view(dash ? 'dashboard' : 'home', true); document.body.classList.add('ready');
})();
