// The trucking record to and from Excel, in the office's own layout:
//
//   TRUCKING RECORD                                   (title, anywhere above)
//   DATE | PARTICULARS | (cargo) | FARE | NET KG | PAMASAHE | EXPENSES | FOOD |
//   20% MAINTENANCE | DRIVER(40%) | 60% COOP | NET INCOME | UTANG
//
// The heading row is found by its words (FARE with NET KG or PAMASAHE), so extra
// columns on the left, a title above or columns in another order do not matter.
// The unheaded column right after PARTICULARS is the cargo (CORN, ONION, PALAY).
// The percents in the headings become the sheet's percents.
//
// Every number is imported as it is on the sheet. A computed cell (pamasahe,
// maintenance, driver, coop, net income) that matches what the system computes
// stays automatic; one that differs is kept as typed (amber on screen). Rows with
// only a total (e.g. 201,892.60 under NET INCOME) and TOTAL rows are left out:
// the system adds up the totals itself. Yellow and red rows keep their color.
//
// Everything but reading and writing the file works on plain grids of cells, so
// it runs without a browser.
import {
  DEFAULT_TRUCK_RATES, TRUCK_AUTO_FIELDS, TRUCK_COLUMNS, filledTruckRows, newTruckRow, parseAmount, truckCells, truckColumnLabel, truckSheetTitle, truckTotals,
  type TruckField, type TruckMark, type TruckRates, type TruckRow, type TruckSheet,
} from './truckingRecord';

export type Cell = string | number | boolean | null;
export interface SheetGrid {
  name: string;
  /** cells[0] is the sheet's row 1, cells[r][0] its column A. */
  cells: Cell[][];
  /** The fill color of each cell as RRGGBB, or null. */
  fills?: Array<Array<string | null>>;
}
export interface TruckingWorkbook { fileName: string; sheets: SheetGrid[]; date1904?: boolean }

export interface TruckingImportSheet {
  /** The Excel sheet's name. */
  name: string;
  sheet: TruckSheet;
  /** Computed cells that differ from the system's and are kept as typed. */
  typedOver: number;
  /** Rows left out, with what they hold and why. */
  skipped: Array<{ sheetRow: number; text: string; reason: string }>;
}

export interface TruckingImportPlan {
  fileName: string;
  sheets: TruckingImportSheet[];
  /** Excel sheets without the trucking headings. */
  ignored: string[];
}

type Column = TruckField | 'date' | 'particulars' | 'cargo';

const text = (cell: Cell | undefined) => (cell === null || cell === undefined ? '' : String(cell).replace(/\s+/g, ' ').trim());
const key = (cell: Cell | undefined) => text(cell).toLowerCase().replace(/[^a-z0-9%]/g, '');
const pad = (value: number) => String(value).padStart(2, '0');

function columnOf(heading: string): Column | null {
  const word = heading.replace(/[0-9%]/g, '');
  if (!word) return null;
  if (word === 'date' || word === 'petsa') return 'date';
  if (word.startsWith('particular') || word === 'client' || word === 'name') return 'particulars';
  if (['cargo', 'commodity', 'crop', 'load', 'item', 'product'].includes(word)) return 'cargo';
  if (word.includes('pamasahe') || word === 'grossfare' || word === 'gross') return 'pamasahe';
  if (word === 'fare' || word === 'rate' || word === 'fareperkg') return 'fare';
  if (word.includes('netkg') || word === 'kg' || word === 'kilos' || word === 'netweight' || word === 'weight') return 'netKg';
  if (word.startsWith('expense')) return 'expenses';
  if (word === 'food' || word === 'pagkain') return 'food';
  if (word.includes('maint')) return 'maintenance';
  if (word.includes('driver')) return 'driver';
  if (word.includes('coop')) return 'coop';
  if (word.includes('income') || word === 'net') return 'netIncome';
  if (word.includes('utang') || word.includes('debt') || word === 'balance' || word === 'unpaid') return 'utang';
  return null;
}

