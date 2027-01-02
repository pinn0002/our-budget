// Reads a CSV of expenses (a spreadsheet, or a download from a bank) into plain rows. No screens or saving here.
// The file is read on this device only. Nothing in it is uploaded.

import { todayISO, daysInMonth } from './model.js';

const COLUMNS = {
  desc: ['expense', 'merchant', 'description', 'name', 'item', 'payee'],
  amount: ['amount', 'amount (usd)', 'cost', 'price'],
  debit: ['debit'],
  credit: ['credit'],
  date: ['date', 'transaction date', 'trans date', 'trans. date', 'posting date', 'post date', 'posted date'],
  month: ['month'],
  category: ['category'],
  forWhom: ['for', 'for whom', "who it's for"],
  paidBy: ['paid by', 'payer'],
  card: ['card', 'card used', 'account'],
  currency: ['currency'],
  type: ['type'],
  balance: ['balance'],
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MAX_ROWS = 2000;
// Paying a card isn't spending: the purchases on it already are. Deliberately narrow, so "Car payment" is kept.
const CARD_PAYMENT = /payment.*thank you|thank you.*payment|autopay|\bpymt\b|epayment|crcardpmt|applecard.*payment|payment to .*card/i;

export function parseCSV(text) {
  const s = String(text).replace(/^\uFEFF/, '');
  const first = s.split(/\r?\n/).find(l => /[,;\t]/.test(l)) || '';
  const sep = [',', '\t', ';'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  const endRow = () => { row.push(cell); rows.push(row); row = []; cell = ''; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) endRow();
  return rows.map(r => r.map(c => c.trim()));
}

// "$1,234.50", "-$10.81", "−10.81" or "(10.81)" → number, or null when it isn't an amount.
export function parseAmount(v) {
  let s = String(v ?? '').replace(/[\s,$₹]|usd|inr/gi, '').replace(/−/g, '-');
  const parens = /^\((.+)\)$/.exec(s);
  if (parens) s = '-' + parens[1];
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? Math.round(Number(s) * 100) / 100 : null;
}

const iso = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(`${y}-${String(m).padStart(2, '0')}`)
  ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
const monthNo = s => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;

export function parseDate(v) {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(s); // US order
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
  m = /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/i.exec(s);
  return m ? iso(+m[3], monthNo(m[1]), +m[2]) : null;
}

// "Nov", "November 2026" or "2026-11" → "2026-11". With no year, the most recent one that isn't in the future.
export function parseMonth(v, today) {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m) return +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${m[2].padStart(2, '0')}` : null;
  m = /^([a-z]{3,9})\.?(?:\s+(\d{4}))?$/i.exec(s);
  const n = m ? monthNo(m[1]) : 0;
  if (!n) return null;
  const year = m[2] || Number(today.slice(0, 4)) - (n > Number(today.slice(5, 7)) ? 1 : 0);
  return `${year}-${String(n).padStart(2, '0')}`;
}

// → { rows, problems, flipped }
// rows: { line, desc, date, exactDate, amount, currency, category, forWhom, paidBy, card, skip } (names as written in the file)
// skip: why a row starts unticked. problems: lines that can't be imported, and why.
export function readExpenses(text, today = todayISO()) {
  const table = parseCSV(text);
  let cols = null, head = -1;
  for (let i = 0; i < Math.min(table.length, 30) && !cols; i++) {
    const names = table[i].map(c => c.toLowerCase());
    const found = {};
    for (const [key, options] of Object.entries(COLUMNS)) {
      const name = options.find(o => names.includes(o));
      if (name) found[key] = names.indexOf(name);
    }
    if ('desc' in found && ('amount' in found || 'debit' in found)) { cols = found; head = i; }
  }
  if (!cols) throw new Error('This file needs a header row with at least Description, Amount and Date (or Month).');
  if (!('date' in cols) && !('month' in cols)) throw new Error('This file has no Date or Month column.');
  const body = table.slice(head + 1);
  if (body.length > MAX_ROWS) throw new Error(`That's more than ${MAX_ROWS} rows. Split the file and import it in parts.`);

  const rows = [], problems = [];
  body.forEach((r, i) => {
    if (r.every(c => !c)) return;
    const get = k => (k in cols ? r[cols[k]] || '' : '');
    const line = head + i + 2;
    const desc = get('desc').slice(0, 120);
    const bad = why => problems.push({ line, desc: desc || '(no name)', why });
    let amount = 'amount' in cols ? parseAmount(get('amount')) : null;
    if (!('amount' in cols)) {
      const debit = parseAmount(get('debit')), credit = parseAmount(get('credit'));
      if (debit != null || credit != null) amount = Math.round(((debit || 0) - (credit || 0)) * 100) / 100;
    }
    if (!amount) return bad("the amount isn't a number");
    const month = parseMonth(get('month'), today);
    let date = null;
    if (get('date')) {
      date = parseDate(get('date'));
      if (!date) return bad("the date can't be read");
      if (month && date.slice(0, 7) !== month) return bad("the date and the month don't match");
    } else if (!month) return bad('it has no date or month');
    const exactDate = !!date;
    date ||= `${month}-01`;
    if (date > today) return bad('the date is in the future');
    rows.push({
      line, desc, date, exactDate, amount, currency: /₹|inr/i.test(get('currency') + get('amount')) ? 'INR' : 'USD',
      category: get('category'), forWhom: get('forWhom'), paidBy: get('paidBy'), card: get('card').slice(0, 40),
      skip: /^payment$/i.test(get('type')) || CARD_PAYMENT.test(desc) ? 'Card payment, not spending' : null,
    });
  });

  // Some banks write purchases as negative numbers.
  const spend = rows.filter(r => !r.skip);
  const flipped = spend.filter(r => r.amount < 0).length > spend.length / 2;
  if (flipped) for (const r of rows) r.amount = -r.amount;
  // In a checking account, money in is usually pay or a transfer, not a return.
  if ('balance' in cols) for (const r of rows) if (r.amount < 0) r.skip ||= 'Money in';
  return { rows, problems, flipped };
}

// "Chay", "chay only" → that member's id. "Both", "Shared" → 'shared'. Unknown → null.
export function matchPerson(name, members) {
  const s = String(name).trim().toLowerCase().replace(/\s+only$/, '');
  if (/^(both|both of us|shared|joint|split|50\/50|us)$/.test(s)) return 'shared';
  const hits = members.filter(m => m.name.trim().toLowerCase() === s);
  const first = hits.length ? hits : members.filter(m => m.name.trim().toLowerCase().split(/\s+/)[0] === s.split(/\s+/)[0]);
  return first.length === 1 ? first[0].id : null;
}

// What makes two rows the same expense. Rows that look identical are numbered, so two equal bills both stay.
export function rowKeys(rows) {
  const seen = new Map();
  return rows.map(r => {
    const k = JSON.stringify([r.date, r.desc.toLowerCase(), r.amount, r.currency]);
    seen.set(k, (seen.get(k) || 0) + 1);
    return `${k}#${seen.get(k)}`;
  });
}

// Pairs each row with an expense that's already in the app: same USD amount, within 4 days
// (or the same month when the file gives no day). Each existing expense is used once.
export function findLikelyCopies(rows, existing) {
  const left = [...existing];
  const days = (a, b) => Math.abs(new Date(a + 'T12:00') - new Date(b + 'T12:00')) / 864e5;
  return rows.map(r => {
    const i = left.findIndex(e => Math.round(e.usd * 100) === Math.round(r.usd * 100)
      && (r.exactDate ? days(e.date, r.date) <= 4.1 : e.date.slice(0, 7) === r.date.slice(0, 7)));
    return i < 0 ? null : left.splice(i, 1)[0];
  });
}
