/* The dashboard: everything on one screen. What you own stays in this browser */
import { S, $, $$, esc, money, dollars, signed, tone, day, clamp, num, icon, nameOf, find, plural, FINNHUB_KEY, Sheet, metals, chg, sessionOf, hasLogo } from './app.js';
import { value, moves, size } from './money.js';

const SHORT = { XLK: 'Tech', XLF: 'Banks', XLE: 'Energy', XLV: 'Health', XLY: 'Shopping', XLP: 'Food', XLI: 'Industry', XLB: 'Materials', XLU: 'Power', XLRE: 'Property', XLC: 'Media' };
const ORDER = [['DROP', 'Consider selling'], ['WATCH', 'Watch'], ['KEEP', 'Keep'], ['', 'Not on our list']];
const cash = n => (n < 0 ? '−' : '+') + dollars(Math.abs(n));
const cut = t => (String(t || '').match(/^.{12,}?[.!?](?=\s|$)/) || [t || ''])[0]; /* first sentence */

export const Own = {
  all: JSON.parse(localStorage.own || '{}'),
  set(t, o) { if (o) this.all[t] = o; else delete this.all[t]; localStorage.own = JSON.stringify(this.all); Dash.draw(); Dash.quotes(); },
  worth() { return value(this.all, quote); },
  amount(x) { return size(this.worth().total, quote(x.ticker)?.price ?? x.price, x.exit); },
};
const live = {};
export const quote = t => { const x = find(t), l = live[t]; return l ? { price: l.c, day: l.dp } : x?.price ? { price: x.price, day: x.day } : null; };
const verdictOf = t => S.view.stocks.find(s => s.ticker === t)?.verdict ?? S.view.everyone?.[t]?.verdict ?? '';
const sectorOf = t => S.view.everyone?.[t]?.sector;

/* ---------- the tiles ---------- */
function moneyTile(w) {
  const n = w.rows.length; if (!n) return `<header><h2>Your money</h2></header><div class="empty"><p>Add the stocks you own. You will see what they are worth, what you gained, and what to do with each one.</p><button type="button" class="btn" data-own>Add what you own</button><p class="note">Saved only in this browser. Nobody else can see it.</p></div>`;
  const colour = r => S.logos.colours[r.t] || 'var(--ink-2)', by = {}; for (const r of w.rows) { const s = sectorOf(r.t) || 'Other'; by[s] = (by[s] || 0) + r.part; }
  const [top, part] = Object.entries(by).sort((a, b) => b[1] - a[1])[0], miss = w.rows.filter(r => r.worth == null);
  return `<header><h2>Your money</h2><button type="button" class="link" data-own>Edit</button></header>
    <p class="total">${dollars(w.total)}</p>
    <div class="two"><p><b class="${tone(w.today)}">${cash(w.today)}</b> <span>${signed(w.todayPct, 1)} today</span></p>${w.gain == null ? '<p><span>Add the price you paid to see your gain</span></p>' : `<p><b class="${tone(w.gain)}">${cash(w.gain)}</b> <span>${signed(w.gainPct, 1)} since you bought</span></p>`}</div>
    <div class="split" role="img" aria-label="${esc(w.rows.map(r => `${nameOf(r.t)} ${r.part.toFixed(0)}%`).join(', '))}">${w.rows.filter(r => r.part).map(r => `<i style="flex:${r.part};background:${colour(r)}"></i>`).join('')}</div>
    <div class="parts">${w.rows.filter(r => r.part).slice(0, 6).map(r => `<button type="button" data-t="${esc(r.t)}"><i style="background:${colour(r)}"></i>${esc(nameOf(r.t))} <b>${r.part.toFixed(0)}%</b></button>`).join('')}</div>
    <p class="note">${miss.length ? `No price found for ${esc(miss.map(r => r.t).join(', '))}.` : n > 1 ? `Biggest group: ${part.toFixed(0)}% in ${esc(top)}.` : 'All your money is in one stock.'}</p>`;
}

