// One-time import of the Excel cash book ("LEDGER 2026 - Ms.A.xlsx").
//
// Sheet "LEDGER 2026 " (trailing space; its copy "LEDGER 2026 (5)" is ignored):
// row 2 headers, G3 the beginning balance, entries from row 4. A = date (often an
// Excel date serial), B = particulars, C = OR#, E = CV#, the income columns from I
// (receipts) and the expense columns after the blank column (disbursements). The
// sheet's own Debit, Credit and Balance (D, F, G) and its totals in row 1 are not
// imported: the system adds everything up from the category amounts. They are
// only compared, to show where the sheet's own figures went wrong.
//
// Sheet "Cash receipts 2026" (headers in row 2, receipts from row 5, income columns
// from E) is compared OR# by OR# with the ledger sheet; the person ticks which
// version to keep.
//
// Everything here works on plain grids of cell values, so it runs without a browser.
import type { CategoryType, ImportEntryInput, LedgerCategory } from './api';
import { centsToText, parseCents } from './money';

export type Cell = string | number | boolean | null;
/** grid[0] is the sheet's row 1, grid[r][0] its column A. */
export type Grid = Cell[][];
export interface WorkbookData { fileName: string; sheetNames: string[]; sheets: Record<string, Grid>; date1904: boolean }

export interface ImportColumn { key: string; header: string; type: CategoryType; where: string[] }
export interface SheetAmount { key: string; cents: number }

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
  receiptsSheet: string | null;
  /** The year in the sheet's name, e.g. 2026. */
  sheetYear: number | null;
  /** The year being imported into: every date is put inside it. */
  year: number;
  /** G3 of the ledger sheet, in centavos. */
  beginningCents: number | null;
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
  sheetEnding: { cents: number; sheetRow: number } | null;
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
const LETTER = (letters: string) => letters.split('').reduce((value, char) => value * 26 + char.charCodeAt(0) - 64, 0) - 1;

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

/** The headers of one block of columns: contiguous non-empty headers starting at `from`. */
function headerBlock(headers: Cell[], from: number): Array<{ col: number; header: string }> {
  const block: Array<{ col: number; header: string }> = [];
  for (let col = from; col < headers.length && text(headers[col]); col += 1) block.push({ col, header: text(headers[col]) });
  return block;
}

const sumCents = (amounts: SheetAmount[]) => amounts.reduce((sum, amount) => sum + amount.cents, 0);

// ---------- the plan ----------

export const findLedgerSheet = (names: string[]) =>
  names.find((name) => /^ledger\s*\d{4} $/i.test(name)) ?? names.find((name) => /^ledger\s*\d{4}$/i.test(name.trim()));
export const findReceiptsSheet = (names: string[]) => names.find((name) => /^cash\s*receipts/i.test(name.trim()));

