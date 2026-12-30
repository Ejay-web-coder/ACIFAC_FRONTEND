// Import of an Excel cash book ("LEDGER 2026 - Ms.A.xlsx", or the Ledger tab's own
// Excel export) into the Cash Ledger.
//
// The ledger sheet is found by its headers, not by its name: the first 20 rows are
// searched for Date and Particulars together with Debit/Credit/Balance or category
// names. A column is income or expense because its header is the name of an income or
// expense category; only an unknown header is placed by where it stands. Whatever is
// not recognized can be set by hand (LayoutOptions). The sheet's Debit, Credit,
// Balance and totals are only compared, never used for the imported entries.
//
// A sheet named "Cash receipts ..." is compared OR# by OR# with the ledger sheet; the
// person ticks which version to keep.
//
// Everything here works on plain grids of cell values, so it runs without a browser.
import type { CategoryType, ImportEntryInput, LedgerCategory, LedgerEntry } from './api';
import { centsToText, parseCents } from './money';

export type Cell = string | number | boolean | null;
/** grid[0] is the sheet's row 1, grid[r][0] its column A. */
export type Grid = Cell[][];
export interface MergeRange { s: { r: number; c: number }; e: { r: number; c: number } }
export interface WorkbookData {
  fileName: string;
  sheetNames: string[];
  sheets: Record<string, Grid>;
  date1904: boolean;
  /** Merged cells of each sheet: the text is only in the first cell of the range. */
  merges?: Record<string, MergeRange[]>;
}

export interface ImportColumn {
  key: string;
  header: string;
  type: CategoryType;
  where: string[];
  /** The ledger sheet's column (0 = A); null when only the Cash receipts sheet has it. */
  col: number | null;
  /** The header as compared with category names; null when an earlier column already has that name. */
  nameKey: string | null;
  /** The category chosen by hand. */
  categoryId: number | null;
}
export interface SheetAmount { key: string; cents: number }

export const LEDGER_FIELDS = ['date', 'particulars', 'orNo', 'debit', 'cvNo', 'credit', 'balance'] as const;
export type LedgerField = typeof LEDGER_FIELDS[number];
export const FIELD_LABELS: Record<LedgerField, string> = { date: 'Date', particulars: 'Particulars', orNo: 'OR#', debit: 'Debit', cvNo: 'CV#', credit: 'Credit', balance: 'Balance' };
/** What a column holds, set by hand: one of the fields, a category (its id), or left out. */
export type ColumnRole = LedgerField | 'skip' | number;
export interface LayoutOptions {
  sheet?: string;
  /** The header row (1 = the sheet's first row); found by itself when not given. */
  headerRow?: number;
  /** Column index -> what it holds, over what was recognized. */
  roles?: Map<number, ColumnRole>;
  /** Tell income headers from expense headers by name. */
  categories?: LedgerCategory[];
}
export interface SheetColumn { col: number; letter: string; header: string; samples: string[]; role: ColumnRole | null }

export interface LedgerSheetRow {
  sheetRow: number;
  date: string;
  /** Why the date differs from the cell, e.g. a 2025 date moved into 2026. */
  dateNote: string | null;
  particulars: string;
  orNo: string | null;
  cvNo: string | null;
  income: SheetAmount[];
  expense: SheetAmount[];
  cancelled: boolean;
}

export interface CashReceiptRow {
  sheetRow: number;
  date: string;
  particulars: string;
  orNo: string;
  amounts: SheetAmount[];
  total: number;
  cancelled: boolean;
}

export interface ImportPlan {
  fileName: string;
  ledgerSheet: string;
  /** The row the headers are on (1 = the sheet's first row). */
  headerRow: number;
  receiptsSheet: string | null;
  /** The year in the sheet's name, else the year most of its dates are in. */
  sheetYear: number | null;
  /** The year being imported into: every date is put inside it. */
  year: number;
  /** The beginning balance above the first entry, in centavos, and its cell, e.g. G3. */
  beginningCents: number | null;
  beginningCell: string | null;
  /** Columns with amounts but no header: not imported unless set by hand. */
  unnamed: string[];
  columns: ImportColumn[];
  rows: LedgerSheetRow[];
  receipts: CashReceiptRow[];
  /** Ledger rows with an OR# but no amount (cancelled receipts among them), with the Cash receipts row of the same OR#. */
  noAmount: Array<{ row: LedgerSheetRow; receipt: CashReceiptRow | null }>;
  /** OR#s on Cash receipts that are nowhere on the ledger sheet. */
  onlyInReceipts: CashReceiptRow[];
  /** OR#s whose amount differs between the two sheets. */
  amountDiffers: Array<{ row: LedgerSheetRow; receipt: CashReceiptRow; ledgerCents: number }>;
  /** Rows the sheet's own Debit or Credit (D, F) disagrees with its category columns. */
  typedMismatch: Array<{ sheetRow: number; column: 'Debit' | 'Credit'; typed: number; categories: number }>;
  /** Rows where the sheet's running balance (G) jumps away from the sum of the amounts. */
  balanceBreaks: Array<{ sheetRow: number; jump: number; sheetBalance: number; systemBalance: number }>;
  /** The last balance on the sheet (G), and the row it is on. */
  sheetEnding: { cents: number; sheetRow: number; cell: string } | null;
  /** Rows left out: what they hold and why. */
  skipped: Array<{ sheetRow: number; text: string; reason: string }>;
  /** Problems that stop the import until the Excel file is fixed. */
  errors: string[];
}

export interface ImportChoices {
  /** OR#s found only on Cash receipts, to add. */
  addFromReceipts: Set<string>;
  /** OR#s to take from Cash receipts instead of the ledger sheet (amount differs, or no amount on the ledger sheet). */
  useReceiptsVersion: Set<string>;
  /** Header key -> category id, for headers that match no category by name. */
  columnMap: Map<string, number>;
}