function marketTile(v) {
  const s = k => v.signals.find(x => k.test(x.name)), fear = num(s(/VIX/i)?.meaning), rate = num(s(/10Y|Treasury/i)?.meaning), i = sessionOf(S.date);
  const sec = Object.keys(S.series.sectors || {}).map(c => [SHORT[c] || c, chg(c, i)]).filter(x => x[1] != null).sort((a, b) => b[1] - a[1]);
  const stat = (l, n, w, c = '') => `<div><span>${l}</span><p><b class="${c}">${n}</b> <span>${w}</span></p></div>`, best = sec[0], worst = sec.at(-1), soon = soonest(v)[0];
  return `<header><h2>The market</h2><span>${day(v.session || S.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span></header><p class="why">${esc(v.why)}</p>
    <div class="stats">${stat('S&amp;P 500', signed(v.head.spy, 1), '', tone(v.head.spy))}${stat('Nasdaq', signed(v.head.qqq, 1), '', tone(v.head.qqq))}${fear == null ? '' : stat('Fear', fear.toFixed(0), fear >= 28 ? 'scared' : fear >= 20 ? 'nervous' : 'calm', fear >= 28 ? 'down' : '')}${rate == null ? '' : stat('Interest', rate.toFixed(1) + '%', rate > 5 ? 'high' : rate >= 4.5 ? 'a little high' : 'fine', rate > 5 ? 'warn' : '')}${best ? stat('Best industry', best[0], signed(best[1], 1)) + stat('Weakest', worst[0], signed(worst[1], 1)) : ''}${soon ? stat('Next results', day(soon.earnings, { month: 'short', day: 'numeric' }), esc(soon.name)) : ''}</div>
    <div class="heat">${sec.map(([n, c]) => `<span style="--a:${(clamp(Math.abs(c) / 2) * 34 + 5).toFixed(0)}%" class="${tone(c)}">${n} <b>${signed(c, 1)}</b></span>`).join('')}</div>`;
}

const soonest = v => { const seen = new Set(), now = new Date().toISOString().slice(0, 10); return [...v.ideas, ...v.stocks, ...(v.next || [])].filter(x => x.earnings >= now && !seen.has(x.ticker) && seen.add(x.ticker)).sort((a, b) => a.earnings < b.earnings ? -1 : 1).slice(0, 4); };
function soonTile(v) {
  const rows = soonest(v);
  return `<header><h2>Coming up</h2><span>results can move a price fast</span></header><div class="soon">${rows.map(x => `<button type="button" data-t="${esc(x.ticker)}">${icon(x.ticker)}<b>${esc(x.name)}</b><span>${x.earnings_estimated ? 'around ' : ''}${day(x.earnings, { month: 'short', day: 'numeric' })}</span></button>`).join('') || '<p class="note">No dates yet.</p>'}</div>`;
}

function nextTile(v, w) {
  const M = moves({ ideas: v.ideas, stocks: v.stocks, first: v.first?.ticker, own: Own.all, worth: w, quote, sectorOf, verdictOf }), mine = w.rows.length > 0;
  const say = m => {
    const n = m.t && nameOf(m.t), x = m.t && find(m.t);
    if (m.kind === 'exit') return [`Sell ${n}`, `It fell below ${money(m.exit)}, the price where we planned to sell.`, 'down'];
    if (m.kind === 'sell') return [mine ? `Consider selling ${n}` : `Consider selling ${n}, if you own it`, cut(x?.advice) || 'It is falling, and doing worse than the market.', 'down', mine ? `you hold ${m.part.toFixed(0)}%` : ''];
    if (m.kind === 'spread') return ['Spread your money out', `Too much is in ${m.sector}. One bad month there would hurt.`, 'warn', `${m.part.toFixed(0)}% in ${m.sector}`];
    return [`Buy ${n}`, x.why, 'up', m.amount ? `about ${dollars(m.amount)}` : ''];
  };
  return `<header><h2>What to do next</h2><span>${mine ? 'for what you own' : 'add what you own to make this yours'}</span></header><ol class="moves">${M.map(m => { const [h, p, c, part] = say(m); return `<li><button type="button" ${m.t ? `data-t="${esc(m.t)}"` : 'data-own'}>${m.t ? icon(m.t) : '<span class="ic mark" aria-hidden="true">!</span>'}<span class="mv"><b class="${c}">${esc(h)}</b>${part ? `<em>${esc(part)}</em>` : ''}<span>${esc(p)}</span></span></button></li>`; }).join('')}</ol>`;
}

