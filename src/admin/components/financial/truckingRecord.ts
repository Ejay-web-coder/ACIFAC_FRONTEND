// The trucking record: one sheet per truck, one row per trip, as kept by the
// office in Excel ("TRUCKING RECORD"). Each row has the date, the particulars
// (the client, or BACKLOAD), the cargo (CORN, ONION, PALAY), the fare per kilo,
// the net kilos, the pamasahe (what the trip earned), the expenses and food,
// then the shares and the utang.
//
// As on the sheet:
//   Pamasahe       = Fare × Net kg
//   What is shared = Pamasahe − Expenses − Food   (of the whole trip)
//   Maintenance    = 20% of what is shared
//   Driver         = 40% of what is left after maintenance
//   Coop           = 60% of what is left after maintenance
//   Net income     = Maintenance + Coop            (what the cooperative keeps)
// A row whose particulars say BACKLOAD is the return load of the trip above it:
// its pamasahe, expenses and food count with that trip, and the trip's shares are
// shown on its last row. The percents are kept per sheet. Any computed cell can be
// typed over for one row; clearing it makes it automatic again.
//
// Save keeps the sheets on the server for every administrator, like the harvester
// ledgers; until then they are kept in this browser (localStorage).

export type TruckField =
  | 'fare' | 'netKg' | 'pamasahe' | 'expenses' | 'food' | 'maintenance' | 'driver' | 'coop' | 'netIncome' | 'utang';
export type TruckAutoField = 'pamasahe' | 'maintenance' | 'driver' | 'coop' | 'netIncome';
export type TruckMark = 'yellow' | 'red';
export type TruckRateKey = 'maintenancePercent' | 'driverPercent';
export type TruckRates = Record<TruckRateKey, string>;

export interface TruckRow {
  id: string;
  /** YYYY-MM-DD, or '' when not given. */
  date: string;
  /** The client, or BACKLOAD for the return load of the trip above. */
  particulars: string;
  /** What was carried, e.g. CORN, ONION, PALAY. */
  cargo: string;
  values: Partial<Record<TruckField, string>>;
  manual: Partial<Record<TruckAutoField, boolean>>;
  /** Marked in yellow or red, as on the sheet. */
  mark?: TruckMark;
}

export interface TruckSheet {
  id: string;
  /** The truck, e.g. ISUZU ELF. */
  truck: string;
  period: string;
  rates: TruckRates;
  rows: TruckRow[];
}

export interface TruckingBook {
  version: 1;
  activeSheetId: string;
  sheets: TruckSheet[];
}

export interface TruckColumn {
  key: TruckField;
  hint: string;
  unit: string;
}

export const TRUCK_COLUMNS: TruckColumn[] = [
  { key: 'fare', hint: 'Fare per kilo, ₱', unit: '₱/kg' },
  { key: 'netKg', hint: 'Net weight carried, kilograms', unit: 'kg' },
  { key: 'pamasahe', hint: 'What the trip earned: fare × net kg', unit: '₱' },
  { key: 'expenses', hint: 'Diesel, tolls and other trip expenses, ₱', unit: '₱' },
  { key: 'food', hint: 'Food, ₱', unit: '₱' },
  { key: 'maintenance', hint: "The truck's maintenance fund, ₱", unit: '₱' },
  { key: 'driver', hint: "The driver's share, ₱", unit: '₱' },
  { key: 'coop', hint: "The cooperative's share, ₱", unit: '₱' },
  { key: 'netIncome', hint: 'What the cooperative keeps: maintenance + coop, ₱', unit: '₱' },
  { key: 'utang', hint: 'Still owed, ₱', unit: '₱' },
];

export const TRUCK_AUTO_FIELDS: TruckAutoField[] = ['pamasahe', 'maintenance', 'driver', 'coop', 'netIncome'];
export const isTruckAutoField = (key: TruckField): key is TruckAutoField => (TRUCK_AUTO_FIELDS as string[]).includes(key);

/** The columns colored when a row is marked, as on the sheet: pamasahe through net income. */
export const MARKED_COLUMNS: TruckField[] = ['pamasahe', 'expenses', 'food', 'maintenance', 'driver', 'coop', 'netIncome'];

export const DEFAULT_TRUCK_RATES: TruckRates = { maintenancePercent: '20', driverPercent: '40' };

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