export interface ImportResult {
  entries: ImportEntryInput[];
  receipts: number;
  disbursements: number;
  debit: number;
  credit: number;
  byCategory: Map<number, number>;
  /** Header keys with amounts that have no category yet: the import waits for them. */
  unresolved: ImportColumn[];
}

// ---------- reading cells ----------

const FIXES: Record<string, string> = {
  comission: 'commission',
  meetingconfirence: 'meetingconference',
  affiliiation: 'affiliation',
  incentivesallowances: 'incentivesallowances',
  proffee: 'professionalfee',
  repairmaint: 'repairmaintenance',
};

/** A header or category name compared without case, spaces or punctuation, with the sheet's spelling fixed. */
export function headerKey(text: string): string {
  const key = String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return FIXES[key] ?? key;
}

const text = (cell: Cell | undefined) => (cell === null || cell === undefined ? '' : String(cell).replace(/\s+/g, ' ').trim());
const isCancelled = (cell: Cell | undefined) => /cancel/i.test(text(cell));

export const columnLetter = (index: number) => {
  let result = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + ((n - 1) % 26)) + result;
  return result;
};

const pad = (value: number) => String(value).padStart(2, '0');
const validYmd = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/** An Excel date serial as YYYY-MM-DD (46023 = 2026-01-01). */
export function excelSerialToDate(serial: number, date1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < 1) return null;
  const days = Math.floor(serial) + (date1904 ? 1462 : 0);
  // Day 0 is 1899-12-30, which absorbs Excel's 1900 leap-year bug for every date after February 1900.
  const date = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A date cell: a serial number, YYYY-MM-DD, M/D/YYYY or "Jan 5, 2026"; null when it is not a date. */
export function cellDate(cell: Cell | undefined, date1904 = false): string | null {
  if (typeof cell === 'number') return cell > 20000 && cell < 80000 ? excelSerialToDate(cell, date1904) : null;
  const value = text(cell);
  if (!value) return null;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value);
  if (match && validYmd(+match[1], +match[2], +match[3])) return `${match[1]}-${pad(+match[2])}-${pad(+match[3])}`;
  match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(value);
  if (match) {
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    if (validYmd(year, +match[1], +match[2])) return `${year}-${pad(+match[1])}-${pad(+match[2])}`;
  }
  match = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(value);
  if (match) {
    const month = MONTH_NAMES.indexOf(match[1].toLowerCase()) + 1;
    if (month && validYmd(+match[3], month, +match[2])) return `${match[3]}-${pad(month)}-${pad(+match[2])}`;
  }
  return null;
}

/** OR# or CV# as text: 768 -> "768"; empty and "CANCELLED" -> null. */
function cellNumberText(cell: Cell | undefined): string | null {
  if (typeof cell === 'number') return Number.isInteger(cell) ? String(cell) : String(cell);
  const value = text(cell);
  return value && !/cancel/i.test(value) ? value.slice(0, 30) : null;
}

/** An amount cell in centavos: null when empty or not a number. */
function cellCents(cell: Cell | undefined): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? Math.round(cell * 100) : null;
  const value = text(cell);
  return value ? parseCents(value) : null;
}

