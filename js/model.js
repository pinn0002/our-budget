// Pure money math. All calculations are in integer cents (USD) to avoid rounding drift.

export const toCents = n => Math.round(Number(n) * 100);
export const monthOf = date => date.slice(0, 7);

export function todayISO(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

// INR per 1 USD. USD amounts pass through.
export function toUSD(amount, currency, rate) {
  return currency === 'INR' ? Math.round((amount / rate) * 100) / 100 : Math.round(amount * 100) / 100;
}

// How much of an expense each member is responsible for, in cents.
export function shares(exp, memberIds) {
  const total = toCents(exp.usd);
  // A refund line is split exactly like the purchase it undoes, so a full refund nets to zero for both.
  if (total < 0) {
    const pos = shares({ ...exp, usd: -exp.usd }, memberIds);
    return Object.fromEntries(Object.entries(pos).map(([id, c]) => [id, c === 0 ? 0 : -c]));
  }
  if (exp.forWhom !== 'shared') return { [exp.forWhom]: total };
  const out = {};
  let assigned = 0;
  memberIds.forEach((id, i) => {
    if (i === memberIds.length - 1) { out[id] = total - assigned; return; }
    const pct = exp.split?.[id] ?? 100 / memberIds.length;
    out[id] = Math.round((total * pct) / 100);
    assigned += out[id];
  });
  return out;
}

// ---------- split bills and refunds ----------
//
// Both live as optional fields on the expense, so older records need no changes:
//   parts:   { [memberId]: { amount, categoryId|null } }   each person's own items, tax included.
//            Whatever is left of the bill is shared 50/50.
//   refunds: [{ id, amount, date, to, part, note }]        in the expense's currency.
//            `to` got the money back; `part` ('shared' or a member id) is only set for split bills.

const cents2 = n => Math.round(Number(n) * 100);

// The pieces of a bill: [{ part, amount, cents (USD), forWhom, categoryId, split }]. USD cents add up exactly.
export function billPieces(e) {
  const total = toCents(e.usd);
  if (!e.parts) return [{ part: null, amount: Number(e.amount), cents: total, forWhom: e.forWhom, categoryId: e.categoryId, split: e.split }];
  const own = Object.entries(e.parts).filter(([, p]) => cents2(p.amount) > 0);
  const shared = cents2(e.amount) - own.reduce((a, [, p]) => a + cents2(p.amount), 0);
  const list = own.map(([id, p]) => ({ part: id, amount: Number(p.amount), forWhom: id, categoryId: p.categoryId || e.categoryId, split: null }));
  if (shared !== 0) list.push({ part: 'shared', amount: shared / 100, forWhom: 'shared', categoryId: e.categoryId, split: null });
  let left = total;
  list.forEach((x, i) => {
    x.cents = i === list.length - 1 ? left : Math.round((total * cents2(x.amount)) / cents2(e.amount));
    left -= x.cents;
  });
  return list;
}

const refundsFor = (e, piece) => (e.refunds || []).filter(r => piece.part === null || r.part === piece.part);

// How much of a piece can still be refunded, in the expense's currency.
export function refundable(e, part = null, exceptId = null) {
  const piece = billPieces(e).find(x => x.part === (e.parts ? part : null));
  if (!piece) return 0;
  return (cents2(piece.amount) - refundsFor(e, piece).filter(r => r.id !== exceptId).reduce((a, r) => a + cents2(r.amount), 0)) / 100;
}

// True when every refund still fits the bill (used when an expense is edited).
export function refundsFit(e) {
  const pieces = billPieces(e);
  return (e.refunds || []).every(r => !e.parts || pieces.some(x => x.part === r.part))
    && pieces.every(x => refundable(e, x.part) >= 0);
}

// Turn an expense into the simple lines all totals are built from.
// Refund lines are negative and dated like the purchase, so they lower the month it was bought in.
// A plain expense comes back as itself.
export function lines(e) {
  if (!e.parts && !e.refunds?.length) return [e];
  const out = [];
  for (const x of billPieces(e)) {
    const base = { id: e.id, date: e.date, paidBy: e.paidBy, projectId: e.projectId, forWhom: x.forWhom, categoryId: x.categoryId, split: x.split };
    out.push({ ...base, usd: x.cents / 100 });
    // Converted from running totals, so refunding everything returns exactly what was charged.
    let amt = 0, done = 0;
    for (const r of refundsFor(e, x)) {
      amt += cents2(r.amount);
      const upTo = Math.round((x.cents * amt) / cents2(x.amount));
      out.push({ ...base, usd: -(upTo - done) / 100, paidBy: r.to || e.paidBy, refund: true, refundId: r.id });
      done = upTo;
    }
  }
  return out;
}

export const refundCents = e => -lines(e).reduce((a, l) => a + (l.refund ? toCents(l.usd) : 0), 0);
export const netCents = e => lines(e).reduce((a, l) => a + toCents(l.usd), 0);

// Everything spent on one project, in cents. `expLines` are lines from lines().
export function projectSummary(expLines, projectId, month, memberIds) {
  const s = { total: 0, month: 0, person: Object.fromEntries(memberIds.map(id => [id, 0])), byMonth: {}, byCat: {} };
  for (const l of expLines) {
    if (l.projectId !== projectId) continue;
    const c = toCents(l.usd), m = monthOf(l.date);
    s.total += c;
    if (m === month) s.month += c;
    s.byMonth[m] = (s.byMonth[m] || 0) + c;
    s.byCat[l.categoryId] = (s.byCat[l.categoryId] || 0) + c;
    for (const [id, part] of Object.entries(shares(l, memberIds))) if (id in s.person) s.person[id] += part;
  }
  return s;
}

// A gift is only ever shown to the person who bought it.
export const hiddenFrom = (e, memberId) => !!e.surprise && e.surprise.by !== memberId;

// Net position per member, in cents. Positive = others owe them.
export function balances(expenses, settlements, memberIds) {
  const net = Object.fromEntries(memberIds.map(id => [id, 0]));
  for (const e of expenses) {
    if (!(e.paidBy in net)) continue;
    const sh = shares(e, memberIds);
    net[e.paidBy] += toCents(e.usd);
    for (const [id, c] of Object.entries(sh)) if (id in net) net[id] -= c;
  }
  for (const s of settlements) {
    if (s.from in net) net[s.from] += toCents(s.usd);
    if (s.to in net) net[s.to] -= toCents(s.usd);
  }
  return net;
}

// For a couple: who owes whom. Returns null when even.
export function whoOwes(net) {
  const ids = Object.keys(net);
  if (ids.length !== 2) return null;
  const [a, b] = ids;
  if (net[a] === 0) return null;
  return net[a] < 0 ? { from: a, to: b, cents: -net[a] } : { from: b, to: a, cents: net[a] };
}

// Spending summary for one month, in cents.
export function monthSummary(expenses, month, memberIds) {
  const s = {
    total: 0, shared: 0,
    person: Object.fromEntries(memberIds.map(id => [id, { personal: 0, sharedPart: 0, total: 0 }])),
    // byCat[catId] = { total, shared, personal: { [memberId]: cents } }
    byCat: {},
  };
  for (const e of expenses) {
    if (monthOf(e.date) !== month) continue;
    const c = toCents(e.usd);
    s.total += c;
    const cat = (s.byCat[e.categoryId] ??= { total: 0, shared: 0, personal: {} });
    cat.total += c;
    if (e.forWhom === 'shared') {
      s.shared += c;
      cat.shared += c;
      for (const [id, part] of Object.entries(shares(e, memberIds))) {
        if (s.person[id]) { s.person[id].sharedPart += part; s.person[id].total += part; }
      }
    } else if (s.person[e.forWhom]) {
      s.person[e.forWhom].personal += c;
      s.person[e.forWhom].total += c;
      cat.personal[e.forWhom] = (cat.personal[e.forWhom] || 0) + c;
    }
  }
  return s;
}

// The one shared limit for a month, in cents. Until it's set, the shared category limits added together stand in for it.
export function sharedLimit(settings, categories) {
  if (settings?.monthLimit > 0) return toCents(settings.monthLimit);
  return categories.reduce((a, c) => a + toCents(c.limits?.shared || 0), 0);
}

// The categories you add by hand most often, for one-tap picking. `fallback` fills the gaps, `selected` is always included.
export function quickCategories(expenses, fallback, selected, n = 5) {
  const known = new Set(fallback), uses = {};
  for (const e of expenses) if (!e.recurringId && known.has(e.categoryId)) uses[e.categoryId] = (uses[e.categoryId] || 0) + 1;
  const ranked = Object.keys(uses).sort((a, b) => uses[b] - uses[a] || fallback.indexOf(a) - fallback.indexOf(b));
  const list = [...new Set([...ranked, ...fallback])].slice(0, n);
  if (selected && known.has(selected) && !list.includes(selected)) list[list.length - 1] = selected;
  return list;
}

export const recurringExpenseId = (recId, month) => `exp_rec_${recId}_${month.replace('-', '')}`;

// Expenses that should exist for active recurring items up to `today` but don't yet.
// `exists(id)` must return true for any id ever created (including deleted ones),
// so a deleted month is not re-added. Ids are deterministic so both phones agree.
export function dueRecurring(recurring, exists, today = new Date()) {
  const todayStr = todayISO(today);
  const current = monthOf(todayStr);
  const out = [];
  for (const r of recurring) {
    if (!r.active || r.deleted) continue;
    for (let m = r.startMonth; m <= current; m = addMonths(m, 1)) {
      const day = Math.min(r.day, daysInMonth(m));
      const date = `${m}-${String(day).padStart(2, '0')}`;
      if (date > todayStr) break;
      const id = recurringExpenseId(r.id, m);
      if (exists(id)) continue;
      out.push({ id, date, recurringId: r.id });
    }
  }
  return out;
}

// Pull the most likely total / currency / merchant / date out of OCR'd receipt text.
export function parseReceipt(text) {
  const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const amountRe = /(?:₹|rs\.?|inr|\$|usd)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+[.,]\d{2}|\d+)(?!\d)/gi;
  const parseAmt = s => Number(s.replace(/,(?=\d{2,3}(\D|$))/g, '').replace(',', '.'));
  const amountsIn = l => [...l.matchAll(amountRe)].map(m => parseAmt(m[1])).filter(n => n > 0 && n < 1e7);

  let currency = null;
  if (/₹|\brs\.?\s*\d|\binr\b|rupee/i.test(text)) currency = 'INR';
  else if (/\$|\busd\b/i.test(text)) currency = 'USD';

  let amount = null;
  const totalLines = lines.filter(l => /(grand\s*total|total|amount\s*due|balance\s*due|net\s*amount|amount\s*paid)/i.test(l) && !/sub\s*-?\s*total/i.test(l));
  for (const l of totalLines.reverse()) {
    const a = amountsIn(l).filter(n => !Number.isInteger(n) || n >= 1);
    if (a.length) { amount = a[a.length - 1]; break; }
  }
  if (amount == null) {
    const decimals = lines.flatMap(l => [...l.matchAll(/(\d{1,3}(?:,\d{3})*\.\d{2})(?!\d)/g)].map(m => parseAmt(m[1])));
    if (decimals.length) amount = Math.max(...decimals);
  }

  const merchant = lines.find(l => /[a-z]{3,}/i.test(l) && !/receipt|invoice|tax|welcome|thank/i.test(l)) || '';

  let date = null;
  const dm = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (dm) {
    let y, mo, d;
    if (dm[1]) [y, mo, d] = [dm[1], dm[2], dm[3]];
    else {
      [mo, d, y] = [dm[4], dm[5], dm[6]];
      // INR receipts are usually day/month/year
      if (currency === 'INR' || Number(mo) > 12) [mo, d] = [d, mo];
      if (y.length === 2) y = '20' + y;
    }
    if (Number(mo) >= 1 && Number(mo) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return { amount, currency, merchant: merchant.slice(0, 60), date };
}

// ---------- income, savings, net worth ----------

// USD cents for an amount in USD or INR (rate = INR per USD).
export const usdCents = (amount, currency, rate) => toCents(toUSD(Number(amount) || 0, currency, rate));

const addDays = (iso, n) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return todayISO(d);
};

export const paycheckId = (scheduleId, date) => `inc_pay_${scheduleId}_${date.replace(/-/g, '')}`;

// Paychecks that should exist for active schedules up to `today` but don't yet.
// Monthly: on `day` of each month from startMonth. Biweekly: every 14 days from `anchor`.
export function duePaychecks(schedules, exists, today = new Date()) {
  const todayStr = todayISO(today);
  const out = [];
  for (const s of schedules) {
    if (!s.active || s.deleted) continue;
    const dates = [];
    if (s.freq === 'biweekly') {
      for (let d = s.anchor; d <= todayStr; d = addDays(d, 14)) dates.push(d);
    } else {
      for (let m = s.startMonth; m <= monthOf(todayStr); m = addMonths(m, 1)) {
        const d = `${m}-${String(Math.min(s.day, daysInMonth(m))).padStart(2, '0')}`;
        if (d <= todayStr) dates.push(d);
      }
    }
    for (const date of dates) {
      const id = paycheckId(s.id, date);
      if (!exists(id)) out.push({ id, date, scheduleId: s.id });
    }
  }
  return out;
}

// Paycheck take-home if not entered: gross minus every listed deduction.
export const computedNet = p => Math.round(((+p.gross || 0) - (+p.k401 || 0) - (+p.taxes || 0) - (+p.health || 0) - (+p.other || 0)) * 100) / 100;

// Monthly cash flow per person and combined, in cents.
// incomes: paycheck {memberId, gross, k401, match, taxes, health, other, net} or extra {memberId, net}
// contributions: {memberId | 'joint', amount, currency, rate}
// spendingByPerson: { [memberId]: cents } (their personal + share of shared)
export function cashFlow(incomes, contributions, month, memberIds, spendingByPerson) {
  const blank = () => ({ gross: 0, net: 0, extra: 0, k401: 0, match: 0, taxes: 0, deductions: 0, transfers: 0, spending: 0 });
  const p = Object.fromEntries(memberIds.map(id => [id, blank()]));
  for (const i of incomes) {
    if (monthOf(i.date) !== month || !p[i.memberId]) continue;
    const t = p[i.memberId];
    const c = x => usdCents(x, i.currency, i.rate);
    if (i.kind === 'paycheck') {
      t.gross += c(i.gross);
      t.net += c(i.net);
      t.k401 += c(i.k401);
      t.match += c(i.match);
      t.taxes += c(i.taxes);
      t.deductions += c(i.health) + c(i.other);
    } else {
      t.extra += c(i.net);
      t.gross += c(i.net);
      t.net += c(i.net);
    }
  }
  for (const k of contributions) {
    if (monthOf(k.date) !== month) continue;
    const cents = usdCents(k.amount, k.currency, k.rate);
    if (k.memberId === 'joint') {
      const half = Math.round(cents / memberIds.length);
      memberIds.forEach((id, n) => { p[id].transfers += n === memberIds.length - 1 ? cents - half * (memberIds.length - 1) : half; });
    } else if (p[k.memberId]) p[k.memberId].transfers += cents;
  }
  for (const id of memberIds) p[id].spending = spendingByPerson[id] || 0;
  const total = blank();
  for (const id of memberIds) for (const key of Object.keys(total)) total[key] += p[id][key];
  for (const t of [...Object.values(p), total]) {
    t.leftOver = t.net - t.spending - t.transfers;
    t.saved = t.k401 + t.match + t.transfers;
    // Savings rate = everything saved ÷ (gross income + employer match).
    t.rate = t.gross + t.match > 0 ? t.saved / (t.gross + t.match) : null;
  }
  return { person: p, total };
}

// Latest balance of each account on or before `date`, in USD cents.
export function balancesAt(accounts, balances, date) {
  const out = {};
  for (const a of accounts) {
    const latest = balances.filter(b => b.accountId === a.id && b.date <= date)
      .sort((x, y) => x.date.localeCompare(y.date) || x.ts - y.ts).pop();
    if (latest) out[a.id] = { cents: usdCents(latest.amount, latest.currency, latest.rate), date: latest.date, amount: latest.amount, currency: latest.currency };
  }
  return out;
}

// Net worth at the end of each of the last `n` months ending at `endMonth`.
export function netWorthSeries(accounts, balances, endMonth, n = 12) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = addMonths(endMonth, -i);
    const at = balancesAt(accounts, balances, `${m}-${String(daysInMonth(m)).padStart(2, '0')}`);
    const vals = Object.values(at);
    out.push({ month: m, cents: vals.reduce((s, v) => s + v.cents, 0), has: vals.length > 0 });
  }
  return out;
}