/** The heading row and its columns: the first row (of the first 40) with FARE and NET KG or PAMASAHE. */
function findHeadings(cells: Cell[][]): { row: number; columns: Map<number, Column>; rates: TruckRates } | null {
  for (let r = 0; r < Math.min(cells.length, 40); r += 1) {
    const row = cells[r] ?? [];
    const columns = new Map<number, Column>();
    row.forEach((cell, c) => {
      const column = columnOf(key(cell));
      if (column && ![...columns.values()].includes(column)) columns.set(c, column);
    });
    const found = new Set(columns.values());
    if (!found.has('fare') || !(found.has('netKg') || found.has('pamasahe'))) continue;

    // The unheaded column right after PARTICULARS holds the cargo.
    const particulars = [...columns].find(([, column]) => column === 'particulars')?.[0];
    if (particulars !== undefined && !found.has('cargo') && !text(row[particulars + 1]) && !columns.has(particulars + 1)) {
      columns.set(particulars + 1, 'cargo');
    }

    const percent = (column: Column) => {
      const c = [...columns].find(([, item]) => item === column)?.[0];
      const match = c === undefined ? null : /(\d+(?:\.\d+)?)\s*%/.exec(text(row[c]));
      return match ? Number(match[1]) : null;
    };
    const maintenance = percent('maintenance');
    const driver = percent('driver') ?? (percent('coop') !== null ? 100 - percent('coop')! : null);
    return {
      row: r,
      columns,
      rates: {
        maintenancePercent: maintenance !== null ? String(maintenance) : DEFAULT_TRUCK_RATES.maintenancePercent,
        driverPercent: driver !== null && driver >= 0 && driver <= 100 ? String(driver) : DEFAULT_TRUCK_RATES.driverPercent,
      },
    };
  }
  return null;
}

/** An Excel date serial as YYYY-MM-DD (46023 = 2026-01-01). */
function serialToDate(serial: number, date1904: boolean) {
  const days = Math.floor(serial) + (date1904 ? 1462 : 0);
  const date = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

const validYmd = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/** A date cell: an Excel serial, M/D/YYYY or YYYY-MM-DD; null when it is not a date. */
export function truckDate(cell: Cell | undefined, date1904 = false): string | null {
  if (typeof cell === 'number') return cell > 20000 && cell < 80000 ? serialToDate(cell, date1904) : null;
  const value = text(cell);
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value);
  if (match && validYmd(+match[1], +match[2], +match[3])) return `${match[1]}-${pad(+match[2])}-${pad(+match[3])}`;
  match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(value);
  if (match) {
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    if (validYmd(year, +match[1], +match[2])) return `${year}-${pad(+match[1])}-${pad(+match[2])}`;
  }
  return null;
}

/** A number cell: a number, or text such as "193657." or "1,000.00"; '-' and blanks are null. */
function cellNumber(cell: Cell | undefined): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  return parseAmount(text(cell));
}

const numberText = (value: number) => String(Math.round(value * 10000) / 10000);

/** A fill color as yellow or red, by its red, green and blue. */
export function markOfColor(rgb: string | null | undefined): TruckMark | null {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(rgb ?? '').trim());
  if (!match) return null;
  const [red, green, blue] = match.slice(1).map((hex) => parseInt(hex, 16));
  if (red >= 200 && green >= 170 && blue <= 140) return 'yellow';
  if (red >= 180 && green <= 120 && blue <= 120) return 'red';
  return null;
}

const COMPUTED = new Set<TruckField>(TRUCK_AUTO_FIELDS);
const ENTRY_FIELDS: TruckField[] = ['fare', 'netKg', 'pamasahe', 'expenses', 'food', 'utang'];
const same = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 0.005);

