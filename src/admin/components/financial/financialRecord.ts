// The harvester financial record: one ledger sheet per machine (e.g. YANMAR,
// KUBOTA), one row per day's operation, as kept on paper by the office. Each
// row has the client, the area harvested, the harvest (ani) and the
// cooperative's share (hunos) in sacks, the day's expenses, and any palay sold
// (kilos and sales).
//
// Five expenses follow from the row itself, as on the paper ledger:
//   Sako         = Ani × ₱10       (sacks)
//   Canvas       = Ani × ₱5
//   Bilad        = Hunos × ₱30     (drying)
//   Per diem     = Area × ₱150
//   Direct labor = Ani × ₱21
// The rates are kept per sheet. Any of these can be typed over for one row; clearing
// the cell makes it automatic again.
//
// Save keeps the sheets on the server for every administrator (useSharedBook);
// until then they are kept in this browser (localStorage) as they are typed.

export type NumericField =
  | 'area' | 'ani' | 'hunos' | 'diesel' | 'sako' | 'maintenance' | 'misc' | 'food'
  | 'bilad' | 'canvas' | 'perDiem' | 'directLabor' | 'kilos' | 'sales';
export type AutoField = 'sako' | 'canvas' | 'bilad' | 'perDiem' | 'directLabor';
export type RateKey = 'sakoPerAni' | 'canvasPerAni' | 'biladPerHunos' | 'perDiemPerHectare' | 'directLaborPerAni' | 'foodPerDay';

export type Rates = Record<RateKey, string>;

export interface LedgerRow {
  id: string;
  /** YYYY-MM-DD, or '' when not given. */
  date: string;
  client: string;
  /** What was typed in each number cell. */
  values: Partial<Record<NumericField, string>>;
  /** Automatic cells typed over for this row. */
  manual: Partial<Record<AutoField, boolean>>;
  /** Marked in yellow on the sheet, as on the paper ledger. */
  highlight?: boolean;
}

export interface LedgerSheet {
  id: string;
  /** The machine, e.g. YANMAR. */
  machine: string;
  /** Optional: the season or period, printed beside the machine. */
  period: string;
  rates: Rates;
  rows: LedgerRow[];
}

export interface FinancialRecordBook {
  version: 1;
  activeSheetId: string;
  sheets: LedgerSheet[];
}

export interface ColumnDef {
  key: NumericField;
  /** As printed on the sheet. */
  label: string;
  /** Explains the column on screen. */
  hint: string;
  /** Counted in the total expenses. */
  expense: boolean;
}

export const COLUMNS: ColumnDef[] = [
  { key: 'area', label: 'AREA', hint: 'Area harvested, hectares', expense: false },
  { key: 'ani', label: 'ANI', hint: 'Harvest, sacks', expense: false },
  { key: 'hunos', label: 'HUNOS', hint: "The cooperative's share, sacks", expense: false },
  { key: 'diesel', label: 'DIESEL', hint: 'Diesel, ₱', expense: true },
  { key: 'sako', label: 'SAKO', hint: 'Sacks, ₱', expense: true },
  { key: 'maintenance', label: 'MAINTENANCE', hint: 'Maintenance and repairs, ₱', expense: true },
  { key: 'misc', label: 'MISC', hint: 'Miscellaneous, ₱', expense: true },
  { key: 'food', label: 'FOOD', hint: 'Food, ₱', expense: true },
  { key: 'bilad', label: 'BILAD', hint: 'Drying, ₱', expense: true },
  { key: 'canvas', label: 'CANVAS', hint: 'Canvas, ₱', expense: true },
  { key: 'perDiem', label: 'PER DIEM', hint: 'Per diem, ₱', expense: true },
  { key: 'directLabor', label: 'DIRECT LABOR', hint: 'Direct labor, ₱', expense: true },
  { key: 'kilos', label: 'KILOS', hint: 'Palay sold, kilograms', expense: false },
  { key: 'sales', label: 'SALES', hint: 'Palay sales, ₱', expense: false },
];

export const EXPENSE_FIELDS = COLUMNS.filter((column) => column.expense).map((column) => column.key);

/** Each automatic cell: the row value it is computed from and the sheet rate it is multiplied by. */
export const AUTO_FIELDS: Record<AutoField, { from: 'ani' | 'hunos' | 'area'; rate: RateKey }> = {
  sako: { from: 'ani', rate: 'sakoPerAni' },
  canvas: { from: 'ani', rate: 'canvasPerAni' },
  bilad: { from: 'hunos', rate: 'biladPerHunos' },
  perDiem: { from: 'area', rate: 'perDiemPerHectare' },
  directLabor: { from: 'ani', rate: 'directLaborPerAni' },
};