function buyTile(v) {
  const r = v.record || [], won = r.filter(x => x.ret > x.spy).length;
  const row = x => `<button type="button" data-t="${esc(x.ticker)}">${icon(x.ticker)}<b>${esc(x.name)}${v.first?.ticker === x.ticker ? '<em>AI’s first choice</em>' : ''}</b><span class="fig">${money(quote(x.ticker)?.price ?? x.price)}</span><span class="fig up">${x.upside > 0 ? signed(x.upside) : '–'}</span><span class="fig down">${x.exit ? money(x.exit) : ''}</span><span class="w">${esc(x.why)}</span></button>`;
  return `<header><h2>Buy now</h2><span>hold up to 12 months</span></header><div class="buys"><div class="th" aria-hidden="true"><span></span><span></span><span>Price</span><span>Could reach</span><span>Sell at</span></div>${v.ideas.map(row).join('')}</div>
    ${v.next?.length ? `<header class="sub"><h2>Next in line</h2><span>steps in when a pick drops out</span></header><div class="buys queue">${v.next.map(row).join('')}</div>` : ''}
    <p class="note">${r.length ? `${won} of ${r.length} past picks beat the market.` : 'This list is new. How the picks did will show here as days pass.'}</p>`;
}

function stockTile(v, w) {
  const own = new Map(w.rows.map(r => [r.t, r])), T = [...new Set([...v.stocks.map(s => s.ticker), ...own.keys()])], m6 = t => find(t)?.m6 ?? null, M = metals(v);
  const G = ORDER.map(([k, n]) => [k, n, T.filter(t => verdictOf(t) === k).sort((a, b) => (own.get(b)?.worth ?? 0) - (own.get(a)?.worth ?? 0) || (k === 'DROP' ? m6(a) - m6(b) : m6(b) - m6(a)))]).filter(g => g[2].length);
  S.list = [...new Set([...G.flatMap(g => g[2]), ...M.map(x => x.ticker)])];
  return `<header><h2>Your stocks</h2><button type="button" class="link" data-own>${own.size ? 'Edit' : 'Add shares'}</button></header><div class="tb" style="--n:${T.length};--g:${G.length}"><div class="th" aria-hidden="true"><span></span><span></span><span>Price</span><span>Today</span><span>6 months</span>${own.size ? '<span>Yours</span>' : ''}</div>
    ${G.map(([k, n, ts]) => `<h3 class="${k}">${n} <span>${ts.length}</span></h3>${ts.map(t => { const q = quote(t); return `<button type="button" data-t="${esc(t)}">${icon(t)}<b>${esc(nameOf(t))}</b><span>${q ? money(q.price) : '–'}</span><span class="${tone(q?.day)}">${signed(q?.day, 1)}</span><span class="${tone(m6(t))}">${signed(m6(t))}</span>${own.size ? `<span class="yo">${own.get(t)?.worth ? dollars(own.get(t).worth) : ''}</span>` : ''}</button>`; }).join('')}`).join('')}</div>
    ${M.length ? `<div class="metals"><h3>Metals <span>6 months</span></h3><div>${M.map(x => `<button type="button" data-t="${x.ticker}">${icon(x.ticker)}<b>${esc(x.name)}</b><span class="${tone(x.m6)}">${signed(x.m6)}</span></button>`).join('')}</div></div>` : ''}`;
}

