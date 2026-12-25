/* The arithmetic behind the dashboard. No page code here, so backend/test_money.mjs can check it. */

/* own: {T: {n: shares, p: price paid or null}}. quote(t) gives {price, day} or null */
export function value(own, quote) {
  const rows = Object.entries(own).filter(([, o]) => o.n > 0).map(([t, o]) => {
    const q = quote(t); if (!q?.price) return { t, n: o.n, worth: null };
    const worth = o.n * q.price; return { t, n: o.n, worth, today: q.day == null ? 0 : worth - worth / (1 + q.day / 100), gain: o.p > 0 ? worth - o.n * o.p : null, cost: o.p > 0 ? o.n * o.p : null };
  }).sort((a, b) => (b.worth ?? -1) - (a.worth ?? -1));
  const sum = k => rows.reduce((s, r) => s + (r[k] ?? 0), 0), total = sum('worth'), today = sum('today'), cost = sum('cost');
  for (const r of rows) r.part = r.worth && total ? r.worth / total * 100 : 0;
  return { rows, total, today, todayPct: total - today > 0 ? today / (total - today) * 100 : 0, cost, gain: cost ? sum('gain') : null, gainPct: cost ? sum('gain') / cost * 100 : null };
}

/* How much to buy so that selling at the exit price costs 1% of everything you have. Never more than a fifth */
export const size = (total, price, exit) => total > 0 && exit < price ? Math.min(total * .01 / (1 - exit / price), total * .2) : null;

/* The few things worth doing now, most urgent first. kind: exit, sell, spread, buy */
export function moves({ ideas, stocks, first, own, worth, sectorOf, quote, verdictOf }) {
  const out = [], have = new Set(worth.rows.map(r => r.t)), part = t => worth.rows.find(r => r.t === t)?.part ?? 0;
  for (const i of ideas) if (have.has(i.ticker) && quote(i.ticker)?.price < i.exit) out.push({ kind: 'exit', t: i.ticker, exit: i.exit });
  const bad = have.size ? [...have].filter(t => verdictOf(t) === 'DROP' && !out.some(o => o.t === t)).sort((a, b) => part(b) - part(a)) : stocks.filter(s => s.verdict === 'DROP').sort((a, b) => a.m6 - b.m6).map(s => s.ticker);
  for (const t of bad.slice(0, have.size ? 2 : 1)) out.push({ kind: 'sell', t, part: part(t) });
  const by = {}; for (const r of worth.rows) { const s = sectorOf(r.t); if (s) by[s] = (by[s] ?? 0) + r.part; }
  const [s, p] = Object.entries(by).sort((a, b) => b[1] - a[1])[0] ?? [];
  const spread = p > 40 && have.size > 1 ? { kind: 'spread', sector: s, part: p } : null;
  /* do not suggest more of what there is already too much of */
  const fresh = ideas.filter(i => !have.has(i.ticker) && !(spread && i.sector === s)), buy = fresh.find(i => i.ticker === first) ?? fresh[0];
  if (buy) out.push({ kind: 'buy', t: buy.ticker, amount: size(worth.total, quote(buy.ticker)?.price ?? buy.price, buy.exit) });
  if (spread) out.push(spread);
  return out.slice(0, 4);
}