// ---------- percentage plans ----------
//
// Each person splits their take-home pay four ways. Records: { type: 'plan', memberId, versions: [{ from, need, want, invest, save }] }
// where the parts are percentages adding up to 100 and `from` is the first month ('YYYY-MM') a version applies to.
// Changing a plan adds a version, so earlier months keep the plan they had.

export const PLAN_PARTS = ['need', 'want', 'invest', 'save'];

export function planFor(record, month) {
  return (record?.versions || []).filter(v => v.from <= month).sort((a, b) => b.from.localeCompare(a.from))[0] || null;
}

export function withPlanVersion(versions, v) {
  return [...(versions || []).filter(x => x.from !== v.from), v].sort((a, b) => a.from.localeCompare(b.from));
}

// Essential or want. Used until someone chooses for a category themselves.
const ESSENTIAL = new Set(['rent / mortgage', 'utilities', 'internet & phone', 'groceries', 'gas & transit', 'health']);
export function categoryKind(c) {
  if (c?.kind === 'need' || c?.kind === 'want') return c.kind;
  return c && (c.group === 'Housing & utilities' || ESSENTIAL.has((c.name || '').trim().toLowerCase())) ? 'need' : 'want';
}

// How one person's month compares with their plan, in cents.
//   income: their take-home for the month.  lines: expense lines (shared ones count by this person's share).
//   kindOf(categoryId) -> 'need' | 'want'.  savedAs(contribution) -> 'invest' | 'save'.
// A plan with only one of invest/save counts all money put away toward it.
export function planProgress({ plan, memberId, memberIds, month, income, lines, contributions, kindOf, savedAs }) {
  const actual = { need: 0, want: 0, invest: 0, save: 0 };
  for (const l of lines) if (monthOf(l.date) === month) actual[kindOf(l.categoryId)] += shares(l, memberIds)[memberId] || 0;
  const only = !plan.save ? 'invest' : !plan.invest ? 'save' : null;
  for (const k of contributions) {
    if (monthOf(k.date) !== month || (k.memberId !== memberId && k.memberId !== 'joint')) continue;
    let cents = usdCents(k.amount, k.currency, k.rate);
    if (k.memberId === 'joint') { // same rounding as cashFlow: the last person gets the odd cent
      const part = Math.round(cents / memberIds.length);
      cents = memberIds.indexOf(memberId) === memberIds.length - 1 ? cents - part * (memberIds.length - 1) : part;
    }
    actual[only || savedAs(k)] += cents;
  }
  const target = Object.fromEntries(PLAN_PARTS.map(p => [p, Math.round((income * (plan[p] || 0)) / 100)]));
  return { income, target, actual, combined: !!only, left: target.need + target.want - actual.need - actual.want };
}
