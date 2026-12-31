// The Fitness tab: daily workouts and habits, the weekly barbell, check-ins, progress and the wedding fund.
// Carried over from Life OS. Every record is encrypted and synced like an expense.
//
// Records (one per person and day/week, so two phones rarely touch the same one):
//   lifePlan  { habits: { [memberId]: [...] }, goals, goalsFor, times }
//   lifeDay   { date, memberId, ticks: { gym: true } }        lifeLift { date, memberId, x: { bench: { w, r: [] } } }
//   lifeCheck { week, memberId, energy, weight, waist, win }  lifeWatch { date, memberId, at, minutes, kcal, kind, src }
//   fund      { goal, start, date }   and wedding deposits, which are ordinary `contribution`s with fund: 'wedding'

import * as store from './store.js';
import * as M from './model.js';
import * as P from './plan.js';
import * as W from './watch.js';

export function createLife(ctx) {
  const { esc, money, seg, sheetHead, openSheet, closeSheet, bindForm, toast, parseNum, newId, hid, members, nameOf, render, dateLabel, randomHex } = ctx;
  const S = { sub: 'today', date: null, who: null, ex: 'bench', open: false }; // date null = today, so it rolls over at midnight
  const today = () => M.todayISO();
  const date = () => S.date || today();
  const who = () => (store.get(S.who) ? S.who : ctx.meId());
  const fmt = (d, o = { weekday: 'long', month: 'short', day: 'numeric' }) => new Date(d + 'T12:00').toLocaleDateString(undefined, o);
  const short = d => fmt(d, { month: 'short', day: 'numeric' });

  // ---------- data ----------
  const plan = () => store.all('lifePlan')[0];
  const own = id => ['gym', ...(plan()?.habits?.[id] || []).filter(h => h !== 'gym')];
  const find = (type, id, k, v) => store.all(type).find(r => r.memberId === id && r[k] === v);
  const doneFn = id => {
    const days = new Map(store.all('lifeDay').filter(r => r.memberId === id).map(r => [r.date, r.ticks || {}]));
    return (d, h) => !!days.get(d)?.[h];
  };
  const weekOf = (id, mon) => P.week(mon, own(id), doneFn(id));
  const lifts = id => store.all('lifeLift').filter(r => r.memberId === id);
  const checks = id => store.all('lifeCheck').filter(r => r.memberId === id).sort((a, b) => a.week.localeCompare(b.week));

  // One save at a time, each starting from the latest copy, so quick taps never overwrite each other.
  let queue = Promise.resolve();
  function change(label, base, edit) {
    const job = queue.then(async () => {
      const id = await hid(label); // hashed, so Supabase can't tell what a record is about
      await store.save({ ...edit(store.get(id) || { ...base }), id, type: base.type });
    });
    queue = job.catch(() => {});
    return job.catch(e => { toast('That didn\'t save: ' + e.message, 4000); throw e; });
  }
  const setTick = (d, id, h, on) => change(`day:${d}:${id}`, { type: 'lifeDay', date: d, memberId: id }, r => ({ ...r, ticks: { ...r.ticks, [h]: on } }));

  // ---------- pieces ----------
  const TICK = '<i class="tick"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.5l4 4 8-9"/></svg></i>';
  const nav = (step, label) => `<div class="lf-nav"><button data-act="lf-move" data-d="${-step}" aria-label="Previous ${step > 1 ? 'week' : 'day'}">‹</button><b>${label}</b><button data-act="lf-move" data-d="${step}" aria-label="Next ${step > 1 ? 'week' : 'day'}">›</button></div>`;

  // Both scores are always visible, so you can see how the other one is doing.
  function people(mon) {
    return `<div class="lf-who" role="group" aria-label="Whose numbers">${members().map(m => {
      const w = weekOf(m.id, mon);
      return `<button data-act="lf-who" data-id="${m.id}" aria-pressed="${m.id === who()}"><b>${esc(m.name)}</b><small>${w.done} of ${w.total}</small></button>`;
    }).join('')}</div>`;
  }

  function barbell(w) {
    let s = '<rect x="4" y="52" width="352" height="7" rx="3" fill="#cfe5e2"/>', i = 0;
    for (const h in w.g) for (let k = 0; k < w.g[h]; k++, i++) {
      const on = k < w.d[h], { c, h: t } = P.H[h], a = 48 + i * 14;
      for (const x of [180 + a, 180 - a - 12]) s += `<rect x="${x}" y="${55.5 - t / 2}" width="12" height="${t}" rx="3" ${on ? `fill="${c}"` : 'fill="none" stroke="#ffffff90" stroke-width="1.3" stroke-dasharray="3 3"'}/>`;
    }
    return `<svg viewBox="0 0 360 111" role="img" aria-label="Barbell with ${w.done} of ${w.total} pairs of plates loaded">${s}<rect x="134" y="46" width="6" height="19" rx="2" fill="#cfe5e2"/><rect x="220" y="46" width="6" height="19" rx="2" fill="#cfe5e2"/></svg>`;
  }

  const setupCard = () => `<div class="card banner"><span><b>Set up fitness.</b> Import your plan file to bring over your goals, times and who does what, or choose by hand.</span>
    <div><label class="small primary btn-l">Import plan file<input type="file" accept=".json,application/json" id="lf-import" hidden></label><button class="small ghost" data-act="lf-plan">Choose by hand</button></div></div>`;

  // ---------- views ----------
  const VIEWS = {
    today() {
      const s = date(), t = today(), id = who(), mon = P.monday(s), w = weekOf(id, mon), is = doneFn(id), pl = P.planFor(s), list = P.due(s, own(id));
      const off = s > t, pre = mon < P.START, full = w.done === w.total, times = plan()?.times || {};
      const row = h => {
        const on = is(s, h);
        return `<button class="row lf-row ${on ? 'on' : ''}" data-act="lf-tick" data-h="${h}" aria-pressed="${on}" ${off ? 'disabled' : ''}>${TICK}
          <span class="row-main"><b>${esc(h === 'gym' ? pl[0] : P.H[h].n)}</b><small>${esc(times[h] || P.H[h].t)}. ${esc(P.H[h].min)}</small></span></button>`;
      };
      const sunday = P.dow(s) === 0;
      const rows = list.map(row);
      if (sunday) rows.push('<button class="row" data-act="lf-sub" data-v="checkin"><span class="row-main"><b>Weekly check-in</b><small>Energy, weight and waist. About a minute.</small></span><span class="chev">›</span></button>');
      if (sunday && +s.slice(8) < 8) rows.push('<button class="row" data-act="lf-sub" data-v="fund"><span class="row-main"><b>Update the wedding fund</b><small>First Sunday of the month. Log it even if it’s zero.</small></span><span class="chev">›</span></button>');
      const rest = Object.keys(w.g).filter(h => !list.includes(h));
      const watch = store.all('lifeWatch').filter(r => r.memberId === id && r.date === s).sort((a, b) => a.at.localeCompare(b.at));
      const n = P.setCount(s), log = find('lifeLift', id, 'date', s)?.x || {}, mine = lifts(id);
      return `
        <section class="card lf-hero">${nav(1, s === t ? 'Today, ' + short(s) : fmt(s))}
          <h2>${pre ? 'Practice week' : full ? 'Bar fully loaded' : `${w.done} of ${w.total} this week`}</h2>${barbell(w)}
          <p>${pre ? `Try it out. The real plan starts ${fmt(P.START)}.` : full ? 'Everything on this week’s list is done.' : 'Each thing you finish loads a pair of plates.'}</p></section>
        ${people(mon)}
        ${s !== t ? `<p class="hint">${off ? `Preview. You can check these off on ${fmt(s, { weekday: 'long' })}. ` : ''}<button class="link" data-act="lf-now">Back to today</button></p>` : ''}
        ${rows.length ? `<div class="list card">${rows.join('')}</div>` : '<section class="card"><b>Rest day</b><p class="hint">Nothing scheduled. Recovery is part of the plan.</p></section>'}
        ${!off && rest.length ? `<p class="hint">Catching up on something else? It counts on any day.</p>
          <div class="chips">${rest.map(h => `<button data-act="lf-tick" data-h="${h}" class="${is(s, h) ? 'on' : ''}" aria-pressed="${is(s, h)}">${P.H[h].n}${is(s, h) ? ' ✓' : ''}</button>`).join('')}</div>` : ''}
        ${watch.length ? `<section><h3>From Apple Watch</h3><div class="list card">${watch.map(r => `<div class="row"><span class="emoji">⌚</span>
          <span class="row-main"><b>${esc(r.kind || 'Workout')}</b><small>${new Date(r.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}${r.minutes ? ` · ${r.minutes} min` : ''}${r.kcal ? ` · ${r.kcal} cal` : ''}</small></span>
          <button class="x" data-act="lf-del-watch" data-id="${r.id}" aria-label="Delete this Watch workout">✕</button></div>`).join('')}</div></section>` : ''}
        ${pl ? `<details class="card" id="lf-weights" ${S.open ? 'open' : ''}><summary>Weights and reps (optional)</summary>
          ${!off && pl[1].split(' ').some(x => P.lastLift(mine, x, s) && !P.logged({ x: log }, x)) ? '<button class="secondary" data-act="lf-same">Same as last time</button>' : ''}<p class="hint">${n} sets of each${n === 2 ? ', kept easy' : ''}. Alternate two exercises and rest about 60 seconds.</p>
          ${pl[1].split(' ').map(x => {
            const e = P.E[x], l = P.lastLift(mine, x, s), c = log[x] || {}, u = e.sec ? 'sec' : 'reps', dis = off ? 'disabled' : '';
            const tip = l ? `Last: ${l.w != null && !e.sec ? `${l.w} lb × ` : ''}${l.r.filter(v => v != null).join(', ')}${e.sec ? ' sec' : ''}` : e.sec ? 'First time: hold with good form' : 'First time: pick a weight you can control';
            return `<div class="lf-ex" data-ex="${x}"><div class="sec-head"><b>${e.n}</b><small class="muted">${e.lo}–${e.hi} ${u}${e.side ? ' each side' : ''}</small></div>
              <small class="muted">${tip}${l && P.toppedOut(e, l) ? ` <b class="lf-up">${e.sec ? 'Hold longer today' : 'Go heavier today'}</b>` : ''}</small>
              <div class="lf-sets">${e.sec ? '' : `<label>Weight, lb<input data-k="w" inputmode="decimal" autocomplete="off" value="${c.w ?? ''}" placeholder="${l?.w ?? ''}" ${dis}></label>`}
              ${Array.from({ length: n }, (_, i) => `<label>Set ${i + 1}<input data-k="${i}" inputmode="numeric" autocomplete="off" value="${c.r?.[i] ?? ''}" placeholder="${u}" ${dis}></label>`).join('')}</div></div>`;
          }).join('')}
          <p class="hint">When every set hits the top number, move up a weight next time. Stop if you feel sharp or joint pain.</p></details>` : ''}
        ${watchSection()}`;
    },

    checkin() {
      const mon = P.monday(date()), id = who(), c = find('lifeCheck', id, 'week', mon) || {}, off = mon > today() ? 'disabled' : '';
      const prev = k => checks(id).filter(r => r.week < mon && r[k] != null).pop()?.[k];
      const num = (k, l) => `<label>${l}<input data-c="${k}" inputmode="decimal" autocomplete="off" value="${c[k] ?? ''}" placeholder="${prev(k) != null ? 'Last ' + prev(k) : ''}" ${off}></label>`;
      return `<section class="card">${nav(7, 'Week of ' + short(mon))}<p class="hint">One minute, once a week, on Sunday.</p></section>
        ${people(mon)}
        <section class="card" id="lf-check"><span class="lbl">Energy</span>
          <div class="lf-five" role="group" aria-label="Energy from 1, drained, to 5, great">${[1, 2, 3, 4, 5].map(i => `<button data-act="lf-energy" data-v="${i}" aria-pressed="${c.energy === i}" ${off}>${i}</button>`).join('')}</div>
          <div class="split-line"><span>Drained</span><span>Great</span></div>
          <div class="lf-sets">${num('weight', 'Weight, lb')}${num('waist', 'Waist, in')}</div>
          <label>Win of the week<textarea data-c="win" rows="2" maxlength="300" ${off}>${esc(c.win ?? '')}</textarea></label>
          <p class="hint">Weigh in on the same morning each week, before breakfast. Normal swings of a few pounds don’t mean much, so watch the trend.</p></section>`;
    },

    progress() {
      const id = who(), m0 = P.monday(today()), name = esc(nameOf(id)), is = doneFn(id), o = own(id);
      let cells = '', sum = 0, n = 0;
      for (let i = 0; i < 52; i++) {
        const m = P.addDays(P.START, i * 7), w = P.week(m, o, is), p = w.done / w.total;
        if (m < m0) { sum += p; n++; }
        if (i % 13 === 0) cells += `<span>Q${i / 13 + 1}</span>`;
        cells += `<i class="${m === m0 ? 'now' : ''}" title="${short(m)}: ${w.done} of ${w.total}"><u style="height:${p * 100}%"></u></i>`;
      }
      const early = m0 < P.START, w = weekOf(id, early ? P.START : m0);
      const mine = lifts(id), used = Object.values(P.E).filter(e => mine.some(l => P.logged(l, e.id)));
      if (used.length && !used.some(e => e.id === S.ex)) S.ex = used[0].id;
      const ex = P.E[S.ex], cs = checks(id), pts = k => cs.filter(c => c[k] != null).map(c => [c.week, c[k]]);
      const lift = mine.filter(l => P.logged(l, S.ex)).sort((a, b) => a.date.localeCompare(b.date)).map(l => [l.date, ex.sec ? Math.max(...l.x[S.ex].r.map(v => v || 0)) : l.x[S.ex].w]).filter(p => p[1] != null);
      const watch = store.all('lifeWatch').filter(r => r.memberId === id && P.monday(r.date) === m0), tot = k => watch.reduce((a, r) => a + (r[k] || 0), 0);
      const G = plan()?.goals, show = G && plan().goalsFor === id, q = today() < '2027' ? 0 : today() >= '2028' ? 3 : Math.floor((+today().slice(5, 7) - 1) / 3);
      const dl = i => `<dl class="lf-goals">${G[i][1].map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`;
      return `${people(m0)}
        <section class="card lf-hero"><h2>${n ? `${Math.round((sum / n) * 100)}% average so far` : '52 weeks to fill'}</h2><div class="lf-year" role="img" aria-label="Score for each week of 2027">${cells}</div><p>One block per week. The fuller it is, the more ${name} did.</p></section>
        <section class="card"><h3>${early ? 'What a week needs' : 'This week'}</h3>${Object.keys(w.g).map(h => `<div class="kv"><span>${P.H[h].n}</span><span>${early ? `${w.g[h]} a week` : `${w.d[h]} of ${w.g[h]}`}</span></div>`).join('')}
          ${watch.length ? `<div class="kv total"><span>⌚ Watch workouts</span><span>${watch.length}${tot('minutes') ? ` · ${tot('minutes')} min` : ''}${tot('kcal') ? ` · ${tot('kcal')} cal` : ''}</span></div>` : ''}</section>
        <section class="card"><h3>Weight</h3>${chart(pts('weight'), ' lb')}<h3>Waist</h3>${chart(pts('waist'), ' in')}<h3>Energy</h3>${chart(pts('energy'), ' of 5', [1, 5])}
          <h3>Strength</h3>${used.length ? `<select id="lf-ex" aria-label="Exercise">${used.map(e => `<option value="${e.id}" ${e.id === S.ex ? 'selected' : ''}>${e.n}</option>`).join('')}</select>${chart(lift, ex.sec ? ' sec' : ' lb')}` : '<p class="hint">Lifts show up here after the first workout you log.</p>'}</section>
        ${show ? `<section class="card"><div class="sec-head"><h3>Goals for ${esc(G[q][0])}</h3><button class="link" data-act="lf-goals">Edit</button></div>${dl(q)}
          <details><summary>Rest of the year</summary>${G.map((x, i) => (i === q ? '' : `<h3>${esc(x[0])}</h3>${dl(i)}`)).join('')}</details></section>` : ''}
        ${plan() ? '<button class="ghost" data-act="lf-plan">Who does which habits</button>' : ''}`;
    },

    fund() {
      const f = fund(), dep = deposits(), tot = fundTotal(), goal = M.toCents(f.goal || 0), left = Math.max(0, goal - tot), t = today();
      let line = 'Set a goal to see what to save each month.';
      if (goal && !left) line = `Goal of ${money(goal)} reached`;
      else if (goal) line = `${money(left)} to go of ${money(goal)}. ` + (f.date > t
        ? `Save about ${money(P.monthlyToGoal(left, t, f.date))} a month until ${fmt(f.date, { month: 'short', day: 'numeric', year: 'numeric' })}.`
        : f.date ? 'The target date has passed, so pick a new one.' : 'Add a target date for a monthly amount.');
      return `<section class="card hero"><small>Wedding fund</small><div class="big">${money(tot)}</div>
          ${goal ? `<div class="bar"><i style="width:${Math.min(100, (tot / goal) * 100).toFixed(1)}%"></i></div>` : ''}<p class="hint">${line}</p>
          <button class="primary" data-act="fund-add">＋ Add money</button><button class="ghost" data-act="fund-goal">${goal ? 'Change goal' : 'Set a goal'}</button></section>
        <p class="hint">Money added here also shows in the Money tab as moved to savings, so don’t enter the same transfer there.</p>
        <section><h3>History</h3>${dep.length ? `<div class="list card">${dep.map(k => `<button class="row" data-act="edit-contrib" data-id="${k.id}"><span class="emoji">💍</span>
          <span class="row-main"><b>${money(M.usdCents(k.amount, k.currency, k.rate))}</b><small>${esc(k.memberId === 'joint' ? 'Joint' : nameOf(k.memberId))} · ${dateLabel(k.date)}${k.note ? ' · ' + esc(k.note) : ''}</small></span><span class="chev">›</span></button>`).join('')}</div>` : '<p class="empty">Nothing added yet.</p>'}</section>`;
    },
  };

  // Trend line. The first and last dates and the latest value are written out.
  function chart(pts, unit, range) {
    if (!pts.length) return '<p class="hint">Nothing logged yet.</p>';
    const Wd = 340, v = pts.map(p => p[1]), t = d => +new Date(d + 'T12:00');
    let [a, b] = range || [Math.min(...v), Math.max(...v)];
    if (a === b) { a -= 1; b += 1; }
    const t0 = t(pts[0][0]), t1 = t(pts.at(-1)[0]), last = pts.at(-1), diff = Math.round((last[1] - pts[0][1]) * 10) / 10;
    const x = p => (t1 === t0 ? Wd / 2 : 10 + ((t(p[0]) - t0) / (t1 - t0)) * (Wd - 20)), y = p => 104 - ((p[1] - a) / (b - a)) * 92;
    return `<p class="lf-latest"><b>${last[1]}${unit}</b>${pts.length > 1 && !range ? ` <small class="muted">${diff > 0 ? '+' : ''}${diff} since ${short(pts[0][0])}</small>` : ''}</p>
      <div class="chart"><svg viewBox="0 0 ${Wd} 130" role="img" aria-label="Latest ${last[1]}${unit}"><line class="grid" x1="0" x2="${Wd}" y1="112" y2="112"/>
      <polyline class="line" points="${pts.map(p => `${x(p).toFixed(1)},${y(p).toFixed(1)}`).join(' ')}"/>${pts.map((p, i) => `<circle class="dot" r="${i === pts.length - 1 ? 5 : 2.5}" cx="${x(p).toFixed(1)}" cy="${y(p).toFixed(1)}"/>`).join('')}
      <text class="tick" x="0" y="127">${pts.length > 1 ? short(pts[0][0]) : ''}</text><text class="tick" x="${Wd}" y="127" text-anchor="end">${short(last[0])}</text></svg></div>`;
  }

  // One tap from the Home screen is all a day needs.
  function homeCard() {
    if (!plan()) return '';
    const t = today(), id = ctx.meId(), list = P.due(t, own(id)), is = doneFn(id);
    if (!list.length) return '';
    const w = weekOf(id, P.monday(t));
    return `<div class="list card">${list.map(h => `<button class="row lf-row ${is(t, h) ? 'on' : ''}" data-act="lf-quick" data-h="${h}" aria-pressed="${is(t, h)}">${TICK}
      <span class="row-main"><b>${esc(h === 'gym' ? `Workout: ${P.planFor(t)[0]}` : P.H[h].n)}</b><small>${is(t, h) ? `Done. ${w.done} of ${w.total} this week` : 'Tap when done'}</small></span></button>`).join('')}</div>`;
  }

  // ---------- plan and goals ----------
  async function importPlan(file) {
    let j;
    try { j = JSON.parse(await file.text()); } catch { j = null; }
    if (j?.app !== 'our-budget-plan' || !Array.isArray(j.goals)) return toast("That isn't a plan file.");
    const match = n => members().find(m => m.name.trim().toLowerCase().split(/\s+/)[0] === String(n).toLowerCase())?.id;
    const habits = {};
    for (const [n, hs] of Object.entries(j.people || {})) if (match(n)) habits[match(n)] = hs.filter(h => P.HABITS.includes(h));
    await change('plan', { type: 'lifePlan' }, r => ({ ...r, habits: { ...r.habits, ...habits }, goalsFor: match(j.goalsFor) || r.goalsFor || ctx.meId(), goals: j.goals, times: j.times || {} }));
    toast('Plan imported');
    if (Object.keys(habits).length < 2) planSheet(); // names didn't match: ask instead of guessing
  }

  function planSheet() {
    const p = plan() || {};
    openSheet(`${sheetHead('Who does what?')}<form id="f-lfplan"><p class="hint">Workouts are for both of you. Pick the extra habits for each person.</p>
      ${members().map(m => `<div class="field"><span class="lbl">${esc(m.name)}</span>${P.HABITS.slice(1).map(h => `<label class="check"><input type="checkbox" name="${h}_${m.id}" ${p.habits?.[m.id]?.includes(h) ? 'checked' : ''}> ${P.H[h].n}</label>`).join('')}</div>`).join('')}
      ${p.goals ? `<div class="field"><span class="lbl">Whose quarterly goals are these?</span>${seg('goalsFor', members().map(m => [m.id, m.name]), p.goalsFor)}</div>` : ''}
      <p class="err"></p><button class="primary">Save</button></form>`);
    bindForm('f-lfplan', async fd => {
      const habits = Object.fromEntries(members().map(m => [m.id, ['gym', ...P.HABITS.slice(1).filter(h => fd[`${h}_${m.id}`])]]));
      await change('plan', { type: 'lifePlan' }, r => ({ ...r, habits, ...(fd.goalsFor ? { goalsFor: fd.goalsFor } : {}) }));
      closeSheet();
    });
  }

  function goalsSheet() {
    openSheet(`${sheetHead('Quarterly goals')}<form id="f-goals"><p class="hint">One goal per line, like <i>Fitness: back to 3 days a week</i>.</p>
      ${plan().goals.map(([t, l], i) => `<label>${esc(t)}<textarea name="q${i}" rows="8">${esc(l.map(([a, b]) => `${a}: ${b}`).join('\n'))}</textarea></label>`).join('')}
      <p class="err"></p><button class="primary">Save</button></form>`);
    bindForm('f-goals', async fd => {
      const goals = plan().goals.map(([t], i) => [t, fd['q' + i].split('\n').map(x => x.trim()).filter(Boolean).map(x => {
        const k = x.indexOf(':');
        return k > 0 ? [x.slice(0, k).trim(), x.slice(k + 1).trim()] : ['Goal', x];
      })]);
      await change('plan', { type: 'lifePlan' }, r => ({ ...r, goals }));
      closeSheet();
      toast('Goals saved');
    });
  }

  // ---------- wedding fund ----------
  const fund = () => store.all('fund')[0] || {};
  const deposits = () => store.all('contribution').filter(k => k.fund === 'wedding').sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts);
  const fundTotal = () => M.toCents(fund().start || 0) + deposits().reduce((a, k) => a + M.usdCents(k.amount, k.currency, k.rate), 0);

  function fundGoalSheet() {
    const f = fund();
    openSheet(`${sheetHead('Wedding fund goal')}<form id="f-fgoal">
      <label>Goal (USD)<input name="goal" inputmode="decimal" required value="${f.goal ?? ''}"></label>
      <label>Already saved before using this (USD)<input name="start" inputmode="decimal" value="${f.start ?? ''}" placeholder="0.00"></label>
      <p class="hint">“Already saved” isn’t counted as this month’s savings.</p>
      <label>Target date<input type="date" name="date" value="${f.date ?? ''}"></label>
      <p class="err"></p><button class="primary">Save goal</button></form>`);
    bindForm('f-fgoal', async fd => {
      const goal = parseNum(fd.goal), start = fd.start ? parseNum(fd.start) : 0;
      if (!(goal > 0)) throw new Error('Enter a goal amount.');
      if (!(start >= 0)) throw new Error("The amount already saved doesn't look right.");
      await change('fund:wedding', { type: 'fund' }, r => ({ ...r, goal, start, date: fd.date || null }));
      closeSheet();
      toast('Goal saved');
    });
  }

  function depositSheet(existing) {
    const f = existing || { amount: '', currency: 'USD', memberId: ctx.meId(), date: today(), note: '' };
    openSheet(`${sheetHead(existing ? 'Wedding fund entry' : 'Add to the wedding fund')}<form id="f-dep">
      <div class="amount-row"><input name="amount" inputmode="decimal" placeholder="0.00" required value="${f.amount}" aria-label="Amount">${seg('currency', [['USD', '$ USD'], ['INR', '₹ INR']], f.currency)}</div>
      <div class="field"><span class="lbl">From</span>${seg('memberId', [...members().map(m => [m.id, m.name]), ['joint', 'Both equally']], f.memberId)}</div>
      <label>Date<input type="date" name="date" required value="${f.date}"></label>
      <label>Note<input name="note" maxlength="60" value="${esc(f.note)}"></label>
      <p class="err"></p><button class="primary">${existing ? 'Save changes' : 'Add to the fund'}</button>
      ${existing ? '<button type="button" class="danger" id="dep-del">Delete</button>' : ''}</form>`);
    document.getElementById('dep-del')?.addEventListener('click', async () => {
      if (!confirm('Delete this entry?')) return;
      await store.remove(existing);
      closeSheet();
    });
    bindForm('f-dep', async fd => {
      const amt = parseNum(fd.amount);
      if (!(amt > 0)) throw new Error('Enter an amount.');
      const rate = existing?.currency === fd.currency ? existing.rate : ctx.rate();
      await store.save({ ...(existing || { id: newId('ctb'), type: 'contribution', fund: 'wedding', accountId: null }), amount: Math.round(amt * 100) / 100, currency: fd.currency, rate, memberId: fd.memberId, date: fd.date, note: fd.note.trim() });
      closeSheet();
      toast(existing ? 'Saved' : 'Added to the fund');
    });
  }

  // ---------- Apple Watch ----------
  const myLink = () => store.all('watchLink').find(r => r.memberId === ctx.meId());

  function watchSection() {
    if (!ctx.sync()) return '';
    return `<button class="card owe" data-act="lf-watch"><span>⌚ Apple Watch</span><span class="muted">${myLink() ? 'Connected ›' : 'Connect ›'}</span></button>`;
  }

  function watchSheet() {
    const l = myLink();
    if (!l) {
      openSheet(`${sheetHead('Connect Apple Watch')}
        <p>When you finish a workout on your Watch, your iPhone tells the app and today’s workout gets checked off.</p>
        <p class="hint">Until you next open the app on this phone, the workout’s time (and minutes and calories, if you add them) waits unencrypted in your Supabase. Then it’s encrypted and the waiting copy is deleted. The link can only add workouts. It can’t read anything.</p>
        <p class="hint">First do the Supabase part once, from “Apple Watch” in the README. Then each of you connects on your own phone.</p>
        <p class="err" id="w-err"></p><button class="primary" id="w-on">Create my link</button>`);
      document.getElementById('w-on').addEventListener('click', async e => {
        e.target.disabled = true;
        try {
          const token = randomHex(24);
          await W.addLink(ctx.sync(), ctx.meId(), token);
          await change('watchlink:' + ctx.meId(), { type: 'watchLink', memberId: ctx.meId() }, r => ({ ...r, token }));
          watchSheet();
        } catch (x) { document.getElementById('w-err').textContent = x.message; e.target.disabled = false; }
      });
      return;
    }
    openSheet(`${sheetHead('Your Apple Watch link')}
      <textarea readonly rows="3" class="code" id="w-link">${esc(W.linkFor(ctx.sync(), l.token))}</textarea>
      <button class="primary" data-act="lf-copy">Copy my link</button>
      <h3>On this iPhone</h3><ol class="steps">
        <li>Open <b>Shortcuts</b> → <b>Automation</b> → <b>＋</b> → <b>Apple Watch Workout</b>.</li>
        <li>Choose the workout types that should count (such as strength training and core), then <b>Ends</b> and <b>Run Immediately</b>.</li>
        <li>Make a <b>new blank automation</b>, add <b>Get Contents of URL</b>, and paste your link.</li>
        <li>Tap ▶ to test it. If it asks about sending data, choose <b>Always Allow</b>. Then come back here and tap Check now.</li></ol>
      <button class="secondary" data-act="lf-check-now">Check now</button>
      <details><summary>Also bring in minutes and calories</summary><ol class="steps">
        <li>Install the free app <b>Actions</b> by Sindre Sorhus from the App Store (it needs iOS 26).</li>
        <li>In the same automation, below the first action, add its <b>Find Workout</b> action. Sort by newest and limit it to 1.</li>
        <li>Add a second <b>Get Contents of URL</b> with the same link. Open its options and set Method to <b>POST</b> and Request Body to <b>JSON</b>.</li>
        <li>Add three <b>Text</b> fields named exactly <b>min</b>, <b>kcal</b> and <b>type</b>, and fill them with the workout’s duration, active calories and type.</li></ol>
        <p class="hint">iPhones don’t share health data while locked. If your phone is locked when you finish, the workout is still checked off, just without the numbers.</p></details>
      <button class="danger" id="w-off">Disconnect</button>`);
    document.getElementById('w-off').addEventListener('click', async () => {
      if (!confirm('Disconnect this Apple Watch? Workouts already added stay.')) return;
      try { await W.removeLink(ctx.sync(), l.token); await store.remove(l); closeSheet(); toast('Disconnected'); } catch (x) { toast(x.message, 5000); }
    });
  }

  // Bring in this person's waiting workouts: encrypt, sync, and only then delete the readable copies.
  let importing = null;
  function importWatch() {
    if (!ctx.sync() || !myLink()) return Promise.resolve(0);
    return (importing ||= (async () => {
      const rows = await W.waiting(ctx.sync(), ctx.meId());
      const id = ctx.meId();
      let added = 0;
      for (const r of rows) {
        const have = store.all('lifeWatch').filter(x => x.memberId === id);
        if (have.some(x => x.src?.includes(r.id)) || store.exists(await hid('watch:' + r.id))) continue;
        const d = M.todayISO(new Date(r.at)), extra = { minutes: P.parseMinutes(r.minutes), kcal: P.parseKcal(r.kcal), kind: r.kind || null };
        const details = extra.minutes || extra.kcal || extra.kind;
        // The numbers arrive as a second message right after "workout ended": add them to that one.
        const first = details && have.find(x => !x.minutes && !x.kcal && Math.abs(new Date(x.at) - new Date(r.at)) < 10 * 60e3);
        if (first) await store.save({ ...first, ...extra, src: [...first.src, r.id] });
        else {
          await change('watch:' + r.id, { type: 'lifeWatch' }, x => ({ ...x, memberId: id, date: d, at: r.at, ...extra, src: [r.id] }));
          await setTick(d, id, 'gym', true);
          added++;
        }
      }
      if (rows.length) { await store.sync(); await W.clear(ctx.sync(), rows.map(r => r.id)); }
      if (added) toast(added === 1 ? '⌚ Workout added from your Watch' : `⌚ ${added} workouts added from your Watch`, 3500);
      return added;
    })().finally(() => { importing = null; }));
  }

  // ---------- wiring ----------
  const go = f => d => { f(d); render(); };
  const actions = {
    'lf-sub': d => { S.sub = d.v; S.date = null; render(); window.scrollTo(0, 0); },
    'lf-move': go(d => { const n = P.addDays(date(), Number(d.d)); S.date = n === today() ? null : n; }),
    'lf-now': go(() => { S.date = null; }),
    'lf-who': go(d => { S.who = d.id; }),
    'lf-tick': d => { const s = date(), id = who(); return setTick(s, id, d.h, !doneFn(id)(s, d.h)); },
    // From the Home screen: always today, always you.
    'lf-quick': d => setTick(today(), ctx.meId(), d.h, !doneFn(ctx.meId())(today(), d.h)),
    // Copies last session's numbers into the exercises you haven't filled in yet.
    'lf-same': () => {
      const s = date(), id = who(), n = P.setCount(s);
      return change(`lift:${s}:${id}`, { type: 'lifeLift', date: s, memberId: id }, rec => {
        const x = { ...rec.x };
        for (const ex of P.planFor(s)[1].split(' ')) {
          const l = P.lastLift(lifts(id), ex, s);
          if (l && !P.logged({ x }, ex)) x[ex] = { w: l.w, r: Array.from({ length: n }, (_, i) => l.r[i] ?? l.r.filter(v => v != null).at(-1)) };
        }
        return { ...rec, x };
      });
    },
    'lf-energy': d => { const w = P.monday(date()), id = who(); return change(`check:${w}:${id}`, { type: 'lifeCheck', week: w, memberId: id }, r => ({ ...r, energy: Number(d.v) })); },
    'lf-plan': planSheet,
    'lf-goals': goalsSheet,
    'fund-goal': fundGoalSheet,
    'fund-add': () => depositSheet(),
    'lf-watch': watchSheet,
    'lf-copy': async () => {
      const t = document.getElementById('w-link');
      try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand('copy'); }
      toast('Link copied');
    },
    'lf-check-now': () => importWatch().then(n => { if (!n) toast('Nothing new yet. Run the Shortcut once, then try again.', 4000); }, e => toast(e.message, 5000)),
    'lf-del-watch': async d => { if (confirm('Delete this Watch workout? The check mark stays.')) await store.remove(store.get(d.id)); },
  };

  // Numbers save by themselves when you leave a box, or shortly after you stop typing.
  function wire(root) {
    let soon;
    root.querySelector('#lf-weights')?.addEventListener('toggle', e => { S.open = e.target.open; });
    const s = date(), id = who(), mon = P.monday(s); // fixed now, so a late save can't land on another day
    root.addEventListener('input', e => {
      const el = e.target;
      if (!el.dataset.k && !el.dataset.c) return;
      clearTimeout(soon);
      soon = setTimeout(() => { if (el.isConnected) saveField(el); }, 700);
    });
    root.addEventListener('change', e => {
      const el = e.target;
      if (el.id === 'lf-import') { if (el.files[0]) importPlan(el.files[0]); el.value = ''; return; }
      if (el.id === 'lf-ex') { S.ex = el.value; el.blur(); return render(); }
      if (el.dataset.k || el.dataset.c) { clearTimeout(soon); saveField(el); }
    });
    const read = el => {
      const raw = el.value.trim();
      if (!raw) return null;
      const n = Number(raw.replace(/,/g, ''));
      if (!(n >= 0) || n > 9999) { toast('Use a number there, such as 25.'); return undefined; }
      return n;
    };
    function saveField(el) {
      if (el.dataset.c) {
        const k = el.dataset.c, v = k === 'win' ? el.value.trim() : read(el);
        if (v === undefined) return;
        return change(`check:${mon}:${id}`, { type: 'lifeCheck', week: mon, memberId: id }, r => ({ ...r, [k]: v })).catch(() => {});
      }
      const box = el.closest('.lf-ex'), ex = box.dataset.ex, inputs = [...box.querySelectorAll('input')], vals = inputs.map(read);
      if (vals.includes(undefined)) return;
      const r = [];
      let w = null;
      inputs.forEach((x, i) => { if (x.dataset.k === 'w') w = vals[i]; else r[+x.dataset.k] = vals[i]; });
      // Reps typed without a weight use last time's, which is what the box shows in grey.
      if (w === null && !P.E[ex].sec && r.some(v => v != null)) w = P.lastLift(lifts(id), ex, s)?.w ?? null;
      return change(`lift:${s}:${id}`, { type: 'lifeLift', date: s, memberId: id }, rec => ({ ...rec, x: { ...rec.x, [ex]: { w, r } } })).catch(() => {});
    }
  }

  const SUBS = [['today', 'Today'], ['checkin', 'Check-in'], ['progress', 'Progress'], ['fund', 'Wedding']];
  return {
    actions, wire, importWatch, depositSheet, homeCard,
    view: () => `<div class="chips lf-subs">${SUBS.map(([v, l]) => `<button data-act="lf-sub" data-v="${v}" class="${S.sub === v ? 'on' : ''}">${l}</button>`).join('')}</div>${plan() ? '' : setupCard()}${VIEWS[S.sub]()}`,
    reset() { Object.assign(S, { sub: 'today', date: null, who: null }); },
  };
}
