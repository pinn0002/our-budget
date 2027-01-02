import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';

const cats = [{ id: 'rent', limits: { shared: 2400, a: 50 } }, { id: 'food', limits: { shared: 600.5 } }, { id: 'fun' }];

test('the monthly limit wins over category limits', () => {
  assert.equal(M.sharedLimit({ monthLimit: 3000 }, cats), 300000);
});

test('without a monthly limit, shared category limits are added up', () => {
  assert.equal(M.sharedLimit({}, cats), 300050);
  assert.equal(M.sharedLimit({ monthLimit: null }, cats), 300050);
  assert.equal(M.sharedLimit(undefined, []), 0);
});

test('quick categories: most used first, automatic ones ignored, gaps filled', () => {
  const e = (categoryId, recurringId) => ({ categoryId, recurringId });
  const used = [e('fun'), e('fun'), e('food'), e('rent', 'r1'), e('rent', 'r1'), e('rent', 'r1'), e('hidden')];
  assert.deepEqual(M.quickCategories(used, ['rent', 'food', 'fun'], null, 2), ['fun', 'food']);
  assert.deepEqual(M.quickCategories(used, ['rent', 'food', 'fun'], null, 3), ['fun', 'food', 'rent']);
});

test('quick categories always include the selected one', () => {
  assert.deepEqual(M.quickCategories([], ['rent', 'food', 'fun'], 'fun', 2), ['rent', 'fun']);
  assert.deepEqual(M.quickCategories([], ['rent', 'food'], 'gone', 2), ['rent', 'food']);
});

// ---------- percentage plans ----------
const ids = ['a', 'b'];
const A = { from: '2027-01', need: 30, want: 10, invest: 10, save: 50 }, B = { from: '2027-01', need: 35, want: 15, invest: 50, save: 0 };
const base = {
  memberIds: ids, month: '2027-01', income: 400000,
  lines: [
    { date: '2027-01-01', usd: 2000, categoryId: 'rent', forWhom: 'shared' },
    { date: '2027-01-02', usd: 100, categoryId: 'fun', forWhom: 'shared', split: { a: 60, b: 40 } },
    { date: '2027-01-03', usd: 50, categoryId: 'fun', forWhom: 'a' },
    { date: '2027-01-04', usd: -20, categoryId: 'fun', forWhom: 'a' },
    { date: '2026-12-31', usd: 999, categoryId: 'rent', forWhom: 'a' },
  ],
  contributions: [
    { date: '2027-01-02', memberId: 'joint', amount: 600.01, currency: 'USD', accountId: 'stocks' },
    { date: '2027-01-02', memberId: 'a', amount: 9000, currency: 'INR', rate: 90, accountId: 'bank' },
    { date: '2026-12-30', memberId: 'a', amount: 500, currency: 'USD', accountId: 'bank' },
  ],
  kindOf: c => (c === 'rent' ? 'need' : 'want'), savedAs: k => (k.accountId === 'bank' ? 'save' : 'invest'),
};

test('a plan compares targets with this person\'s share of the month', () => {
  const p = M.planProgress({ ...base, plan: A, memberId: 'a' });
  assert.deepEqual(p.target, { need: 120000, want: 40000, invest: 40000, save: 200000 });
  assert.deepEqual(p.actual, { need: 100000, want: 9000, invest: 30001, save: 10000 });
  assert.equal(p.left, 51000);
  assert.equal(p.combined, false);
});

test('without a savings part, all money put away counts toward investments', () => {
  const p = M.planProgress({ ...base, plan: B, memberId: 'b', contributions: [...base.contributions, { date: '2027-01-05', memberId: 'b', amount: 100, currency: 'USD', accountId: 'bank' }] });
  assert.equal(p.combined, true);
  assert.deepEqual(p.actual, { need: 100000, want: 4000, invest: 40000, save: 0 });
});

test('joint money is shared out to the last cent', () => {
  const one = { ...base, contributions: [base.contributions[0]] };
  const got = ids.map(id => M.planProgress({ ...one, plan: A, memberId: id }).actual.invest);
  assert.equal(got[0] + got[1], 60001);
});

test('plans start in their month, and a change leaves earlier months alone', () => {
  const versions = M.withPlanVersion([A], { ...B, from: '2027-03' });
  assert.equal(M.planFor({ versions }, '2026-12'), null);
  assert.equal(M.planFor({ versions }, '2027-02').save, 50);
  assert.equal(M.planFor({ versions }, '2027-04').save, 0);
  assert.equal(M.withPlanVersion(versions, { ...A, from: '2027-03' }).length, 2);
  assert.equal(M.planFor(undefined, '2027-01'), null);
});

test('categories are sorted into essentials and wants until you choose', () => {
  assert.equal(M.categoryKind({ name: 'Groceries' }), 'need');
  assert.equal(M.categoryKind({ name: 'Water bill', group: 'Housing & utilities' }), 'need');
  assert.equal(M.categoryKind({ name: 'Dining out' }), 'want');
  assert.equal(M.categoryKind({ name: 'Groceries', kind: 'want' }), 'want');
  assert.equal(M.categoryKind(undefined), 'want');
});
