/* Checks the dashboard's arithmetic. Run: node test_money.mjs */
import assert from 'node:assert/strict';
import { value, size, moves } from '../frontend/money.js';
const Q = { A: { price: 110, day: 10 }, B: { price: 50, day: 0 }, C: { price: 80, day: -20 } }, quote = t => Q[t] ?? null, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const own = { A: { n: 10, p: 100 }, B: { n: 2, p: null }, Z: { n: 1, p: 5 }, C: { n: 0, p: 1 } }, w = value(own, quote);
near(w.total, 1200); near(w.today, 100); near(w.todayPct, 100 / 1100 * 100); near(w.gain, 100); near(w.gainPct, 10); /* B has no price paid, Z has no price */
assert.equal(w.rows.length, 3); near(w.rows[0].part + w.rows[1].part, 100);
near(size(10000, 100, 80), 500); near(size(10000, 100, 99), 2000); assert.equal(size(0, 100, 80), null); assert.equal(size(100, 80, 90), null);
const base = { ideas: [{ ticker: 'B', exit: 60, price: 50, sector: 'Food' }, { ticker: 'D', exit: 8, price: 10, sector: 'Chips' }, { ticker: 'E', exit: 8, price: 10, sector: 'Steel' }], stocks: [{ ticker: 'A', verdict: 'DROP', m6: -9 }, { ticker: 'Y', verdict: 'DROP', m6: -30 }], first: 'D', own, worth: w, sectorOf: t => ({ A: 'Chips', B: 'Food' })[t], quote, verdictOf: t => ({ A: 'DROP' })[t] };
const m = moves(base); assert.deepEqual(m.map(x => x.kind + (x.t ?? '')), ['exitB', 'sellA', 'buyE', 'spread']); /* D is also Chips, already 92% */
assert.deepEqual(moves({ ...base, own: {}, worth: value({}, quote) }).map(x => x.kind + x.t), ['sellY', 'buyD']);
console.log('money ok');