/* ---------- what you own ---------- */
const Edit = {
  open() { this.draw(); $('#own').showModal(); },
  draw() {
    const N = S.logos.names || {}, T = Object.keys(Own.all), more = [...S.view.stocks, ...metals(S.view)].map(s => s.ticker).filter(t => !Own.all[t]);
    $('#ownIn').innerHTML = `<div class="bar"><h2 id="ownTitle">What you own</h2><button class="btn" type="button" data-shut>Done</button></div>
      <form class="add"><input name="t" list="names" autocomplete="off" autocapitalize="characters" placeholder="Add a company or its ticker" aria-label="Add a company or its ticker"><button class="btn quiet">Add</button><datalist id="names">${Object.entries(N).map(([t, n]) => `<option value="${esc(n)}">${t}</option>`).join('')}</datalist></form><p class="note" id="ownSay" role="status"></p>
      ${T.length ? `<div class="have">${T.map(t => `<div data-row="${esc(t)}">${icon(t)}<b>${esc(nameOf(t))}</b><label><span>Shares</span><input inputmode="decimal" data-k="n" value="${Own.all[t].n || ''}"></label><label><span>Paid each, $</span><input inputmode="decimal" data-k="p" value="${Own.all[t].p || ''}" placeholder="optional"></label><button type="button" class="ib" data-del="${esc(t)}" aria-label="Remove ${esc(nameOf(t))}"><svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg></button></div>`).join('')}</div>` : ''}
      ${more.length ? `<p class="lbl">Stocks and metals you follow</p><div class="chips">${more.map(t => `<button type="button" data-add="${esc(t)}">${icon(t)}${esc(nameOf(t))}</button>`).join('')}</div>` : ''}
      <p class="note">Saved only in this browser. Clearing its data removes it.</p>`;
  },
  add(t) { if (!Own.all[t]) Own.set(t, { n: 0, p: null }); this.draw(); $(`[data-row="${CSS.escape(t)}"] input`, $('#own'))?.focus(); },
  async find(text) {
    const q = text.trim(), N = Object.entries(S.logos.names || {}), hit = N.find(([t, n]) => t === q.toUpperCase() || n.toLowerCase() === q.toLowerCase()) || N.find(([, n]) => q.length > 2 && n.toLowerCase().startsWith(q.toLowerCase()));
    if (hit) return this.add(hit[0]); const t = q.toUpperCase(); if (!/^[A-Z.\-]{1,6}$/.test(t)) return $('#ownSay').textContent = `No company called “${q}”. Try its ticker, such as NVDA.`;
    await fetchQuote(t); live[t] ? this.add(t) : $('#ownSay').textContent = `No US price found for ${t}.`;
  },
};
const typed = i => { const n = parseFloat(i.value.replace(/,/g, '')); return n > 0 && isFinite(n) ? n : null; };
export const readOwn = (t, box) => { const o = { n: typed($('[data-k=n]', box)) || 0, p: typed($('[data-k=p]', box)) }; Own.set(t, o); };