/** A typed number: commas, spaces and the peso sign are ignored; '', '-' or anything else that is not a number is null. */
export function parseAmount(value: string | null | undefined): number | null {
  const text = String(value ?? '').replace(/[,\s₱]/g, '');
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;
const percentOf = (text: string) => parseAmount(text) ?? 0;
const coopPercent = (rates: TruckRates) => round(100 - percentOf(rates.driverPercent), 4);

/** The heading of a column, as printed on the sheet, e.g. "20% MAINTENANCE". */
export function truckColumnLabel(key: TruckField, rates: TruckRates) {
  switch (key) {
    case 'fare': return 'FARE';
    case 'netKg': return 'NET KG';
    case 'pamasahe': return 'PAMASAHE';
    case 'expenses': return 'EXPENSES';
    case 'food': return 'FOOD';
    case 'maintenance': return `${percentOf(rates.maintenancePercent)}% MAINTENANCE`;
    case 'driver': return `DRIVER (${percentOf(rates.driverPercent)}%)`;
    case 'coop': return `${coopPercent(rates)}% COOP`;
    case 'netIncome': return 'NET INCOME';
    case 'utang': return 'UTANG';
  }
}

/** How an automatic cell is computed, for its heading and tooltip. */
export function truckFormula(key: TruckAutoField, rates: TruckRates) {
  switch (key) {
    case 'pamasahe': return 'fare × net kg';
    case 'maintenance': return `${percentOf(rates.maintenancePercent)}% of pamasahe − expenses − food`;
    case 'driver': return `${percentOf(rates.driverPercent)}% of what is left`;
    case 'coop': return `${coopPercent(rates)}% of what is left`;
    case 'netIncome': return 'maintenance + coop';
  }
}

/** The return load of the trip above it: its particulars start with BACKLOAD (or BACK LOAD). */
export const isBackload = (row: Pick<TruckRow, 'particulars'>) => /^back[\s-]*load/i.test(row.particulars.trim());

export function isTruckRowEmpty(row: TruckRow) {
  return !row.date && !row.particulars.trim() && !row.cargo.trim() && !row.mark
    && Object.values(row.values).every((value) => !String(value ?? '').trim());
}

export const filledTruckRows = (sheet: TruckSheet) => sheet.rows.filter((row) => !isTruckRowEmpty(row));

export type TruckCells = Record<TruckField, number | null>;

/**
 * Every cell of the sheet as shown: what was typed, or the computed value of an
 * automatic cell. A trip is a row and the BACKLOAD rows right under it; its shares
 * are computed on its last row. Empty rows are skipped and do not split a trip.
 */
export function truckCells(sheet: TruckSheet): Map<string, TruckCells> {
  const result = new Map<string, TruckCells>();
  const maintenanceRate = percentOf(sheet.rates.maintenancePercent) / 100;
  const driverRate = percentOf(sheet.rates.driverPercent) / 100;
  const coopRate = coopPercent(sheet.rates) / 100;
  const typed = (row: TruckRow, key: TruckField) => parseAmount(row.values[key]);
  const manual = (row: TruckRow, key: TruckAutoField) => Boolean(row.manual[key]);

  const computeTrip = (trip: TruckRow[]) => {
    const pamasahe = trip.map((row) => {
      if (manual(row, 'pamasahe')) return typed(row, 'pamasahe');
      const fare = typed(row, 'fare');
      const kilos = typed(row, 'netKg');
      return fare === null || kilos === null ? null : round(fare * kilos);
    });
    const amounts = [...pamasahe, ...trip.map((row) => typed(row, 'expenses')), ...trip.map((row) => typed(row, 'food'))];
    const base = amounts.some((value) => value !== null)
      ? round(pamasahe.reduce<number>((sum, value) => sum + (value ?? 0), 0)
        - trip.reduce((sum, row) => sum + (typed(row, 'expenses') ?? 0) + (typed(row, 'food') ?? 0), 0))
      : null;

    trip.forEach((row, index) => {
      // Only the trip's last row has what is shared; the others have their typed shares, if any.
      const shared = index === trip.length - 1 ? base : null;
      const maintenance = manual(row, 'maintenance') ? typed(row, 'maintenance') : shared === null ? null : round(shared * maintenanceRate);
      const left = shared === null ? null : shared - (maintenance ?? 0);
      const driver = manual(row, 'driver') ? typed(row, 'driver') : left === null ? null : round(left * driverRate);
      const coop = manual(row, 'coop') ? typed(row, 'coop') : left === null ? null : round(left * coopRate);
      const netIncome = manual(row, 'netIncome')
        ? typed(row, 'netIncome')
        : maintenance === null && coop === null ? null : round((maintenance ?? 0) + (coop ?? 0));
      result.set(row.id, {
        fare: typed(row, 'fare'),
        netKg: typed(row, 'netKg'),
        pamasahe: pamasahe[index],
        expenses: typed(row, 'expenses'),
        food: typed(row, 'food'),
        maintenance,
        driver,
        coop,
        netIncome,
        utang: typed(row, 'utang'),
      });
    });
  };

  let trip: TruckRow[] = [];
  for (const row of sheet.rows) {
    if (isTruckRowEmpty(row)) {
      computeTrip([row]);
      continue;
    }
    if (!isBackload(row) && trip.length) {
      computeTrip(trip);
      trip = [];
    }
    trip.push(row);
  }
  if (trip.length) computeTrip(trip);
  return result;
}

/** Adds values in ten-thousandths, so totals never show floating-point noise. */
const sum = (values: Array<number | null>) => values.reduce<number>((total, value) => total + Math.round((value ?? 0) * 10000), 0) / 10000;

export interface TruckTotals {
  columns: Record<TruckField, number>;
  trips: number;
}

export function truckTotals(sheet: TruckSheet, cells = truckCells(sheet)): TruckTotals {
  const rows = filledTruckRows(sheet);
  const columns = Object.fromEntries(
    TRUCK_COLUMNS.map(({ key }) => [key, sum(rows.map((row) => cells.get(row.id)?.[key] ?? null))]),
  ) as Record<TruckField, number>;
  return { columns, trips: rows.filter((row) => !isBackload(row)).length };
}

export function newTruckRow(particulars = ''): TruckRow {
  return { id: newId(), date: '', particulars, cargo: '', values: {}, manual: {} };
}

export function newTruckSheet(truck = '', rates: TruckRates = DEFAULT_TRUCK_RATES): TruckSheet {
  return { id: newId(), truck, period: '', rates: { ...rates }, rows: [newTruckRow()] };
}

export function newTruckingBook(): TruckingBook {
  const sheet = newTruckSheet();
  return { version: 1, activeSheetId: sheet.id, sheets: [sheet] };
}

export const truckSheetTitle = (sheet: Pick<TruckSheet, 'truck'>) => sheet.truck.trim() || 'Untitled truck';

/** The next mark when the row's mark button is pressed: none, yellow, red, none. */
export const nextMark = (mark: TruckMark | undefined): TruckMark | undefined => (mark === undefined ? 'yellow' : mark === 'yellow' ? 'red' : undefined);

// ---- Kept in this browser -------------------------------------------------

export const TRUCKING_STORAGE_KEY = 'acifac.truckingRecord.v1';

const isText = (value: unknown): value is string => typeof value === 'string';

function cleanRow(value: unknown): TruckRow | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<TruckRow>;
  const values: TruckRow['values'] = {};
  for (const { key } of TRUCK_COLUMNS) {
    const typed = row.values?.[key];
    if (isText(typed)) values[key] = typed;
  }
  const manual: TruckRow['manual'] = {};
  for (const key of TRUCK_AUTO_FIELDS) if (row.manual?.[key] === true) manual[key] = true;
  return {
    id: isText(row.id) && row.id ? row.id : newId(),
    date: isText(row.date) ? row.date : '',
    particulars: isText(row.particulars) ? row.particulars : '',
    cargo: isText(row.cargo) ? row.cargo : '',
    values,
    manual,
    ...(row.mark === 'yellow' || row.mark === 'red' ? { mark: row.mark } : {}),
  };
}