/** Reads the workbook into what would be imported into `year`, with everything the person should look at first. */
export function planImport(book: WorkbookData, year: number): ImportPlan {
  const ledgerSheet = findLedgerSheet(book.sheetNames);
  if (!ledgerSheet) throw new Error('This file has no sheet named like "LEDGER 2026". Choose the cash book file.');
  const grid = book.sheets[ledgerSheet] ?? [];
  const errors: string[] = [];
  const columns = new Map<string, ImportColumn>();
  const addColumn = (key: string, header: string, type: CategoryType, where: string) => {
    const known = columns.get(key);
    if (known) {
      if (known.type !== type) errors.push(`"${header}" is an income column on one sheet and an expense column on the other.`);
      known.where.push(where);
    } else columns.set(key, { key, header, type, where: [where] });
  };

  // Headers: income from column I, expenses from the first header after the blank column that ends them.
  const headers = grid[1] ?? [];
  const incomeBlock = headerBlock(headers, LETTER('I'));
  let expenseStart = (incomeBlock.at(-1)?.col ?? LETTER('S')) + 1;
  while (expenseStart < headers.length && !text(headers[expenseStart])) expenseStart += 1;
  const expenseBlock = headerBlock(headers, expenseStart);
  if (!incomeBlock.length || !expenseBlock.length) throw new Error(`The headers of "${ledgerSheet.trim()}" were not found in row 2 (income from column I, expenses after them).`);
  for (const { col, header } of incomeBlock) addColumn(headerKey(header), header, 'income', `${ledgerSheet.trim()} ${columnLetter(col)}`);
  for (const { col, header } of expenseBlock) addColumn(headerKey(header), header, 'expense', `${ledgerSheet.trim()} ${columnLetter(col)}`);
  const incomeKeys = new Set(incomeBlock.map(({ header }) => headerKey(header)));
  for (const { header } of expenseBlock) if (incomeKeys.has(headerKey(header))) errors.push(`"${header}" is both an income and an expense column.`);

  const beginningCents = cellCents(grid[2]?.[LETTER('G')]);
  const rows: LedgerSheetRow[] = [];
  const skipped: ImportPlan['skipped'] = [];
  const typedMismatch: ImportPlan['typedMismatch'] = [];
  const balanceBreaks: ImportPlan['balanceBreaks'] = [];
  let sheetEnding: ImportPlan['sheetEnding'] = null;
  let systemBalance = beginningCents ?? 0;
  let previousGap = 0;
  let previousDate: string | null = null;

  for (let r = 3; r < grid.length; r += 1) {
    const cells = grid[r] ?? [];
    const sheetRow = r + 1;
    const amounts = (block: typeof incomeBlock) => {
      const found: SheetAmount[] = [];
      for (const { col, header } of block) {
        const cell = cells[col];
        if (cell === null || cell === undefined || text(cell) === '') continue;
        if (isCancelled(cell)) continue;
        const cents = cellCents(cell);
        if (cents === null) errors.push(`Row ${sheetRow}, ${header} (${columnLetter(col)}): "${text(cell)}" is not an amount.`);
        else if (cents < 0) errors.push(`Row ${sheetRow}, ${header} (${columnLetter(col)}): negative amount ${text(cell)}. Enter it as an entry of the other kind.`);
        else if (cents > 0) found.push({ key: headerKey(header), cents });
      }
      return found;
    };
    const income = amounts(incomeBlock);
    const expense = amounts(expenseBlock);
    const particulars = text(cells[1]);
    const orNo = cellNumberText(cells[2]);
    const cvNo = cellNumberText(cells[4]);
    const cancelled = [cells[1], cells[2], cells[3], cells[4], cells[5], ...incomeBlock.map(({ col }) => cells[col]), ...expenseBlock.map(({ col }) => cells[col])].some(isCancelled);
    const rawDate = cells[0];
    const hasContent = Boolean(particulars || orNo || cvNo || income.length || expense.length || (rawDate !== null && rawDate !== undefined && text(rawDate)));

    // The sheet's own running balance (G), compared with the sum of the amounts so far.
    const incomeCents = sumCents(income);
    const expenseCents = sumCents(expense);
    systemBalance += incomeCents - expenseCents;
    const sheetBalance = cellCents(cells[LETTER('G')]);
    if (sheetBalance !== null && typeof cells[LETTER('G')] === 'number') {
      const gap = sheetBalance - systemBalance;
      if (gap !== previousGap) balanceBreaks.push({ sheetRow, jump: gap - previousGap, sheetBalance, systemBalance });
      previousGap = gap;
      sheetEnding = { cents: sheetBalance, sheetRow };
    }
    if (!hasContent) continue;

    // The date, kept inside the year being imported.
    let date = cellDate(rawDate, book.date1904);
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

    const typedDebit = cellCents(cells[LETTER('D')]);
    const typedCredit = cellCents(cells[LETTER('F')]);
    if (typedDebit !== null && typedDebit !== incomeCents && typeof cells[LETTER('D')] === 'number') typedMismatch.push({ sheetRow, column: 'Debit', typed: typedDebit, categories: incomeCents });
    if (typedCredit !== null && typedCredit !== expenseCents && typeof cells[LETTER('F')] === 'number') typedMismatch.push({ sheetRow, column: 'Credit', typed: typedCredit, categories: expenseCents });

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
  const receiptsSheet = findReceiptsSheet(book.sheetNames) ?? null;
  const receipts: CashReceiptRow[] = [];
  if (receiptsSheet) {
    const crGrid = book.sheets[receiptsSheet] ?? [];
    const crBlock = headerBlock(crGrid[1] ?? [], LETTER('E'));
    for (const { col, header } of crBlock) addColumn(headerKey(header), header, 'income', `${receiptsSheet.trim()} ${columnLetter(col)}`);
    const seen = new Set<string>();
    for (let r = 4; r < crGrid.length; r += 1) {
      const cells = crGrid[r] ?? [];
      const date = cellDate(cells[0], book.date1904);
      const orNo = cellNumberText(cells[2]);
      // Receipts have a date and an OR#; the summary block under them has neither date nor receipt.
      if (!date || !orNo) continue;
      const amounts: SheetAmount[] = [];
      for (const { col, header } of crBlock) {
        const cents = cellCents(cells[col]);
        if (cents && cents > 0) amounts.push({ key: headerKey(header), cents });
      }
      const cancelled = [cells[1], cells[3], ...crBlock.map(({ col }) => cells[col])].some(isCancelled);
      const key = orNo.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      receipts.push({ sheetRow: r + 1, date: Number(date.slice(0, 4)) === year ? date : moveIntoYear(date, year), particulars: text(cells[1]), orNo, amounts, total: sumCents(amounts), cancelled });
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

  const nameYear = /(\d{4})/.exec(ledgerSheet)?.[1];
  return {
    fileName: book.fileName, ledgerSheet, receiptsSheet, sheetYear: nameYear ? Number(nameYear) : null, year, beginningCents,
    columns: [...columns.values()], rows, receipts, noAmount, onlyInReceipts, amountDiffers, typedMismatch, balanceBreaks, sheetEnding, skipped, errors,
  };
}

/** Header key -> category id, by name (case, spaces and the sheet's spellings ignored), then the person's own choices. */
export function resolveColumns(plan: ImportPlan, categories: LedgerCategory[], columnMap: Map<string, number>): Map<string, number> {
  const byKey = new Map(categories.map((category) => [`${category.type}:${headerKey(category.name)}`, category.id]));
  const resolved = new Map<string, number>();
  for (const column of plan.columns) {
    const chosen = columnMap.get(column.key);
    const id = chosen ?? byKey.get(`${column.type}:${column.key}`);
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

/** Reads an .xlsx/.xls file in the browser into plain grids (values, not formulas). */
export async function readWorkbookFile(file: File): Promise<WorkbookData> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, cellFormula: false, cellHTML: false, cellStyles: false });
  const sheets: Record<string, Grid> = {};
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet?.['!ref']) { sheets[name] = []; continue; }
    const end = XLSX.utils.decode_range(sheet['!ref']).e;
    // From A1, so grid[0] is row 1 whatever the sheet's used range.
    const range = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: end.r, c: Math.min(end.c, 400) } });
    sheets[name] = XLSX.utils.sheet_to_json<Cell[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true, range });
  }
  return { fileName: file.name, sheetNames: workbook.SheetNames, sheets, date1904: Boolean(workbook.Workbook?.WBProps?.date1904) };
}