/* ---------- live prices ---------- */
async function fetchQuote(t) { try { const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${t.replace('-', '.')}&token=${FINNHUB_KEY}`), q = r.ok && await r.json(); if (q?.c) live[t] = q; } catch {} }

/* ---------- the chat box ---------- */
const Chat = {
  past: [],
  tips: ['What should I buy next, and why?', 'What should I sell first?', 'What is the biggest risk today?'],
  draw() {
    const names = [...new Set([...S.view.ideas, ...(S.view.next || []), ...S.view.stocks, ...metals(S.view)].map(x => x.ticker))].map(t => [t, nameOf(t)]), link = s => { let h = esc(s); for (const [t, n] of names) h = h.replace(new RegExp(`(?<![\\w>"-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;')}(?![\\w<"-])`), `<button type="button" data-t="${t}">${esc(n)}</button>`); return h; };
    $('#talk').innerHTML = this.past.map(p => `<p class="q">${esc(p.q)}</p>${p.a ? `<p class="a">${link(p.a)}</p>` : p.bad ? `<p class="a bad">${esc(p.bad)}</p>` : '<p class="a wait" role="status"><span class="sr">Thinking</span><i></i><i></i><i></i></p>'}`).join('') || `<p class="hello">What would you like to know?</p>${this.tips.map(t => `<button type="button" class="pill" data-tip>${t}</button>`).join('')}`;
    $('#talk').scrollTop = 1e6;
  },
  open() { this.sure(false); this.draw(); if (!$('#chat').open) $('#chat').showModal(); $('#askQ').focus(); },
  sure(on) { $('#sure').hidden = !on; $('#askF').hidden = on; $(on ? '#stay' : '#askQ').focus(); },
  /* nothing is kept, so ask before it goes */
  leave() { this.past.length ? this.sure(true) : this.shut(); },
  shut() { this.off?.abort(); this.past = []; this.busy = false; $('#askQ').value = ''; const d = $('#chat'); d.classList.add('bye'); setTimeout(() => { d.classList.remove('bye'); d.close(); }, 200); },
  async ask(q) {
    q = q.trim(); if (!q || this.busy) return; this.busy = true; const p = { q }; const past = this.past.filter(x => x.a).slice(-4).map(({ q, a }) => ({ q, a })); this.past.push(p); this.open(); $('#askQ').value = ''; const off = this.off = new AbortController();
    const own = Object.fromEntries(Own.worth().rows.filter(r => r.part).map(r => [r.t, Math.round(r.part)]));
    try {
      const r = await fetch('/api/ask', { method: 'POST', signal: off.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: q.slice(0, 400), past, own }) }), j = await r.json().catch(() => ({}));
      if (j.a) p.a = j.a; else p.bad = r.status === 429 ? 'That is a lot of questions. Try again in ten minutes.' : j.error === 'no key' || r.status === 404 ? 'The chat is not switched on for this site yet.' : 'The AI is busy. Ask again in a minute.';
    } catch { p.bad = 'No connection. Check your internet, then ask again.'; }
    if (off.signal.aborted) return; this.busy = false; this.draw();
  },
};

/* ---------- the page ---------- */
export const Dash = {
  on: false,
  frame() {
    $('#dash').innerHTML = `<section class="t money" data-tab="money"></section><section class="t market" data-tab="market"></section><section class="t soonT" data-tab="market"></section><section class="t next" data-tab="money"></section><section class="t buy" data-tab="buy"></section><section class="t stocks" data-tab="stocks"></section>
      <div class="ask"><button type="button" class="askbar" data-chat>Ask anything about this page<span class="send" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M10 16V4M5 9l5-5 5 5"/></svg></span></button><div class="tips">${Chat.tips.map(t => `<button type="button" class="pill" data-tip>${t}</button>`).join('')}</div><p class="note" id="stamp"></p></div>
      <nav class="tabs" aria-label="Dashboard">${[['money', 'Money', 'M10 3v14M13.500 6.500C12.500 5 7 4.500 7 7.500s6.500 2 6.500 5-5.500 2.800-7 1'], ['buy', 'Buy', 'M10 4v12M4 10h12'], ['stocks', 'Stocks', 'M4 6h12M4 10h12M4 14h12'], ['market', 'Market', 'M3 14l4-5 4 3 6-7'], ['ask', 'Ask', 'M4 5h12v8H9l-3.500 3v-3H4z']].map(([k, l, d]) => `<button type="button" data-go="${k}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="${d}"/></svg>${l}</button>`).join('')}</nav>`;
    this.tab('money');
  },
  tab(k) { if (k === 'ask') return Chat.open(); document.body.dataset.tab = k; $$('.tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.go === k)); },
  draw() {
    if (!this.on || !S.view) return; if (!$('.t')) this.frame(); const v = S.view, w = Own.worth(), put = (s, h) => { const e = $('#dash ' + s); if (e.dataset.h !== h) { e.innerHTML = h; e.dataset.h = h; } };
    put('.money', moneyTile(w)); put('.market', marketTile(v)); put('.soonT', soonTile(v)); put('.next', nextTile(v, w)); put('.buy', buyTile(v)); put('.stocks', stockTile(v, w));
    const t = Math.max(0, ...Object.values(live).map(q => q.t || 0)); $('#stamp').textContent = t ? `Prices from ${new Date(t * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : `Prices from ${day(v.session || S.date, { month: 'short', day: 'numeric' })}`;
  },
  /* ponytail: one shared free Finnhub key, so every 5 minutes. A key per user would allow faster */
  async quotes() {
    if (!this.on || document.hidden) return; const T = [...new Set([...Object.keys(Own.all), ...S.view.ideas.map(i => i.ticker), ...S.view.stocks.map(s => s.ticker)])].filter(t => !live[t] || Date.now() - live[t].got > 29e4).slice(0, 40);
    if (!T.length) return; await Promise.all(T.map(fetchQuote)); for (const t of T) if (live[t]) live[t].got = Date.now(); this.draw();
  },
  enter() { this.on = true; this.draw(); this.quotes(); this.timer ??= setInterval(() => this.quotes(), 3e5); },
  leave() { this.on = false; },
  init() {
    const ch = $('#chat');
    ch.innerHTML = `<div class="ph"><h2 id="chatTitle">Ask about this page</h2><button type="button" class="ib" data-hush aria-label="Close the chat"><svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg></button></div><div id="talk"></div>
      <form id="askF"><input id="askQ" maxlength="400" autocomplete="off" placeholder="Ask about any stock, number or word" aria-label="Your question"><button class="send" aria-label="Ask"><svg viewBox="0 0 20 20"><path d="M10 16V4M5 9l5-5 5 5"/></svg></button></form>
      <div id="sure" role="alert" hidden><p><b>Close this chat?</b> It is not saved, so you cannot get it back.</p><div><button type="button" class="btn quiet" id="stay">Keep chatting</button><button type="button" class="btn" data-end>Close chat</button></div></div>
      <p class="note">We do not save chats. Google’s AI gets your question and each stock’s share of your money, never the amounts. It can be wrong. Not financial advice.</p>`;
    ch.addEventListener('submit', e => { e.preventDefault(); Chat.ask($('#askQ').value); });
    ch.addEventListener('cancel', e => { e.preventDefault(); $('#sure').hidden ? Chat.leave() : Chat.sure(false); });
    ch.addEventListener('click', e => { const c = s => e.target.closest(s); if (c('[data-tip]')) Chat.ask(e.target.textContent); else if (c('[data-hush]') || e.target === ch) Chat.leave(); else if (c('#stay')) Chat.sure(false); else if (c('[data-end]')) Chat.shut(); });
    $('#dash').addEventListener('click', e => { const c = s => e.target.closest(s); let b; if (c('[data-tip]')) Chat.ask(e.target.textContent); if (c('[data-chat]')) Chat.open(); if ((b = c('[data-go]'))) this.tab(b.dataset.go); });
    document.addEventListener('click', e => { if (e.target.closest('[data-own]')) Edit.open(); });
    const d = $('#own');
    d.addEventListener('submit', e => { e.preventDefault(); const i = $('[name=t]', d); if (i.value.trim()) Edit.find(i.value); });
    d.addEventListener('input', e => { const r = e.target.closest('[data-row]'); if (r) readOwn(r.dataset.row, r); else if (e.target.name === 't' && e.inputType !== 'insertText' && Object.values(S.logos.names || {}).includes(e.target.value)) Edit.find(e.target.value); });
    d.addEventListener('click', e => { const c = s => e.target.closest(s); let b; if (c('[data-shut]') || e.target === d) d.close(); if ((b = c('[data-del]'))) { Own.set(b.dataset.del, null); Edit.draw(); } if ((b = c('[data-add]'))) Edit.add(b.dataset.add); });
    d.addEventListener('close', () => { for (const [t, o] of Object.entries(Own.all)) if (!o.n) Own.set(t, null); });
    document.addEventListener('keydown', e => { if (!this.on || $('dialog[open]')) return; if (e.key === '/' && !e.target.matches('input')) { e.preventDefault(); Chat.open(); } });
    document.addEventListener('visibilitychange', () => this.quotes());
  },
};