function cleanSheet(value: unknown): TruckSheet | null {
  if (!value || typeof value !== 'object') return null;
  const sheet = value as Partial<TruckSheet>;
  const rates = { ...DEFAULT_TRUCK_RATES };
  for (const key of Object.keys(DEFAULT_TRUCK_RATES) as TruckRateKey[]) {
    const rate = sheet.rates?.[key];
    if (isText(rate)) rates[key] = rate;
  }
  const rows = Array.isArray(sheet.rows) ? sheet.rows.map(cleanRow).filter((row): row is TruckRow => row !== null) : [];
  return {
    id: isText(sheet.id) && sheet.id ? sheet.id : newId(),
    truck: isText(sheet.truck) ? sheet.truck : '',
    period: isText(sheet.period) ? sheet.period : '',
    rates,
    rows,
  };
}

/** A book read back (from this browser or the server), or null when it has no sheet that can be read. */
export function cleanTruckingBook(value: unknown): TruckingBook | null {
  if (!value || typeof value !== 'object') return null;
  const parsed = value as Partial<TruckingBook>;
  const sheets = Array.isArray(parsed.sheets) ? parsed.sheets.map(cleanSheet).filter((sheet): sheet is TruckSheet => sheet !== null) : [];
  if (!sheets.length) return null;
  const activeSheetId = sheets.some((sheet) => sheet.id === parsed.activeSheetId) ? String(parsed.activeSheetId) : sheets[0].id;
  return { version: 1, activeSheetId, sheets };
}

/** Whether any sheet has a trip entered. */
export const truckingBookHasRows = (book: TruckingBook) => book.sheets.some((sheet) => filledTruckRows(sheet).length > 0);

export function loadTruckingBook(storage: Pick<Storage, 'getItem'> | null = safeStorage()): TruckingBook {
  try {
    const raw = storage?.getItem(TRUCKING_STORAGE_KEY);
    return (raw && cleanTruckingBook(JSON.parse(raw))) || newTruckingBook();
  } catch {
    return newTruckingBook();
  }
}

/** false when the browser would not keep it (private window, storage full or blocked). */
export function saveTruckingBook(book: TruckingBook, storage: Pick<Storage, 'setItem'> | null = safeStorage()) {
  try {
    if (!storage) return false;
    storage.setItem(TRUCKING_STORAGE_KEY, JSON.stringify(book));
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