function planSheet(grid: SheetGrid, date1904: boolean): TruckingImportSheet | null {
  const headings = findHeadings(grid.cells);
  if (!headings) return null;
  const { columns, rates } = headings;
  const at = (column: Column) => [...columns].find(([, item]) => item === column)?.[0];
  const skipped: TruckingImportSheet['skipped'] = [];
  const rows: TruckRow[] = [];
  // What the sheet has in each computed cell, by row id.
  const sheetValues = new Map<string, Partial<Record<TruckField, number | null>>>();

  for (let r = headings.row + 1; r < grid.cells.length; r += 1) {
    const cells = grid.cells[r] ?? [];
    const get = (column: Column) => {
      const c = at(column);
      return c === undefined ? undefined : cells[c];
    };
    const dateCell = get('date');
    const date = truckDate(dateCell, date1904) ?? '';
    const particulars = text(get('particulars')).slice(0, 120);
    const cargo = text(get('cargo')).slice(0, 40);
    const numbers = Object.fromEntries(TRUCK_COLUMNS.map(({ key: field }) => {
      const value = cellNumber(get(field));
      // A computed 0 shows as "-" on the sheet: it is blank.
      return [field, COMPUTED.has(field) && value === 0 ? null : value];
    })) as Record<TruckField, number | null>;
    const written = cells.map(text).filter(Boolean).join(' · ');

    if (/^(grand\s*)?totals?\b/i.test(particulars) || /^(grand\s*)?totals?\b/i.test(text(dateCell))) {
      skipped.push({ sheetRow: r + 1, text: written, reason: 'A total: the system adds up the totals itself' });
      continue;
    }
    const entry = date || particulars || cargo || ENTRY_FIELDS.some((field) => numbers[field] !== null);
    if (!entry) {
      if (TRUCK_AUTO_FIELDS.some((field) => numbers[field] !== null)) {
        skipped.push({ sheetRow: r + 1, text: written, reason: 'Only a total, with no trip: the system adds up the totals itself' });
      }
      continue;
    }

    const row = newTruckRow(particulars);
    row.date = date;
    row.cargo = cargo;
    for (const field of ENTRY_FIELDS) {
      if (!COMPUTED.has(field) && numbers[field] !== null) row.values[field] = numberText(numbers[field]!);
    }
    const fills = grid.fills?.[r] ?? [];
    const marks = [...columns.keys()].map((c) => markOfColor(fills[c])).filter((mark): mark is TruckMark => mark !== null);
    if (marks.length) row.mark = marks.includes('red') ? 'red' : 'yellow';
    rows.push(row);
    sheetValues.set(row.id, numbers);
  }

  if (!rows.length) return null;
  const sheet: TruckSheet = { id: newTruckRow().id, truck: truckName(grid.name), period: '', rates, rows };

  // Each computed column in turn (each depends on the ones before it): a cell that
  // differs from what the system computes is kept as typed; a blank one as '-'.
  let typedOver = 0;
  for (const field of TRUCK_AUTO_FIELDS) {
    const computed = truckCells(sheet);
    for (const row of sheet.rows) {
      const fromSheet = sheetValues.get(row.id)?.[field] ?? null;
      if (same(computed.get(row.id)?.[field] ?? null, fromSheet)) continue;
      row.manual[field] = true;
      row.values[field] = fromSheet === null ? '-' : numberText(fromSheet);
      typedOver += 1;
    }
  }
  return { name: grid.name, sheet, typedOver, skipped };
}

/** The truck's name from the Excel sheet's name; "Sheet1" and the like give "TRUCK". */
function truckName(sheetName: string) {
  const name = sheetName.replace(/\s+/g, ' ').trim();
  return !name || /^(sheet|page|tab)\s*\d*$/i.test(name) || /^trucking(\s*record)?$/i.test(name) ? 'TRUCK' : name.slice(0, 60);
}

export function planTruckingImport(workbook: TruckingWorkbook): TruckingImportPlan {
  const sheets: TruckingImportSheet[] = [];
  const ignored: string[] = [];
  for (const grid of workbook.sheets) {
    const planned = planSheet(grid, Boolean(workbook.date1904));
    if (planned) sheets.push(planned);
    else ignored.push(grid.name);
  }
  return { fileName: workbook.fileName, sheets, ignored };
}