/** The same month and day inside `year` (29 February becomes the 28th when the year has none). */
function moveIntoYear(date: string, year: number) {
  const month = Number(date.slice(5, 7));
  let day = Number(date.slice(8, 10));
  while (!validYmd(year, month, day)) day -= 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

const sumCents = (amounts: SheetAmount[]) => amounts.reduce((sum, amount) => sum + amount.cents, 0);

// ---------- the plan ----------

export const findLedgerSheet = (names: string[]) =>
  names.find((name) => /^ledger\s*\d{4} $/i.test(name)) ?? names.find((name) => /^ledger\s*\d{4}$/i.test(name.trim()));
export const findReceiptsSheet = (names: string[]) => names.find((name) => /^cash\s*receipts/i.test(name.trim()));

export const HEADER_SEARCH_ROWS = 20;
const FIELD_HEADERS: Record<LedgerField, string[]> = {
  date: ['date', 'dates', 'transactiondate', 'entrydate'],
  particulars: ['particulars', 'particular', 'description', 'details', 'payee', 'name'],
  orNo: ['or', 'orno', 'ornumber', 'ornos', 'receiptno', 'officialreceipt', 'officialreceiptno'],
  debit: ['debit', 'debits', 'dr'],
  cvNo: ['cv', 'cvno', 'cvnumber', 'cvnos', 'voucherno', 'checkvoucherno', 'checkno', 'chequeno'],
  credit: ['credit', 'credits', 'cr'],
  balance: ['balance', 'runningbalance', 'cashbalance'],
};
const FIELD_OF = new Map<string, LedgerField>(LEDGER_FIELDS.flatMap((field) => FIELD_HEADERS[field].map((name) => [name, field] as const)));
// Labels over a group of columns, and total columns: never a category by themselves.
const INCOME_LABELS = new Set(['income', 'incomes', 'receipt', 'receipts', 'cashreceipts', 'collections']);
const EXPENSE_LABELS = new Set(['expense', 'expenses', 'disbursement', 'disbursements', 'cashdisbursements']);
const OTHER_LABELS = new Set(['amount', 'amounts', 'total', 'totals', 'grandtotal', 'totalincome', 'totalreceipts', 'totalexpense', 'totalexpenses', 'totaldisbursements', 'remarks', 'remark', 'notes']);
/** Not a category unless a category really has that name: a label, a total, or no letters at all (a stray total). */
const isLabel = (key: string) => !/[a-z]/.test(key) || INCOME_LABELS.has(key) || EXPENSE_LABELS.has(key) || OTHER_LABELS.has(key);

/** The headers of a row: a cell merged down into it counts, and so does a field header (Date, OR#...) in the row above a blank cell. */
function headersAt(grid: Grid, rowIndex: number, merges: MergeRange[] = []): string[] {
  const own = grid[rowIndex] ?? [];
  const above = grid[rowIndex - 1] ?? [];
  const headers = Array.from({ length: Math.max(own.length, above.length) }, (_, col) => text(own[col]));
  for (const merge of merges) {
    if (rowIndex <= merge.s.r || rowIndex > merge.e.r) continue;
    if (!headers[merge.s.c]) headers[merge.s.c] = text(grid[merge.s.r]?.[merge.s.c]);
  }
  if (own.some((cell) => text(cell))) {
    above.forEach((cell, col) => { if (!headers[col] && FIELD_OF.has(headerKey(text(cell)))) headers[col] = text(cell); });
  }
  return Array.from(headers, (header) => header ?? '');
}

/** Income or expense by a label such as INCOME or EXPENSES written over the columns (up to 3 rows above). */
function groupLabels(grid: Grid, rowIndex: number, width: number): Array<CategoryType | null> {
  for (let r = rowIndex - 1; r >= Math.max(0, rowIndex - 3); r -= 1) {
    let current: CategoryType | null = null;
    const labels = Array.from({ length: width }, (_, col) => {
      const key = headerKey(text(grid[r]?.[col]));
      if (INCOME_LABELS.has(key)) current = 'income';
      else if (EXPENSE_LABELS.has(key)) current = 'expense';
      return current;
    });
    if (labels.includes('income') && labels.includes('expense')) return labels;
  }
  return Array.from({ length: width }, () => null);
}

interface Layout {
  headers: string[];
  fields: Partial<Record<LedgerField, number>>;
  columns: Array<ImportColumn & { col: number; known: boolean }>;
}

function readLayout(grid: Grid, rowIndex: number, merges: MergeRange[] | undefined, sheetName: string, roles: Map<number, ColumnRole> = new Map(), categories: LedgerCategory[] = []): Layout {
  const headers = headersAt(grid, rowIndex, merges);
  const width = Math.max(headers.length, ...[...roles.keys()].map((col) => col + 1));
  const typesOf = new Map<string, Set<CategoryType>>();
  for (const category of categories) typesOf.set(headerKey(category.name), (typesOf.get(headerKey(category.name)) ?? new Set()).add(category.type));

  const fields: Layout['fields'] = {};
  for (const [col, role] of roles) if (typeof role === 'string' && role !== 'skip') fields[role] = col;
  const found: Array<{ col: number; header: string; key: string; type: CategoryType | null; categoryId: number | null }> = [];
  for (let col = 0; col < width; col += 1) {
    const role = roles.get(col);
    const header = headers[col] ?? '';
    const key = headerKey(header);
    if (typeof role === 'number') {
      const type = categories.find((category) => category.id === role)?.type;
      if (type) { found.push({ col, header: header || `Column ${columnLetter(col)}`, key: key || `column${columnLetter(col).toLowerCase()}`, type, categoryId: role }); continue; }
    } else if (role !== undefined) continue;
    if (!key) continue;
    const types = typesOf.get(key);
    const field = FIELD_OF.get(key);
    if (field && !types) {
      // Of two headers for the same field ("Payee" and "Particulars"), the one listed first in FIELD_HEADERS.
      const current = fields[field];
      const rank = (at: number) => FIELD_HEADERS[field].indexOf(headerKey(headers[at] ?? ''));
      if (current === undefined || (!roles.has(current) && rank(col) < rank(current))) fields[field] = col;
      continue;
    }
    if (!types && isLabel(key)) continue;
    found.push({ col, header, key, type: types?.size === 1 ? [...types][0] : null, categoryId: null });
  }

  // A header that is no category's name (or both an income and an expense one): the label over it,
  // else the nearest column whose kind is known; with none known, the first block is income.
  const labels = groupLabels(grid, rowIndex, width);
  const anyKnown = found.some((item) => item.type);
  let firstBlockEnd = found.length;
  for (let i = 1; i < found.length; i += 1) if (found[i].col !== found[i - 1].col + 1) { firstBlockEnd = i; break; }
  const used = new Set<string>();
  const columns = found.map((item, index) => {
    const nearest = () => found.slice(0, index).reverse().find((other) => other.type)?.type ?? found.slice(index + 1).find((other) => other.type)?.type ?? 'income';
    const type = item.type ?? labels[item.col] ?? (anyKnown ? nearest() : index < firstBlockEnd ? 'income' : 'expense');
    const repeated = used.has(`${type}:${item.key}`);
    const key = used.has(item.key) ? `${item.key}@${columnLetter(item.col)}` : item.key;
    used.add(item.key).add(`${type}:${item.key}`);
    return {
      key, header: item.header, type, where: [`${sheetName.trim()} ${columnLetter(item.col)}`], col: item.col,
      nameKey: repeated ? null : item.key, categoryId: item.categoryId,
      known: item.categoryId !== null || (!repeated && Boolean(typesOf.get(item.key)?.has(type))),
    };
  });
  return { headers, fields, columns };
}

const layoutScore = (layout: Layout) => Object.keys(layout.fields).length * 3 + layout.columns.length + layout.columns.filter((column) => column.known).length * 2;

/** Date and Particulars, with Debit/Credit/Balance or both kinds of category: a list of receipts alone is not a ledger. */
function isLedger({ fields, columns }: Layout) {
  if (fields.date === undefined || fields.particulars === undefined || !columns.length) return false;
  const kinds = new Set(columns.filter((column) => column.known).map((column) => column.type));
  return fields.debit !== undefined || fields.credit !== undefined || fields.balance !== undefined || kinds.size === 2;
}

/** The best row for the headers among the first 20; the upper one when equal. */
function bestHeaderRow(book: WorkbookData, sheet: string, categories: LedgerCategory[], accept: (layout: Layout) => boolean): number | null {
  const grid = book.sheets[sheet] ?? [];
  let best: { row: number; score: number } | null = null;
  for (let row = 0; row < Math.min(HEADER_SEARCH_ROWS, grid.length); row += 1) {
    const layout = readLayout(grid, row, book.merges?.[sheet], sheet, undefined, categories);
    if (accept(layout) && (!best || layoutScore(layout) > best.score)) best = { row, score: layoutScore(layout) };
  }
  return best?.row ?? null;
}

/** The sheets that have the ledger headers, whatever their names, with the row they are on (1 = first). */
export function findLedgerMatches(book: WorkbookData, categories: LedgerCategory[] = []): Array<{ sheetName: string; headerRow: number }> {
  return book.sheetNames.flatMap((sheetName) => {
    const row = bestHeaderRow(book, sheetName, categories, isLedger);
    return row === null ? [] : [{ sheetName, headerRow: row + 1 }];
  });
}

/** Where to start when no sheet has the headers: the sheet and row that look most like them. */
export function guessHeader(book: WorkbookData, categories: LedgerCategory[] = [], sheet?: string): { sheetName: string; headerRow: number } {
  let best = { sheetName: sheet ?? book.sheetNames[0] ?? '', headerRow: 1, score: -1 };
  for (const sheetName of sheet ? [sheet] : book.sheetNames) {
    const row = bestHeaderRow(book, sheetName, categories, () => true);
    if (row === null) continue;
    const score = layoutScore(readLayout(book.sheets[sheetName], row, book.merges?.[sheetName], sheetName, undefined, categories));
    if (score > best.score) best = { sheetName, headerRow: row + 1, score };
  }
  return { sheetName: best.sheetName, headerRow: best.headerRow };
}

/** Every column with a header or a value, with what it was taken for (null: not recognized), for setting the columns by hand. */
export function describeColumns(book: WorkbookData, sheet: string, headerRow: number, roles: Map<number, ColumnRole>, categories: LedgerCategory[]): SheetColumn[] {
  const grid = book.sheets[sheet] ?? [];
  const layout = readLayout(grid, headerRow - 1, book.merges?.[sheet], sheet, roles, categories);
  const idOf = new Map(categories.map((category) => [`${category.type}:${headerKey(category.name)}`, category.id]));
  const recognized = new Map<number, ColumnRole | null>();
  for (const field of LEDGER_FIELDS) if (layout.fields[field] !== undefined) recognized.set(layout.fields[field]!, field);
  for (const column of layout.columns) recognized.set(column.col, column.categoryId ?? idOf.get(`${column.type}:${column.nameKey}`) ?? null);
  const samples = new Map<number, string[]>();
  for (const row of grid.slice(headerRow)) {
    row?.forEach((cell, col) => {
      const list = samples.get(col) ?? [];
      if (list.length < 3 && text(cell) && cell !== 0) samples.set(col, [...list, (recognized.get(col) === 'date' && cellDate(cell, book.date1904)) || text(cell).slice(0, 24)]);
    });
  }
  const width = Math.max(layout.headers.length, ...[...samples.keys()].map((col) => col + 1));
  return Array.from({ length: width }, (_, col) => ({
    col, letter: columnLetter(col), header: layout.headers[col] ?? '', samples: samples.get(col) ?? [],
    // A column of words only needs no choice: there is nothing in it to import.
    role: (recognized.get(col) ?? (recognized.has(col) && samples.get(col)?.some((value) => parseCents(value) !== null) ? null : 'skip')) as ColumnRole | null,
  })).filter((column) => column.header || column.samples.length || roles.has(column.col));
}

/** What the import looks for and what the workbook has, for the person to compare. */
export function headerProblem(book: WorkbookData, categories: LedgerCategory[] = []): { expected: string; found: string[] } {
  const names = (type: CategoryType) => categories.filter((category) => category.type === type && category.isActive).slice(0, 3).map((category) => category.name).join(', ');
  return {
    expected: `One row, within the first ${HEADER_SEARCH_ROWS}, with Date, Particulars, Debit, Credit or Balance, and category names${categories.length ? ` (income such as ${names('income')}; expenses such as ${names('expense')})` : ''}.`,
    found: book.sheetNames.map((sheet) => {
      const { headerRow } = guessHeader(book, categories, sheet);
      const headers = headersAt(book.sheets[sheet] ?? [], headerRow - 1, book.merges?.[sheet]).filter(Boolean);
      return headers.length ? `"${sheet.trim()}", row ${headerRow}: ${headers.slice(0, 12).join(' | ')}${headers.length > 12 ? ` and ${headers.length - 12} more` : ''}` : `"${sheet.trim()}": nothing in the first ${HEADER_SEARCH_ROWS} rows`;
    }),
  };
}

/** Reads the workbook into what would be imported into `year`, with everything the person should look at first. */
export function planImport(book: WorkbookData, year: number, options: LayoutOptions = {}): ImportPlan {
  const categories = options.categories ?? [];
  const matches = findLedgerMatches(book, categories);
  const ledgerSheet = options.sheet ?? findLedgerSheet(matches.map((match) => match.sheetName)) ?? matches[0]?.sheetName;
  const headerRow = options.headerRow ?? matches.find((match) => match.sheetName === ledgerSheet)?.headerRow;
  if (!ledgerSheet || !headerRow) {
    const { expected, found } = headerProblem(book, categories);
    throw new Error(`The ledger headers were not found. Expected: ${expected} Found: ${found.join('; ')}.`);
  }
  const grid = book.sheets[ledgerSheet] ?? [];
  const layout = readLayout(grid, headerRow - 1, book.merges?.[ledgerSheet], ledgerSheet, options.roles, categories);
  const { fields } = layout;
  const missing = [fields.date === undefined && 'Date', fields.particulars === undefined && 'Particulars', !layout.columns.length && 'at least one category'].filter(Boolean);
  if (missing.length) throw new Error(`Still to choose: ${missing.join(', ')}.`);

  const errors: string[] = [];
  // An unknown column holding only words (e.g. "Checked by") has nothing to import.
  const ledgerColumns = layout.columns.filter((column) => {
    if (column.known) return true;
    const cells = grid.slice(headerRow).map((row) => row?.[column.col]).filter((cell) => text(cell));
    return !cells.length || cells.some((cell) => cellCents(cell) !== null);
  });
  const incomeBlock = ledgerColumns.filter((column) => column.type === 'income');
  const expenseBlock = ledgerColumns.filter((column) => column.type === 'expense');
  const columns: ImportColumn[] = ledgerColumns.map(({ known: _known, ...column }) => column);

  const cellOf = (cells: Cell[], field: LedgerField): Cell | undefined => (fields[field] === undefined ? null : cells[fields[field]!]);
  let beginningCents: number | null = null;
  let beginningCell: string | null = null;
  const taken = new Set<number>([...Object.values(fields), ...layout.columns.map((column) => column.col), ...(options.roles?.keys() ?? [])]);
  const unnamed = new Set<number>();
  const dateYears = new Map<number, number>();
  const rows: LedgerSheetRow[] = [];
  const skipped: ImportPlan['skipped'] = [];
  const typedMismatch: ImportPlan['typedMismatch'] = [];
  const balanceBreaks: ImportPlan['balanceBreaks'] = [];
  let sheetEnding: ImportPlan['sheetEnding'] = null;
  let systemBalance = 0;
  let previousGap = 0;
  let previousDate: string | null = null;

  for (let r = headerRow; r < grid.length; r += 1) {
    const cells = grid[r] ?? [];
    const sheetRow = r + 1;
    const rawDate = cellOf(cells, 'date');
    const particulars = text(cellOf(cells, 'particulars'));
    const orNo = cellNumberText(cellOf(cells, 'orNo'));
    const cvNo = cellNumberText(cellOf(cells, 'cvNo'));

    // Above the first entry: the beginning balance.
    if (!rows.length && beginningCell === null && !ledgerColumns.some(({ col }) => cellCents(cells[col]))) {
      const labelled = /beginning|balance\s*(brought|carried|forward)/i.test(`${particulars} ${text(rawDate)}`);
      const balance = cellCents(cellOf(cells, 'balance'));
      const from: LedgerField = balance === null && labelled ? 'debit' : 'balance';
      const cents = from === 'balance' ? balance : cellCents(cellOf(cells, 'debit'));
      if (cents !== null && (labelled || (!text(rawDate) && !particulars && !orNo && !cvNo))) {
        beginningCents = cents;
        beginningCell = `${columnLetter(fields[from]!)}${sheetRow}`;
        systemBalance = cents;
        continue;
      }
      if (labelled) continue;
    }
    // A row of totals under or between the entries is not an entry.
    if (!orNo && !cvNo && !cellDate(rawDate, book.date1904) && /^(grand|sub)?[\s-]*totals?\s*:?$/i.test(particulars || text(rawDate))) {
      skipped.push({ sheetRow, text: particulars || text(rawDate), reason: 'Row of totals' });
      continue;
    }
    const amounts = (block: typeof incomeBlock) => {
      const found: SheetAmount[] = [];
      for (const { col, header, key, known } of block) {
        const cell = cells[col];
        if (cell === null || cell === undefined || text(cell) === '') continue;
        if (isCancelled(cell)) continue;
        const cents = cellCents(cell);
        // An unknown column is checked once it has a category.
        if (cents === null && categories.length && !known) continue;
        if (cents === null) errors.push(`Row ${sheetRow}, ${header} (${columnLetter(col)}): "${text(cell)}" is not an amount.`);
        else if (cents < 0) errors.push(`Row ${sheetRow}, ${header} (${columnLetter(col)}): negative amount ${text(cell)}. Enter it as an entry of the other kind.`);
        else if (cents > 0) found.push({ key, cents });
      }
      return found;
    };
    const income = amounts(incomeBlock);
    const expense = amounts(expenseBlock);
    const cancelled = [...(['particulars', 'orNo', 'debit', 'cvNo', 'credit'] as const).map((field) => cellOf(cells, field)), ...ledgerColumns.map(({ col }) => cells[col])].some(isCancelled);
    const hasContent = Boolean(particulars || orNo || cvNo || income.length || expense.length || (rawDate !== null && rawDate !== undefined && text(rawDate)));

    // The sheet's own running balance (G), compared with the sum of the amounts so far.
    const incomeCents = sumCents(income);
    const expenseCents = sumCents(expense);
    systemBalance += incomeCents - expenseCents;
    const sheetBalance = cellCents(cellOf(cells, 'balance'));
    if (sheetBalance !== null && typeof cellOf(cells, 'balance') === 'number') {
      const gap = sheetBalance - systemBalance;
      if (gap !== previousGap) balanceBreaks.push({ sheetRow, jump: gap - previousGap, sheetBalance, systemBalance });
      previousGap = gap;
      sheetEnding = { cents: sheetBalance, sheetRow, cell: `${columnLetter(fields.balance!)}${sheetRow}` };
    }
    if (!hasContent) continue;
    cells.forEach((cell, col) => { if (!taken.has(col) && !layout.headers[col] && typeof cell === 'number' && cell !== 0) unnamed.add(col); });

    // The date, kept inside the year being imported.
    let date = cellDate(rawDate, book.date1904);
    if (date) dateYears.set(Number(date.slice(0, 4)), (dateYears.get(Number(date.slice(0, 4))) ?? 0) + 1);
    let dateNote: string | null = null;
    if (!date && text(rawDate)) dateNote = `"${text(rawDate)}" is not a date; `;
    if (!date) {
      date = previousDate ?? `${year}-01-01`;
      dateNote = `${dateNote ?? 'No date; '}used ${date}, the date above.`;
    } else if (Number(date.slice(0, 4)) !== year) {
      const moved = moveIntoYear(date, year);
      dateNote = `Dated ${date}, outside ${year}; imported as ${moved}.`;
      date = moved;
    }
    previousDate = date;

    const typedDebit = cellCents(cellOf(cells, 'debit'));
    const typedCredit = cellCents(cellOf(cells, 'credit'));
    if (typedDebit !== null && typedDebit !== incomeCents && typeof cellOf(cells, 'debit') === 'number') typedMismatch.push({ sheetRow, column: 'Debit', typed: typedDebit, categories: incomeCents });
    if (typedCredit !== null && typedCredit !== expenseCents && typeof cellOf(cells, 'credit') === 'number') typedMismatch.push({ sheetRow, column: 'Credit', typed: typedCredit, categories: expenseCents });

    const row: LedgerSheetRow = { sheetRow, date, dateNote, particulars, orNo, cvNo, income, expense, cancelled };
    if (!income.length && !expense.length) {
      if (!orNo) skipped.push({ sheetRow, text: [particulars, cvNo].filter(Boolean).join(' · ') || '(nothing)', reason: cancelled ? 'Cancelled, no amount' : 'No amount' });
    }
    if (!particulars && (income.length || expense.length)) errors.push(`Row ${sheetRow}: the amounts have no particulars.`);
    rows.push(row);
  }

  // OR# on the ledger sheet: each once.
  const ledgerOr = new Map<string, LedgerSheetRow>();
  for (const row of rows) {
    if (!row.orNo) continue;
    const key = row.orNo.toUpperCase();
    if (ledgerOr.has(key)) errors.push(`OR# ${row.orNo} is on rows ${ledgerOr.get(key)!.sheetRow} and ${row.sheetRow} of the ledger sheet.`);
    else ledgerOr.set(key, row);
  }

  // Cash receipts sheet.
  let receiptsSheet = findReceiptsSheet(book.sheetNames.filter((name) => name !== ledgerSheet)) ?? null;
  const receipts: CashReceiptRow[] = [];
  const crRow = receiptsSheet === null ? null
    : bestHeaderRow(book, receiptsSheet, categories, (item) => item.fields.date !== undefined && item.fields.particulars !== undefined && item.fields.orNo !== undefined);
  if (crRow === null) receiptsSheet = null;
  if (receiptsSheet !== null && crRow !== null) {
    const crGrid = book.sheets[receiptsSheet] ?? [];
    const crLayout = readLayout(crGrid, crRow, book.merges?.[receiptsSheet], receiptsSheet, undefined, categories);
    // Every amount here is a receipt: it shares the ledger sheet's income column of the same name.
    const crBlock = crLayout.columns.map(({ col, header, nameKey }) => {
      const same = columns.find((column) => column.type === 'income' && nameKey !== null && column.nameKey === nameKey);
      const where = `${receiptsSheet!.trim()} ${columnLetter(col)}`;
      if (same) same.where.push(where);
      else columns.push({ key: `receipts:${columnLetter(col)}`, header, type: 'income', where: [where], col: null, nameKey, categoryId: null });
      return { col, key: same?.key ?? `receipts:${columnLetter(col)}` };
    });
    const crCell = (cells: Cell[], field: LedgerField) => cells[crLayout.fields[field]!];
    const seen = new Set<string>();
    for (let r = crRow + 1; r < crGrid.length; r += 1) {
      const cells = crGrid[r] ?? [];
      const date = cellDate(crCell(cells, 'date'), book.date1904);
      const orNo = cellNumberText(crCell(cells, 'orNo'));
      // Receipts have a date and an OR#; the summary block under them has neither date nor receipt.
      if (!date || !orNo) continue;
      const amounts: SheetAmount[] = [];
      for (const { col, key } of crBlock) {
        const cents = cellCents(cells[col]);
        if (cents && cents > 0) amounts.push({ key, cents });
      }
      const cancelled = cells.some(isCancelled);
      const key = orNo.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      receipts.push({ sheetRow: r + 1, date: Number(date.slice(0, 4)) === year ? date : moveIntoYear(date, year), particulars: text(crCell(cells, 'particulars')), orNo, amounts, total: sumCents(amounts), cancelled });
    }
  }
  const receiptByOr = new Map(receipts.map((receipt) => [receipt.orNo.toUpperCase(), receipt]));

  const noAmount: ImportPlan['noAmount'] = [];
  const amountDiffers: ImportPlan['amountDiffers'] = [];
  for (const row of rows) {
    if (!row.orNo) continue;
    const receipt = receiptByOr.get(row.orNo.toUpperCase()) ?? null;
    const ledgerCents = sumCents(row.income);
    if (!row.income.length && !row.expense.length) noAmount.push({ row, receipt: receipt && !receipt.cancelled && receipt.total > 0 ? receipt : null });
    else if (row.income.length && receipt && !receipt.cancelled && receipt.total > 0 && receipt.total !== ledgerCents) amountDiffers.push({ row, receipt, ledgerCents });
  }
  const onlyInReceipts = receipts.filter((receipt) => !ledgerOr.has(receipt.orNo.toUpperCase()) && !receipt.cancelled && receipt.total > 0);

  const nameYear = /(20\d{2})/.exec(ledgerSheet)?.[1];
  const datesYear = [...dateYears].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    fileName: book.fileName, ledgerSheet, headerRow, receiptsSheet, sheetYear: nameYear ? Number(nameYear) : datesYear, year, beginningCents, beginningCell,
    unnamed: [...unnamed].sort((a, b) => a - b).map(columnLetter), columns, rows, receipts, noAmount, onlyInReceipts, amountDiffers, typedMismatch, balanceBreaks, sheetEnding, skipped, errors,
  };
}

