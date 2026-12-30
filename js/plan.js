// The 2027 plan, carried over from Life OS, and the math behind the weekly barbell. No screens here.
// To change the routine, edit this file. Personal goals and times are NOT here (this repo is public):
// they're imported into the app and encrypted like everything else.
// Dates are 'YYYY-MM-DD'. Weeks start on Monday.

import { todayISO } from './model.js';

export const START = '2027-01-04', THREE_DAY = '2027-06-28', CAREER = '2027-02-01';
export const HABITS = ['gym', 'guitar', 'camera', 'career'];

const X=(id,n,lo,hi,o={})=>({id,n,lo,hi,...o}), sec={sec:1}, side={side:1};
export const E={bench:X('bench','Bench press',8,12),press:X('press','Seated shoulder press',8,12),lateral:X('lateral','Lateral raise',12,15),tri:X('tri','Overhead triceps extension',10,12),
squat:X('squat','Goblet squat',8,12),rdl:X('rdl','Romanian deadlift',8,12),calf:X('calf','Standing calf raise',12,15),plank:X('plank','Plank',30,45,sec),
row:X('row','One-arm row',8,12,side),rear:X('rear','Rear delt fly',12,15),curl:X('curl','Biceps curl',10,12),
lunge:X('lunge','Reverse lunge',8,12,side),thrust:X('thrust','Hip thrust on bench',8,12),step:X('step','Step-up',8,12,side),splank:X('splank','Side plank',20,30,{sec:1,side:1})};
export const FIVE={1:['Chest and shoulders','bench press lateral tri'],2:['Legs','squat rdl calf plank'],3:['Back and biceps','row rear curl'],4:['Legs and core','lunge thrust step splank'],5:['Full upper body','bench row lateral']};
export const THREE={1:['Full body A','squat bench row plank'],3:['Full body B','rdl press curl splank'],5:['Full body C','lunge bench row lateral']};
export const H = {
  gym: { n: 'Workout', c: '#ff4a36', h: 96, t: '30 min', min: 'Rough day? 10 minutes counts.' },
  guitar: { n: 'Guitar', c: '#ffd93b', h: 76, t: '10 min', min: 'Rough day? One chord counts.' },
  camera: { n: 'Camera', c: '#ffffff', h: 60, t: '30 min', min: 'Rough day? One photo counts.' },
  career: { n: 'Career', c: '#14161c', h: 46, t: '30 min learning', min: 'Rough day? One page counts.' },
};
const D = s => new Date(s + 'T12:00:00');
export const dow = s => D(s).getDay(); // 0 = Sunday
export const addDays = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return todayISO(d); };
export const monday = s => addDays(s, -((dow(s) + 6) % 7));
export const planFor = s => (monday(s) < THREE_DAY ? FIVE : THREE)[dow(s)];
export const setCount = s => (s < CAREER ? 2 : 3); // two easy sets in January, then three

// How many times a week each habit is due, for a person with the habits in `own`.
export function goals(mon, own) {
  const g = { gym: mon < THREE_DAY ? 5 : 3, guitar: 2, camera: 1, ...(mon >= CAREER ? { career: 1 } : {}) };
  return Object.fromEntries(Object.entries(g).filter(([h]) => own.includes(h)));
}

export function due(s, own) {
  const w = dow(s), r = [];
  if (planFor(s)) r.push('gym');
  if (w === 2 || w === 4) r.push('guitar');
  if (w === 6) r.push('camera');
  if (w === 3 && s >= CAREER) r.push('career');
  return r.filter(h => own.includes(h));
}

// `done(date, habit)` says whether something was checked off. Extra times don't add extra plates.
export function week(mon, own, done) {
  const g = goals(mon, own), d = {};
  let n = 0, total = 0;
  for (const h in g) {
    d[h] = 0;
    for (let i = 0; i < 7; i++) if (done(addDays(mon, i), h)) d[h]++;
    n += Math.min(d[h], g[h]);
    total += g[h];
  }
  return { g, d, done: n, total };
}

const hasReps = l => l?.r?.some(v => v != null);
export const logged = (rec, ex) => hasReps(rec.x?.[ex]);
// The most recent session of an exercise before `date`. `lifts` = [{ date, x: { [exercise]: { w, r: [] } } }]
export function lastLift(lifts, ex, date) {
  const l = lifts.filter(x => x.date < date && logged(x, ex)).sort((a, b) => a.date.localeCompare(b.date)).pop();
  return l && { date: l.date, ...l.x[ex] };
}
export const toppedOut = (e, l) => { const r = l.r.filter(v => v != null); return r.length > 1 && r.every(v => v >= e.hi); };

// "32 min", "1 hr 5 min", "0:32:10", "32:10", "1920 s" or a plain number → minutes.
export function parseMinutes(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/,/g, '');
  if (!s) return null;
  let m = s.match(/^(\d+):(\d{1,2}):(\d{1,2})/);
  if (m) return Math.round(+m[1] * 60 + +m[2] + m[3] / 60);
  m = s.match(/^(\d+):(\d{1,2})$/);
  if (m) return Math.round(+m[1] + m[2] / 60);
  const unit = re => Number(s.match(re)?.[1] || 0);
  const t = unit(/([\d.]+)\s*h/) * 60 + unit(/([\d.]+)\s*m/) + unit(/([\d.]+)\s*s/) / 60;
  if (t) return Math.round(t);
  const n = parseFloat(s);
  if (!(n > 0)) return null;
  return Math.round(n > 240 ? n / 60 : n); // a bare number this big can only be seconds
}
export function parseKcal(v) {
  const s = String(v ?? '').toLowerCase().replace(/,/g, '');
  const n = parseFloat(s.match(/[\d.]+/)?.[0]);
  if (!(n > 0)) return null;
  return Math.round(/kj/.test(s) ? n / 4.184 : n);
}

// What to save to reach the goal: whole months left, at least one.
export function monthlyToGoal(leftCents, today, date) {
  const a = D(today), b = D(date);
  const mo = Math.max(1, (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() - (b.getDate() < a.getDate() ? 1 : 0));
  return Math.ceil(leftCents / 100 / mo) * 100;
}