/** Reads an .xlsx, .xls or .csv file in the browser, with each cell's fill color. */
export async function readTruckingWorkbook(file: File): Promise<TruckingWorkbook> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, cellFormula: false, cellHTML: false, cellStyles: true });
  const sheets: SheetGrid[] = workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    if (!sheet?.['!ref']) return { name, cells: [] };
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const lastRow = Math.min(range.e.r, 5000);
    const lastCol = Math.min(range.e.c, 60);
    const cells: Cell[][] = [];
    const fills: Array<Array<string | null>> = [];
    for (let r = 0; r <= lastRow; r += 1) {
      const rowCells: Cell[] = [];
      const rowFills: Array<string | null> = [];
      for (let c = 0; c <= lastCol; c += 1) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })] as { v?: unknown; s?: { patternType?: string; fgColor?: { rgb?: string } } } | undefined;
        const value = cell?.v;
        rowCells.push(typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : null);
        rowFills.push(cell?.s?.patternType === 'solid' && cell.s.fgColor?.rgb ? cell.s.fgColor.rgb : null);
      }
      cells.push(rowCells);
      fills.push(rowFills);
    }
    return { name, cells, fills };
  });
  return { fileName: file.name, sheets, date1904: Boolean(workbook.Workbook?.WBProps?.date1904) };
}

// ---- To Excel ------------------------------------------------------------

const HEADING_FIELDS = TRUCK_COLUMNS.map(({ key: field }) => field);

/** The sheet as rows of cells, in the office's layout: title, headings, trips, then a TOTAL row. */
export function truckingSheetRows(sheet: TruckSheet): Array<Array<string | number | null>> {
  const cells = truckCells(sheet);
  const totals = truckTotals(sheet, cells);
  const title = ['TRUCKING RECORD', `${truckSheetTitle(sheet)}${sheet.period.trim() ? ` · ${sheet.period.trim()}` : ''}`];
  const headings = ['DATE', 'PARTICULARS', '', ...HEADING_FIELDS.map((field) => truckColumnLabel(field, sheet.rates))];
  const body = filledTruckRows(sheet).map((row) => {
    const values = cells.get(row.id);
    return [row.date || null, row.particulars.trim() || null, row.cargo.trim() || null, ...HEADING_FIELDS.map((field) => values?.[field] ?? null)];
  });
  const total = ['', 'TOTAL', '', ...HEADING_FIELDS.map((field) => (field === 'fare' ? null : totals.columns[field]))];
  return [title, [], headings, ...body, total];
}

export const truckingFileName = (sheets: TruckSheet[], extension: 'xlsx' | 'pdf') =>
  `Trucking Record - ${sheets.length === 1 ? truckSheetTitle(sheets[0]) : 'All trucks'}.${extension}`.replace(/[\\/:*?"<>|]+/g, ' ');

const excelDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86400000;
};

export async function downloadTruckingWorkbook(sheets: TruckSheet[]) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  const used = new Set<string>();
  for (const sheet of sheets) {
    const rows = truckingSheetRows(sheet);
    const worksheet = XLSX.utils.aoa_to_sheet(rows.map((row) => row.map((cell, c) => (c === 0 && typeof cell === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cell) ? excelDate(cell) : cell))));
    rows.forEach((row, r) => row.forEach((cell, c) => {
      const target = worksheet[XLSX.utils.encode_cell({ r, c })];
      if (!target || target.t !== 'n') return;
      if (c === 0) target.z = 'm/d/yyyy';
      else if (HEADING_FIELDS[c - 3] !== 'fare' && HEADING_FIELDS[c - 3] !== 'netKg') target.z = '#,##0.00';
    }));
    worksheet['!cols'] = [12, 22, 10, 7, 11, 12, 12, 9, 16, 13, 12, 13, 12].map((wch) => ({ wch }));
    // Sheet names: at most 31 characters, none of : \ / ? * [ ], each once.
    const base = truckSheetTitle(sheet).replace(/[:\\/?*[\]]/g, ' ').slice(0, 28) || 'TRUCK';
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base} ${n}`;
    used.add(name.toLowerCase());
    XLSX.utils.book_append_sheet(workbook, worksheet, name);
  }
  XLSX.writeFile(workbook, truckingFileName(sheets, 'xlsx'));
}
