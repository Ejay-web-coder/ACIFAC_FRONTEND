// Cash Ledger arithmetic. Nothing is stored: debit, credit, balances and totals
// are worked out here from the entries' lines every time, in whole centavos, so
// they are right after any add, edit or delete and cover every category.
import type { EntryType, LedgerCategory, LedgerEntry } from './api';
import { centsOf } from './money';

export interface LedgerRow {
  entry: LedgerEntry;
  /** The lines in centavos, in the order entered. */
  lines: Array<{ categoryId: number; cents: number }>;
  total: number;
  /** total of a receipt, else 0. */
  debit: number;
  /** total of a disbursement, else 0. */
  credit: number;
  balanceBefore: number;
  /** Running balance after this entry. */
  balance: number;
  /** 1 to 12. */
  month: number;
}

/** Ledger order: by date, then by the order entered. */
export const compareEntries = (a: Pick<LedgerEntry, 'entryDate' | 'id'>, b: Pick<LedgerEntry, 'entryDate' | 'id'>) =>
  a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : a.id - b.id;

export const entryTotal = (entry: Pick<LedgerEntry, 'lines'>) => entry.lines.reduce((sum, line) => sum + centsOf(line.amount), 0);

/** Every entry with its debit, credit and running balance from the year's beginning balance. */
export function buildRows(beginning: number, entries: LedgerEntry[]): LedgerRow[] {
  let balance = beginning;
  return [...entries].sort(compareEntries).map((entry) => {
    const lines = entry.lines.map((line) => ({ categoryId: line.categoryId, cents: centsOf(line.amount) }));
    const total = lines.reduce((sum, line) => sum + line.cents, 0);
    const debit = entry.entryType === 'receipt' ? total : 0;
    const credit = entry.entryType === 'disbursement' ? total : 0;
    const balanceBefore = balance;
    balance += debit - credit;
    return { entry, lines, total, debit, credit, balanceBefore, balance, month: Number(entry.entryDate.slice(5, 7)) };
  });
}

/**
 * The balance just before an entry dated `date`: after every entry of an
 * earlier date, and after the same day's entries entered before it. A new entry
 * (id null) goes after all of that day's entries; the entry itself never counts.
 */
export function balanceBeforePosition(rows: LedgerRow[], beginning: number, date: string, id: number | null): number {
  let balance = beginning;
  for (const row of rows) {
    if (row.entry.id === id) continue;
    const before = row.entry.entryDate < date || (row.entry.entryDate === date && (id === null || row.entry.id < id));
    if (!before) continue;
    balance += row.debit - row.credit;
  }
  return balance;
}

// ---------- periods ----------

export type Period = { kind: 'all' } | { kind: 'month'; month: number } | { kind: 'range'; from: string; to: string };

const pad = (value: number) => String(value).padStart(2, '0');
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const SHORT_MONTHS = MONTHS.map((month) => month.slice(0, 3));

/** First and last date of the period within the year (a range is kept inside the year). */
export function periodBounds(period: Period, year: number): { from: string; to: string } {
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  if (period.kind === 'month') return { from: `${year}-${pad(period.month)}-01`, to: `${year}-${pad(period.month)}-${pad(lastDay(year, period.month))}` };
  if (period.kind === 'range') {
    const from = period.from && period.from > start ? period.from : start;
    const to = period.to && period.to < end ? period.to : end;
    return { from, to };
  }
  return { from: start, to: end };
}

/** The months the dates cover, first to last: "January to September", or "October". */
export function monthSpan(dates: string[]): string {
  if (!dates.length) return '';
  const months = dates.map((date) => Number(date.slice(5, 7)));
  const first = Math.min(...months);
  const last = Math.max(...months);
  return first === last ? MONTHS[first - 1] : `${MONTHS[first - 1]} to ${MONTHS[last - 1]}`;
}

export function periodLabel(period: Period, year: number): string {
  if (period.kind === 'month') return `${MONTHS[period.month - 1]} ${year}`;
  if (period.kind === 'range') {
    const { from, to } = periodBounds(period, year);
    return `${from} to ${to}`;
  }
  return `Year ${year}`;
}

export const rowsInPeriod = (rows: LedgerRow[], period: Period, year: number) => {
  const { from, to } = periodBounds(period, year);
  return rows.filter((row) => row.entry.entryDate >= from && row.entry.entryDate <= to);
};