export const isAutoField = (key: NumericField): key is AutoField => key in AUTO_FIELDS;

export const RATE_FIELDS: Array<{ key: RateKey; label: string; unit: string }> = [
  { key: 'sakoPerAni', label: 'Sako', unit: '₱ per sack of ani' },
  { key: 'canvasPerAni', label: 'Canvas', unit: '₱ per sack of ani' },
  { key: 'biladPerHunos', label: 'Bilad', unit: '₱ per sack of hunos' },
  { key: 'perDiemPerHectare', label: 'Per diem', unit: '₱ per hectare' },
  { key: 'directLaborPerAni', label: 'Direct labor', unit: '₱ per sack of ani' },
  { key: 'foodPerDay', label: 'Food', unit: '₱ filled in on a new row' },
];

export const DEFAULT_RATES: Rates = {
  sakoPerAni: '10',
  canvasPerAni: '5',
  biladPerHunos: '30',
  perDiemPerHectare: '150',
  directLaborPerAni: '21',
  foodPerDay: '900',
};

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

/** A typed number: commas and spaces are ignored; '' or anything else that is not a number is null. */
export function parseNumber(value: string | null | undefined): number | null {
  const text = String(value ?? '').replace(/[,\s₱]/g, '');
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

const round = (value: number, places = 4) => Math.round(value * 10 ** places) / 10 ** places;

/** A cell's value: what was typed, or for an automatic cell not typed over, its computed value. null = blank. */
export function cellValue(row: LedgerRow, key: NumericField, rates: Rates): number | null {
  if (isAutoField(key) && !row.manual[key]) {
    const { from, rate } = AUTO_FIELDS[key];
    const base = parseNumber(row.values[from]);
    if (base === null) return null;
    return round(base * (parseNumber(rates[rate]) ?? 0), 2);
  }
  return parseNumber(row.values[key]);
}

/** Adds values in ten-thousandths, so totals never show floating-point noise. */
export function sumValues(values: Array<number | null>) {
  return values.reduce<number>((total, value) => total + Math.round((value ?? 0) * 10000), 0) / 10000;
}

export interface SheetTotals {
  columns: Record<NumericField, number>;
  /** Diesel through direct labor. */
  expenses: number;
  sales: number;
  /** Sales less expenses. */
  net: number;
}

/** The rows that count and are printed: empty rows (e.g. the new one at the end) are left out. */
export const filledRows = (sheet: LedgerSheet) => sheet.rows.filter((row) => !isRowEmpty(row));

export function sheetTotals(sheet: LedgerSheet): SheetTotals {
  const rows = filledRows(sheet);
  const columns = Object.fromEntries(
    COLUMNS.map(({ key }) => [key, sumValues(rows.map((row) => cellValue(row, key, sheet.rates)))]),
  ) as Record<NumericField, number>;
  const expenses = sumValues(EXPENSE_FIELDS.map((key) => columns[key]));
  return { columns, expenses, sales: columns.sales, net: round(columns.sales - expenses) };
}

export function newRow(rates: Rates, date = ''): LedgerRow {
  const food = parseNumber(rates.foodPerDay);
  return { id: newId(), date, client: '', values: food ? { food: String(food) } : {}, manual: {} };
}

/** Whether nothing was entered in the row (a new row's food does not count). */
export function isRowEmpty(row: LedgerRow) {
  return !row.date && !row.client.trim() && !row.highlight
    && Object.entries(row.values).every(([key, value]) => key === 'food' || !String(value ?? '').trim());
}

export function newSheet(machine = '', rates: Rates = DEFAULT_RATES): LedgerSheet {
  return { id: newId(), machine, period: '', rates: { ...rates }, rows: [newRow(rates)] };
}

export function newBook(): FinancialRecordBook {
  const sheet = newSheet();
  return { version: 1, activeSheetId: sheet.id, sheets: [sheet] };
}

/** Rows with a date first, oldest first; rows without a date keep their order after them. */
export function sortRowsByDate(rows: LedgerRow[]) {
  const dated = rows.filter((row) => row.date).sort((a, b) => a.date.localeCompare(b.date));
  return [...dated, ...rows.filter((row) => !row.date)];
}

/** 2026-09-25 → 9/25/2026, as written on the sheet. */
export function sheetDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${Number(match[2])}/${Number(match[3])}/${match[1]}` : value;
}

/** A cell on the sheet: commas, up to two decimals; blank when empty. */
export function formatCell(value: number | null) {
  if (value === null) return '';
  return value.toLocaleString('en-PH', { maximumFractionDigits: 2 });
}

/** A total on the sheet: commas and two decimals, e.g. 266,402.00. */
export function formatTotal(value: number) {
  return value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export const sheetTitle = (sheet: LedgerSheet) => sheet.machine.trim() || 'Untitled machine';

/**
 * A tractor's sheet: its area is the area operated (plowed, harrowed), not harvested.
 * It is a tractor's when its name says so (e.g. "Tractor w/ Rotavator 1") or it is the
 * name of one of the cooperative's tractors (tractorNames, in lower case).
 */
export function isTractorSheet(sheet: Pick<LedgerSheet, 'machine'>, tractorNames: ReadonlySet<string> = new Set()) {
  const name = sheet.machine.trim().toLowerCase();
  return name.includes('tractor') || tractorNames.has(name);
}

export const areaLabel = (tractor: boolean) => (tractor ? 'Area operated' : 'Area harvested');

// ---- Kept in this browser -------------------------------------------------

export const STORAGE_KEY = 'acifac.financialRecord.v1';

const isText = (value: unknown): value is string => typeof value === 'string';

function cleanRow(value: unknown): LedgerRow | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<LedgerRow>;
  const values: LedgerRow['values'] = {};
  for (const { key } of COLUMNS) {
    const typed = row.values?.[key];
    if (isText(typed)) values[key] = typed;
  }
  const manual: LedgerRow['manual'] = {};
  for (const key of Object.keys(AUTO_FIELDS) as AutoField[]) if (row.manual?.[key] === true) manual[key] = true;
  return {
    id: isText(row.id) && row.id ? row.id : newId(),
    date: isText(row.date) ? row.date : '',
    client: isText(row.client) ? row.client : '',
    values,
    manual,
    highlight: row.highlight === true,
  };
}

function cleanSheet(value: unknown): LedgerSheet | null {
  if (!value || typeof value !== 'object') return null;
  const sheet = value as Partial<LedgerSheet>;
  const rates = { ...DEFAULT_RATES };
  for (const { key } of RATE_FIELDS) {
    const rate = sheet.rates?.[key];
    if (isText(rate)) rates[key] = rate;
  }
  const rows = Array.isArray(sheet.rows) ? sheet.rows.map(cleanRow).filter((row): row is LedgerRow => row !== null) : [];
  return {
    id: isText(sheet.id) && sheet.id ? sheet.id : newId(),
    machine: isText(sheet.machine) ? sheet.machine : '',
    period: isText(sheet.period) ? sheet.period : '',
    rates,
    rows,
  };
}

/** A book read back (from this browser or the server), or null when it has no sheet that can be read. */
export function cleanBook(value: unknown): FinancialRecordBook | null {
  if (!value || typeof value !== 'object') return null;
  const parsed = value as Partial<FinancialRecordBook>;
  const sheets = Array.isArray(parsed.sheets) ? parsed.sheets.map(cleanSheet).filter((sheet): sheet is LedgerSheet => sheet !== null) : [];
  if (!sheets.length) return null;
  const activeSheetId = sheets.some((sheet) => sheet.id === parsed.activeSheetId) ? String(parsed.activeSheetId) : sheets[0].id;
  return { version: 1, activeSheetId, sheets };
}

/** Whether any sheet has a row entered. */
export const bookHasRows = (book: FinancialRecordBook) => book.sheets.some((sheet) => filledRows(sheet).length > 0);

/** The saved sheets, or a new book with one empty sheet when there are none (or they cannot be read). */
export function loadBook(storage: Pick<Storage, 'getItem'> | null = safeStorage()): FinancialRecordBook {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return (raw && cleanBook(JSON.parse(raw))) || newBook();
  } catch {
    return newBook();
  }
}

/** false when the browser would not keep it (private window, storage full or blocked). */
export function saveBook(book: FinancialRecordBook, storage: Pick<Storage, 'setItem'> | null = safeStorage()) {
  try {
    if (!storage) return false;
    storage.setItem(STORAGE_KEY, JSON.stringify(book));
    return true;
  } catch {
    return false;
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