/** Column key -> category id: the one chosen by hand, else by name (case, spaces and the sheet's spellings ignored). */
export function resolveColumns(plan: ImportPlan, categories: LedgerCategory[], columnMap: Map<string, number>): Map<string, number> {
  const byKey = new Map(categories.map((category) => [`${category.type}:${headerKey(category.name)}`, category.id]));
  const resolved = new Map<string, number>();
  for (const column of plan.columns) {
    const id = column.categoryId ?? columnMap.get(column.key) ?? byKey.get(`${column.type}:${column.nameKey}`);
    if (id) resolved.set(column.key, id);
  }
  return resolved;
}

/** The entries to send, in the sheet's order, with the versions the person chose, and their totals. */
export function buildImport(plan: ImportPlan, categories: LedgerCategory[], choices: ImportChoices): ImportResult {
  const resolved = resolveColumns(plan, categories, choices.columnMap);
  const unresolvedKeys = new Set<string>();
  const byCategory = new Map<number, number>();
  const entries: ImportEntryInput[] = [];
  const receiptByOr = new Map(plan.receipts.map((receipt) => [receipt.orNo.toUpperCase(), receipt]));

  const linesOf = (amounts: SheetAmount[]) => {
    const merged = new Map<number, number>();
    for (const amount of amounts) {
      const id = resolved.get(amount.key);
      if (!id) { unresolvedKeys.add(amount.key); continue; }
      merged.set(id, (merged.get(id) ?? 0) + amount.cents);
    }
    return [...merged].map(([categoryId, cents]) => ({ categoryId, cents }));
  };
  const add = (entry: Omit<ImportEntryInput, 'lines'>, lines: Array<{ categoryId: number; cents: number }>) => {
    if (!lines.length) return;
    for (const line of lines) byCategory.set(line.categoryId, (byCategory.get(line.categoryId) ?? 0) + line.cents);
    entries.push({ ...entry, lines: lines.map((line) => ({ categoryId: line.categoryId, amount: centsToText(line.cents) })) });
  };
  const fromReceipt = (receipt: CashReceiptRow, source: string) =>
    add({ source, entryDate: receipt.date, entryType: 'receipt', particulars: receipt.particulars || '(no particulars)', orNo: receipt.orNo, cvNo: null, remarks: null }, linesOf(receipt.amounts));

  for (const row of plan.rows) {
    const both = row.income.length > 0 && row.expense.length > 0;
    const receipt = row.orNo ? receiptByOr.get(row.orNo.toUpperCase()) : undefined;
    const useReceipt = Boolean(row.orNo && receipt && choices.useReceiptsVersion.has(row.orNo.toUpperCase()) && !receipt.cancelled && receipt.total > 0);
    if (useReceipt && receipt) fromReceipt(receipt, `Row ${row.sheetRow} (Cash receipts row ${receipt.sheetRow})`);
    else if (row.income.length) {
      add({ source: `Row ${row.sheetRow}${both ? ' (receipt)' : ''}`, entryDate: row.date, entryType: 'receipt', particulars: row.particulars, orNo: row.orNo, cvNo: null, remarks: null }, linesOf(row.income));
    }
    if (row.expense.length) {
      add({
        source: `Row ${row.sheetRow}${both ? ' (disbursement)' : ''}`, entryDate: row.date, entryType: 'disbursement', particulars: row.particulars,
        orNo: null, cvNo: row.cvNo, remarks: both || !row.orNo ? null : `OR# ${row.orNo} on the Excel row`,
      }, linesOf(row.expense));
    }
  }
  for (const receipt of plan.onlyInReceipts) {
    if (choices.addFromReceipts.has(receipt.orNo.toUpperCase())) fromReceipt(receipt, `Cash receipts row ${receipt.sheetRow}`);
  }

  const receipts = entries.filter((entry) => entry.entryType === 'receipt');
  const disbursements = entries.filter((entry) => entry.entryType === 'disbursement');
  const total = (list: ImportEntryInput[]) => list.reduce((sum, entry) => sum + entry.lines.reduce((lineSum, line) => lineSum + (parseCents(line.amount) ?? 0), 0), 0);
  return {
    entries, receipts: receipts.length, disbursements: disbursements.length, debit: total(receipts), credit: total(disbursements), byCategory,
    unresolved: plan.columns.filter((column) => unresolvedKeys.has(column.key)),
  };
}

