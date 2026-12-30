import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';

const A = 'm_a', B = 'm_b', ids = [A, B];
const exp = o => ({ id: 'e1', date: '2026-10-05', amount: 100, currency: 'USD', rate: 83, usd: 100, paidBy: A, forWhom: 'shared', split: null, categoryId: 'c1', ...o });
const bal = es => M.balances(es.flatMap(M.lines), [], ids);

test('plain expenses pass through untouched', () => {
  const e = exp({});
  assert.equal(M.lines(e)[0], e);
  assert.equal(M.lines(e).length, 1);
  assert.equal(M.netCents(e), 10000);
});

test('split bill: own items, leftover shared, own categories', () => {
  const e = exp({ amount: 185, usd: 185, parts: { [A]: { amount: 60, categoryId: 'clothes' }, [B]: { amount: 45, categoryId: null } } });
  const s = M.monthSummary(M.lines(e), '2026-10', ids);
  assert.equal(s.total, 18500);
  assert.equal(s.shared, 8000);
  assert.equal(s.person[A].total, 6000 + 4000);
  assert.equal(s.person[B].total, 4500 + 4000);
  assert.equal(s.byCat.clothes.personal[A], 6000);
  assert.equal(s.byCat.c1.personal[B], 4500);
  assert.deepEqual(bal([e]), { [A]: 8500, [B]: -8500 });
});

test('split bill with nothing shared', () => {
  const e = exp({ amount: 105, usd: 105, parts: { [A]: { amount: 60 }, [B]: { amount: 45 } } });
  assert.equal(M.lines(e).length, 2);
  assert.deepEqual(bal([e]), { [A]: 4500, [B]: -4500 });
});

test('refund lowers the purchase month, not the refund month', () => {
  const e = exp({ refunds: [{ id: 'r', amount: 30, date: '2026-12-20', to: A }] });
  assert.equal(M.monthSummary(M.lines(e), '2026-10', ids).total, 7000);
  assert.equal(M.monthSummary(M.lines(e), '2026-12', ids).total, 0);
  assert.deepEqual(bal([e]), { [A]: 3500, [B]: -3500 });
});

test('refund that landed with the other person', () => {
  // A paid 100 shared, B got 100 back: B owes A everything.
  const e = exp({ refunds: [{ id: 'r', amount: 100, date: '2026-10-09', to: B }] });
  assert.deepEqual(bal([e]), { [A]: 10000, [B]: -10000 });
});

test('full refund nets to exactly zero (odd cents, custom split, INR, several refunds)', () => {
  for (let i = 0; i < 3000; i++) {
    const inr = i % 2, amount = Math.ceil(Math.random() * 1e6) / 100 + 0.03, rate = 83.37;
    const usd = M.toUSD(amount, inr ? 'INR' : 'USD', rate);
    const c = Math.round(amount * 100);
    const p1 = Math.floor(Math.random() * c) / 100, p2 = Math.floor(Math.random() * (c - Math.round(p1 * 100))) / 100;
    const e = exp({ amount, usd, currency: inr ? 'INR' : 'USD', rate });
    if (i % 3 === 0) e.parts = { [A]: { amount: p1 }, [B]: { amount: p2 } };
    else if (i % 3 === 1) e.split = { [A]: 35, [B]: 65 };
    assert.equal(M.netCents(e), M.toCents(usd));
    e.refunds = [];
    for (const x of M.billPieces(e)) {
      const first = Math.floor(Math.round(x.amount * 100) / 3) / 100;
      for (const amt of [first, M.refundable(e, x.part) - first]) if (amt > 0) e.refunds.push({ id: 'r' + e.refunds.length, amount: Math.round(amt * 100) / 100, to: A, part: x.part });
    }
    assert.equal(M.netCents(e), 0);
    assert.equal(M.refundsFit(e), true);
    const n = bal([{ ...e, refunds: e.refunds }]);
    assert.ok(Math.abs(n[A]) <= 1 && n[A] + n[B] === 0, JSON.stringify(n)); // at most a cent across partial refunds
  }
});

test('refund limits', () => {
  const e = exp({ refunds: [{ id: 'r', amount: 30, to: A }] });
  assert.equal(M.refundable(e), 70);
  assert.equal(M.refundable(e, null, 'r'), 100);
  assert.equal(M.refundsFit({ ...e, amount: 20, usd: 20 }), false);
  const split = exp({ parts: { [A]: { amount: 60 } }, refunds: [{ id: 'r', amount: 60, to: A, part: A }] });
  assert.equal(M.refundable(split, A), 0);
  assert.equal(M.refundable(split, 'shared'), 40);
  assert.equal(M.refundsFit({ ...split, parts: { [B]: { amount: 60 } } }), false);
});

test('project totals: whose budget it hits, net of refunds', () => {
  const es = [
    exp({ projectId: 'p', forWhom: A, amount: 40, usd: 40 }),
    exp({ projectId: 'p', date: '2026-11-02', refunds: [{ id: 'r', amount: 20, to: A }] }),
    exp({ projectId: 'other' }), exp({}),
  ].flatMap(M.lines);
  const s = M.projectSummary(es, 'p', '2026-11', ids);
  assert.equal(s.total, 12000);
  assert.equal(s.month, 8000);
  assert.deepEqual(s.person, { [A]: 8000, [B]: 4000 });
  assert.deepEqual(s.byMonth, { '2026-10': 4000, '2026-11': 8000 });
});