/** Balance at the start of the period (before its first day) and at its end (after its last day). */
export function periodBalances(rows: LedgerRow[], beginning: number, period: Period, year: number) {
  const { from, to } = periodBounds(period, year);
  let opening = beginning;
  let closing = beginning;
  for (const row of rows) {
    if (row.entry.entryDate < from) opening = row.balance;
    if (row.entry.entryDate <= to) closing = row.balance;
  }
  return { opening, closing };
}

// ---------- totals ----------

export const sumDebit = (rows: LedgerRow[]) => rows.reduce((sum, row) => sum + row.debit, 0);
export const sumCredit = (rows: LedgerRow[]) => rows.reduce((sum, row) => sum + row.credit, 0);

/** The total of every category over the rows, from the lines. Categories with no amount are absent. */
export function totalsByCategory(rows: LedgerRow[]): Map<number, number> {
  const totals = new Map<number, number>();
  for (const row of rows) for (const line of row.lines) totals.set(line.categoryId, (totals.get(line.categoryId) ?? 0) + line.cents);
  return totals;
}

export interface MonthSummary { month: number; receipts: number; disbursements: number; net: number; ending: number; entries: number }

/** January to December: receipts, disbursements, net and the balance at the end of each month. */
export function monthlySummary(rows: LedgerRow[], beginning: number): MonthSummary[] {
  let ending = beginning;
  return MONTHS.map((_, index) => {
    const month = index + 1;
    const inMonth = rows.filter((row) => row.month === month);
    const receipts = sumDebit(inMonth);
    const disbursements = sumCredit(inMonth);
    ending += receipts - disbursements;
    return { month, receipts, disbursements, net: receipts - disbursements, ending, entries: inMonth.length };
  });
}

/** Per category, the total of each month (index 0 = January). */
export function monthlyByCategory(rows: LedgerRow[]): Map<number, number[]> {
  const result = new Map<number, number[]>();
  for (const row of rows) {
    for (const line of row.lines) {
      const months = result.get(line.categoryId) ?? Array(12).fill(0);
      months[row.month - 1] += line.cents;
      result.set(line.categoryId, months);
    }
  }
  return result;
}

/** Categories in their order: income first (as on the sheet), then expenses. */
export function orderedCategories(categories: LedgerCategory[], type?: LedgerCategory['type']): LedgerCategory[] {
  const rank = (category: LedgerCategory) => (category.type === 'income' ? 0 : 1);
  return categories.filter((category) => !type || category.type === type).sort((a, b) => rank(a) - rank(b) || a.sortOrder - b.sortOrder || a.id - b.id);
}

export const categoryTypeFor = (type: EntryType): LedgerCategory['type'] => (type === 'receipt' ? 'income' : 'expense');

// ---------- OR# and CV# ----------

const isDigits = (value: string | null | undefined): value is string => Boolean(value && /^\d{1,15}$/.test(value.trim()));

/** The number after the highest all-digit one ("878" -> "879"); `fallback` when there is none. */
export function nextNumber(values: Array<string | null | undefined>, fallback = '1'): string {
  let highest = -1;
  for (const value of values) if (isDigits(value)) highest = Math.max(highest, Number(value.trim()));
  return highest < 0 ? fallback : String(highest + 1);
}

/**
 * Gaps in a number sequence between its lowest and highest all-digit numbers:
 * the missing numbers, shown as "795" or "810-812". Numbers with letters are left out.
 */
export function numberGaps(values: Array<string | null | undefined>): { first: number | null; last: number | null; missing: number; ranges: string[] } {
  const numbers = [...new Set(values.filter(isDigits).map((value) => Number(value.trim())))].sort((a, b) => a - b);
  if (!numbers.length) return { first: null, last: null, missing: 0, ranges: [] };
  const ranges: string[] = [];
  let missing = 0;
  for (let index = 1; index < numbers.length; index += 1) {
    const from = numbers[index - 1] + 1;
    const to = numbers[index] - 1;
    if (from > to) continue;
    missing += to - from + 1;
    ranges.push(from === to ? String(from) : `${from}-${to}`);
  }
  return { first: numbers[0], last: numbers[numbers.length - 1], missing, ranges };
}

/** Does the entry match the search text (particulars, OR# or CV#)? */
export function matchesSearch(entry: LedgerEntry, search: string): boolean {
  const text = search.trim().toLowerCase();
  if (!text) return true;
  return entry.particulars.toLowerCase().includes(text) || (entry.orNo ?? '').toLowerCase().includes(text) || (entry.cvNo ?? '').toLowerCase().includes(text);
}