export interface ExistingEntry {
  entry: ImportEntryInput;
  ledger: LedgerEntry;
  /**
   * same: this OR# or CV# is in the ledger with the same date and amount.
   * differs: it is there with another date or amount.
   * alike: no number in common, but the same date, particulars, categories and amounts.
   */
  match: 'same' | 'differs' | 'alike';
}

/**
 * Leaves out what the ledger already has, so a file that also holds earlier months adds only
 * its new entries. An OR# or CV# already used is always left out (the ledger's entry stays);
 * an entry that is only alike is added when its `source` is in `addAnyway`.
 */
export function leaveOutExisting(result: ImportResult, ledger: LedgerEntry[], addAnyway: Set<string> = new Set()): { result: ImportResult; existing: ExistingEntry[] } {
  type Compared = Pick<LedgerEntry, 'entryDate' | 'entryType' | 'particulars' | 'lines'>;
  const cents = (entry: Compared) => entry.lines.reduce((sum, line) => sum + (parseCents(line.amount) ?? 0), 0);
  const content = (entry: Compared) => [
    entry.entryDate, entry.entryType, text(entry.particulars).toLowerCase(),
    ...entry.lines.map((line) => `${line.categoryId}:${parseCents(line.amount) ?? 0}`).sort(),
  ].join('|');
  const numbers = (entry: Pick<LedgerEntry, 'orNo' | 'cvNo'> | ImportEntryInput) => [entry.orNo && `or:${entry.orNo.trim().toUpperCase()}`, entry.cvNo && `cv:${entry.cvNo.trim().toUpperCase()}`].filter((key): key is string => Boolean(key));

  const byNumber = new Map(ledger.flatMap((entry) => numbers(entry).map((key) => [key, entry] as const)));
  const found = new Map<ImportEntryInput, ExistingEntry>();
  const taken = new Set<number>();
  for (const entry of result.entries) {
    const match = numbers(entry).map((key) => byNumber.get(key)).find(Boolean);
    if (!match) continue;
    taken.add(match.id);
    found.set(entry, { entry, ledger: match, match: match.entryDate === entry.entryDate && match.entryType === entry.entryType && cents(match) === cents(entry) ? 'same' : 'differs' });
  }
  // Each ledger entry answers for one entry of the file: two equal payments against one in the ledger leave one to add.
  const byContent = new Map<string, LedgerEntry[]>();
  for (const entry of ledger) if (!taken.has(entry.id)) byContent.set(content(entry), [...(byContent.get(content(entry)) ?? []), entry]);
  for (const entry of result.entries) {
    if (found.has(entry)) continue;
    // Two different numbers are two different entries, however alike the rest is.
    const same = byContent.get(content(entry)) ?? [];
    const at = same.findIndex((item) => !(numbers(item).length && numbers(entry).length));
    if (at >= 0) found.set(entry, { entry, ledger: same.splice(at, 1)[0], match: 'alike' });
  }

  const entries = result.entries.filter((entry) => { const item = found.get(entry); return !item || (item.match === 'alike' && addAnyway.has(entry.source)); });
  const receipts = entries.filter((entry) => entry.entryType === 'receipt');
  const disbursements = entries.filter((entry) => entry.entryType === 'disbursement');
  const byCategory = new Map<number, number>();
  for (const line of entries.flatMap((entry) => entry.lines)) byCategory.set(line.categoryId, (byCategory.get(line.categoryId) ?? 0) + (parseCents(line.amount) ?? 0));
  const total = (list: ImportEntryInput[]) => list.reduce((sum, entry) => sum + cents(entry), 0);
  return {
    result: { ...result, entries, receipts: receipts.length, disbursements: disbursements.length, debit: total(receipts), credit: total(disbursements), byCategory },
    existing: [...found.values()],
  };
}

