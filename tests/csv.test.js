import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/csv.js';
import * as M from '../js/model.js';

const T = '2027-01-02';
const people = [{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Sam Lee' }];

test('spreadsheet with a summary above the header', () => {
  const { rows, problems, flipped } = C.readExpenses([
    'Still to mark,0,,,', 'November total,"$1,145.96",,,', ',,,,',
    'Expense,Amount,For,Paid by,Month,Category,Card,Date',
    '"Costco, big run","$1,341.38",Both,Alex,Nov,Groceries,Chase credit,11/17/2026',
    'Costco return,-$38.01,Both,Alex,Nov,Groceries,Chase credit,2026-11-17',
    'Car payment (CARI MI),$615.76,Alex,Alex,Dec,Other,Chase debit,', '',
  ].join('\r\n'), T);
  assert.equal(problems.length, 0);
  assert.equal(flipped, false);
  assert.deepEqual(rows.map(r => [r.desc, r.amount, r.date, r.exactDate, r.skip]), [
    ['Costco, big run', 1341.38, '2026-11-17', true, null],
    ['Costco return', -38.01, '2026-11-17', true, null],
    ['Car payment (CARI MI)', 615.76, '2026-12-01', false, null],
  ]);
});

test('bank downloads: negative purchases, debit/credit columns, card payments', () => {
  const chase = C.readExpenses('Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n12/05/2026,12/06/2026,COSTCO,Groceries,Sale,-50.00,\n12/06/2026,12/07/2026,UBER,Travel,Sale,-20.01,\n12/07/2026,12/08/2026,COSTCO,Groceries,Return,10.00,\n12/10/2026,12/10/2026,Payment Thank You-Mobile,,Payment,500.00,', T);
  assert.equal(chase.flipped, true);
  assert.deepEqual(chase.rows.map(r => r.amount), [50, 20.01, -10, -500]);
  assert.deepEqual(chase.rows.map(r => !!r.skip), [false, false, false, true]);
  const cap = C.readExpenses('Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit\n2026-12-01,2026-12-02,1234,CINEMA,Entertainment,56.45,\n2026-12-03,2026-12-04,1234,CINEMA,Entertainment,,5.00', T);
  assert.deepEqual(cap.rows.map(r => [r.amount, r.card]), [[56.45, ''], [-5, '']]);
  const checking = C.readExpenses('Details,Posting Date,Description,Amount,Type,Balance\nDEBIT,12/01/2026,OGE,-72.77,ACH_DEBIT,1\nDEBIT,12/01/2026,ATT,-72.81,ACH_DEBIT,1\nCREDIT,12/15/2026,PAYROLL,2000.00,ACH_CREDIT,1', T);
  assert.deepEqual(checking.rows.map(r => r.skip), [null, null, 'Money in']);
});

test('bad lines are reported, never guessed', () => {
  const { rows, problems } = C.readExpenses('Description,Amount,Date,Month\nA,abc,12/1/2026,\nB,5,13/45/2026,\nC,5,,\nD,5,1/9/2027,\nE,5,12/1/2026,Nov\nF,0,12/1/2026,\nG,5,2/30/2026,\nOK,5,12/1/2026,Dec', T);
  assert.deepEqual(rows.map(r => r.desc), ['OK']);
  assert.deepEqual(problems.map(p => [p.line, p.desc]), [[2, 'A'], [3, 'B'], [4, 'C'], [5, 'D'], [6, 'E'], [7, 'F'], [8, 'G']]);
  assert.throws(() => C.readExpenses('hello\nworld', T), /header row/);
  assert.throws(() => C.readExpenses('Description,Amount\nA,1', T), /Date or Month/);
});

test('amounts, months and names', () => {
  assert.deepEqual(['$1,234.50', '-$10.81', '−10.81', '(10.81)', '₹2,500', '', '1-2'].map(C.parseAmount), [1234.5, -10.81, -10.81, -10.81, 2500, null, null]);
  assert.deepEqual(['Nov', 'January', 'Dec 2025', '2026-11', 'Foo'].map(m => C.parseMonth(m, T)), ['2026-11', '2027-01', '2025-12', '2026-11', null]);
  assert.deepEqual(['both', 'ALEX', 'Sam', 'sam lee', 'Chris'].map(n => C.matchPerson(n, people)), ['shared', 'a', 'b', 'b', null]);
});

test('two equal bills are both kept, and the same file gives the same keys', () => {
  const row = { date: '2026-12-01', desc: 'OG&E', amount: 72.77, currency: 'USD' };
  const k = C.rowKeys([row, { ...row }]);
  assert.notEqual(k[0], k[1]);
  assert.deepEqual(C.rowKeys([row, { ...row }]), k);
});

test('something typed in by hand is matched once', () => {
  const r = { date: '2026-12-01', exactDate: false, usd: 72.77 };
  const e = { id: 'x', date: '2026-12-20', usd: 72.77 };
  assert.deepEqual(C.findLikelyCopies([r, r], [e]), [e, null]);
  assert.deepEqual(C.findLikelyCopies([{ ...r, exactDate: true }], [e]), [null]);
});

test('a shared return lowers the month and what the other person owes', () => {
  const x = o => ({ id: 'e', date: '2026-11-17', paidBy: 'a', forWhom: 'shared', split: null, categoryId: 'c', ...o });
  const l = [x({ usd: 100 }), x({ usd: -38.01 })].flatMap(M.lines);
  assert.equal(M.monthSummary(l, '2026-11', ['a', 'b']).total, 6199);
  const net = M.balances(l, [], ['a', 'b']);
  assert.equal(net.a + net.b, 0);
  assert.ok(Math.abs(net.a - 3099.5) <= 0.5);
});
