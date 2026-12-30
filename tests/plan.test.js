import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/plan.js';

const all = P.HABITS;
test('weekly targets change on the planned dates', () => {
  assert.deepEqual(P.goals('2027-01-04', all), { gym: 5, guitar: 2, camera: 1 });
  assert.deepEqual(P.goals('2027-02-01', all), { gym: 5, guitar: 2, camera: 1, career: 1 });
  assert.deepEqual(P.goals('2027-06-28', all), { gym: 3, guitar: 2, camera: 1, career: 1 });
  assert.deepEqual(P.goals('2027-06-28', ['gym']), { gym: 3 });
});
test('a week counts each habit up to its target', () => {
  const w = P.week('2027-01-04', all, (d, h) => h === 'camera' || (h === 'gym' && d <= '2027-01-06'));
  assert.equal(w.done, 3 + 1);
  assert.equal(w.total, 8);
  assert.equal(w.d.camera, 7);
});
test('exercises in the plan all exist', () => {
  for (const [, ids] of [...Object.values(P.FIVE), ...Object.values(P.THREE)]) for (const id of ids.split(' ')) assert.ok(P.E[id], id);
});
test('last session and when to go heavier', () => {
  const ls = [{ date: '2027-01-04', x: { bench: { w: 25, r: [12, 12] } } }, { date: '2027-01-11', x: { bench: { w: 25, r: [null, null] } } }];
  assert.equal(P.lastLift(ls, 'bench', '2027-01-18').date, '2027-01-04');
  assert.equal(P.lastLift(ls, 'bench', '2027-01-04'), undefined);
  assert.equal(P.toppedOut(P.E.bench, { r: [12, 12] }), true);
  assert.equal(P.toppedOut(P.E.bench, { r: [12, 11] }), false);
});
test('Watch numbers in any format', () => {
  for (const [a, b] of [['32 min', 32], ['1 hr 5 min', 65], ['0:32:10', 32], ['1:05:00', 65], ['32:10', 32], ['1920', 32], ['1,920 s', 32], ['45', 45], ['31.6', 32], ['', null], ['abc', null]]) assert.equal(P.parseMinutes(a), b, a);
  for (const [a, b] of [['210 kcal', 210], ['1,210.4 cal', 1210], ['880 kJ', 210], ['', null], ['x', null]]) assert.equal(P.parseKcal(a), b, a);
});
test('monthly amount to reach the fund goal', () => {
  assert.equal(P.monthlyToGoal(1000000, '2027-01-10', '2027-05-10'), 250000);
  assert.equal(P.monthlyToGoal(1000000, '2027-01-10', '2027-01-20'), 1000000);
});