export interface FileStart {
  /** The date of the file's first entry; null when it has none. */
  date: string | null;
  /** True when the ledger has entries before that date: the file goes on from them. */
  continues: boolean;
  /** The ledger's balance just before the file's first entry, in centavos. */
  ledgerCents: number;
  /** The file's own beginning balance is that balance; null when the file has none. */
  agrees: boolean | null;
}

/** Where the file starts in the ledger. A file of October to December begins with the balance of September, not with the year's beginning balance. */
export function fileStart(plan: ImportPlan, entries: ImportEntryInput[], ledger: LedgerEntry[], yearBeginning: number): FileStart {
  const date = entries[0]?.entryDate ?? null;
  const upTo = (include: (entry: LedgerEntry) => boolean) => ledger.filter(include).reduce(
    (sum, entry) => sum + (entry.entryType === 'receipt' ? 1 : -1) * entry.lines.reduce((lines, line) => lines + (parseCents(line.amount) ?? 0), 0), yearBeginning);
  const before = date === null ? yearBeginning : upTo((entry) => entry.entryDate < date);
  // The ledger may already have entries of that same day.
  const sameDay = date === null ? yearBeginning : upTo((entry) => entry.entryDate <= date);
  const continues = date !== null && ledger.some((entry) => entry.entryDate < date);
  const ledgerCents = continues && plan.beginningCents === sameDay ? sameDay : before;
  return { date, continues, ledgerCents, agrees: plan.beginningCents === null ? null : plan.beginningCents === ledgerCents };
}

/** Reads an .xlsx/.xls file in the browser into plain grids (values, not formulas). */
export async function readWorkbookFile(file: File): Promise<WorkbookData> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, cellFormula: false, cellHTML: false, cellStyles: false });
  const sheets: Record<string, Grid> = {};
  const merges: Record<string, MergeRange[]> = {};
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    merges[name] = sheet?.['!merges'] ?? [];
    if (!sheet?.['!ref']) { sheets[name] = []; continue; }
    const end = XLSX.utils.decode_range(sheet['!ref']).e;
    // From A1, so grid[0] is row 1 whatever the sheet's used range.
    const range = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: end.r, c: Math.min(end.c, 400) } });
    sheets[name] = XLSX.utils.sheet_to_json<Cell[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true, range });
  }
  return { fileName: file.name, sheetNames: workbook.SheetNames, sheets, date1904: Boolean(workbook.Workbook?.WBProps?.date1904), merges };
}
