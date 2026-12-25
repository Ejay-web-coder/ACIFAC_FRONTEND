// The trucking sheet on screen: one row per trip, laid out like a spreadsheet,
// with the totals under the last row. Enter moves to the next cell; Enter in the
// very last cell adds a row. Computed cells sit on a green tint; typed over, they
// lose it and get a small corner mark. A BACKLOAD row is indented under its trip,
// whose shares are on its last row. Rows that look wrong get a note under the
// client, and "to check" shows only those (and the rows marked yellow or red).
import { memo, useId, useMemo, useState, type ChangeEvent, type FocusEvent, type FormEvent } from 'react';
import { CornerDownRight, Highlighter, Trash2 } from 'lucide-react';
import { formatTotal } from './financialRecord';
import {
  TRUCK_COLUMNS, isBackload, isTruckAutoField, isTruckRowEmpty, nextMark, parseAmount, truckColumnLabel, truckFormula,
  type TruckAutoField, type TruckCells, type TruckField, type TruckRates, type TruckRow, type TruckSheet, type TruckTotals,
} from './truckingRecord';

export type TruckCellField = 'date' | 'particulars' | 'cargo' | TruckField;

export const PARTICULARS_LIST_ID = 'trucking-record-particulars';
export const CARGO_LIST_ID = 'trucking-record-cargo';

/** Expenses and food under this share of the trip's pamasahe get the "Expenses look low" note. */
const LOW_COSTS = 0.15;

// Every size in the table is in em, so the whole table grows and shrinks with one
// font size: the one that makes it fit its card (TABLE_FONT), so nothing is cut off
// at any window width or zoom. Below the smallest size it scrolls sideways instead.
const WIDTH: Record<TruckField, string> = {
  fare: 'w-[3.3em]', netKg: 'w-[4.7em]', pamasahe: 'w-[5.3em]', expenses: 'w-[4.8em]', food: 'w-[3.8em]',
  maintenance: 'w-[6em]', driver: 'w-[6em]', coop: 'w-[6em]', netIncome: 'w-[6.3em]', utang: 'w-[5em]',
};
/** The table's font size: as large as fits the card's width (the table is about 92em wide), from 10px to 14px. */
const TABLE_FONT = 'clamp(10px, 1.06cqi, 14px)';
/** Computed shares show two decimals, as on the sheet. */
const SHARE_FIELDS: TruckField[] = ['maintenance', 'driver', 'coop', 'netIncome'];
const cellInput = 'h-[2.55em] rounded-md border border-transparent bg-transparent px-[0.35em] text-[1em] tabular-nums placeholder:text-gray-400 hover:border-gray-300 focus:border-green-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-green-600/25';
/** Particulars and cargo suggest as you type; Chrome's arrow for the list would take room from the name. */
const NO_LIST_ARROW = '[&::-webkit-calendar-picker-indicator]:hidden';
const ROW_TONE = { yellow: 'bg-yellow-200', red: 'bg-red-50' } as const;
const headCell = 'border-b border-green-100 px-[0.45em] py-[0.9em] align-top text-[0.93em] font-semibold text-gray-700';

const toInput = (value: number | null | undefined) => (value === null || value === undefined ? '' : String(value));

/** A number cell away from the cursor: with thousands commas (25,610); a computed share with two decimals. Anything else (a dash) as typed. */
function pretty(text: string, twoDecimals: boolean) {
  const number = parseAmount(text);
  if (number === null) return text;
  return number.toLocaleString('en-PH', twoDecimals ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 4 });
}

/** A number input that shows commas until it is focused, then the number as typed. */
function NumberInput({ value, twoDecimals, onBlur, className, ...rest }: {
  value: string;
  twoDecimals: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  'aria-label': string;
  title?: string;
  className: string;
}) {
  const [editing, setEditing] = useState(false);
  const onFocus = (event: FocusEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const all = input.value !== '' && input.selectionStart === 0 && input.selectionEnd === input.value.length;
    setEditing(true);
    // Tab and Enter select the whole cell; keep it selected once the commas are gone.
    if (all) requestAnimationFrame(() => { if (document.activeElement === input) input.select(); });
  };
  return (
    <input
      {...rest}
      inputMode="decimal"
      autoComplete="off"
      value={editing ? value : pretty(value, twoDecimals)}
      onFocus={onFocus}
      onBlur={() => { setEditing(false); onBlur?.(); }}
      className={className}
    />
  );
}

const percent =(text: string) => parseAmount(text) ?? 0;

/** A total under its column: whole numbers without decimals (kilos, pamasahe), the rest with two. */
const showTotal = (value: number) => (Number.isInteger(value) ? value.toLocaleString('en-PH') : formatTotal(value));

/** The column headings on screen, with how a computed column is worked out. */
function heading(key: TruckField, rates: TruckRates): [string, string] {
  const coop = Math.round((100 - percent(rates.driverPercent)) * 10000) / 10000;
  switch (key) {
    case 'fare': return ['Fare', '₱/kg'];
    case 'netKg': return ['Net kg', ''];
    case 'pamasahe': return ['Pamasahe', 'fare × kg'];
    case 'expenses': return ['Expenses', ''];
    case 'food': return ['Food', ''];
    case 'maintenance': return ['Maintenance', `${percent(rates.maintenancePercent)}% of trip`];
    case 'driver': return ['Driver', `${percent(rates.driverPercent)}% of rest`];
    case 'coop': return ['Coop', `${coop}% of rest`];
    case 'netIncome': return ['Net income', 'maint. + coop'];
    case 'utang': return ['Utang', ''];
  }
}

function autoTitle(key: TruckAutoField, rates: TruckRates, automatic: boolean, sharesHere: boolean) {
  const formula = truckFormula(key, rates);
  if (!automatic) return `Typed over (automatic: ${formula}). Clear it to make it automatic again; type - for none.`;
  if (key !== 'pamasahe' && !sharesHere) return "This trip's shares are on its last row (the backload under it).";
  return `Automatic: ${formula}. Type to change it for this row.`;
}

interface RowNote { text: string; tone: 'amber' | 'red' }

/** The sheet's trips: a row and the BACKLOAD rows under it. An empty row is a group of its own and does not split a trip. */
function tripGroups(rows: TruckRow[]) {
  const groups: TruckRow[][] = [];
  let current: TruckRow[] | null = null;
  for (const row of rows) {
    if (isTruckRowEmpty(row)) {
      groups.push([row]);
    } else if (isBackload(row) && current) {
      current.push(row);
    } else {
      current = [row];
      groups.push(current);
    }
  }
  return groups;
}

/** The notes of a trip, on its first row: no client, or costs that do not fit the pamasahe. */
function tripNotes(trip: TruckRow[], cells: Map<string, TruckCells>): RowNote[] {
  const first = trip[0];
  if (isTruckRowEmpty(first)) return [];
  const notes: RowNote[] = [];
  if (!isBackload(first) && !first.particulars.trim()) notes.push({ text: 'No client', tone: 'amber' });
  const pamasahe = trip.reduce((total, row) => total + (cells.get(row.id)?.pamasahe ?? 0), 0);
  const costs = trip.reduce((total, row) => total + (cells.get(row.id)?.expenses ?? 0) + (cells.get(row.id)?.food ?? 0), 0);
  if (pamasahe > 0 && costs > pamasahe) notes.push({ text: 'Costs over pamasahe', tone: 'red' });
  else if (pamasahe > 0 && costs < pamasahe * LOW_COSTS) notes.push({ text: 'Expenses look low', tone: 'amber' });
  return notes;
}

interface RowProps {
  row: TruckRow;
  index: number;
  rates: TruckRates;
  cells: TruckCells | undefined;
  /** The trip's shares are computed on this row: it is the trip's last row. */
  sharesHere: boolean;
  notes: RowNote[] | undefined;
  onCell: (rowId: string, field: TruckCellField, value: string) => void;
  onAutoBlur: (rowId: string, field: TruckAutoField) => void;
  onMark: (rowId: string) => void;
  onBackload: (rowId: string) => void;
  onRemove: (rowId: string) => void;
}

const TruckRowView = memo(function TruckRowView({ row, index, rates, cells, sharesHere, notes, onCell, onAutoBlur, onMark, onBackload, onRemove }: RowProps) {
  const empty = isTruckRowEmpty(row);
  const backload = isBackload(row);
  const number = index + 1;
  const next = nextMark(row.mark);
  const tone = row.mark ? ROW_TONE[row.mark] : 'bg-white';
  const text = row.mark === 'red' ? 'text-red-900' : 'text-gray-900';
  const cell = `border-b ${row.mark === 'yellow' ? 'border-yellow-300/60' : 'border-gray-100'}`;
  return (
    <tr data-row-id={row.id} className={tone}>
      <td className={`${cell} px-[0.45em] text-right tabular-nums ${empty ? 'text-gray-300' : 'text-gray-500'}`} title={empty ? 'Empty row: not counted or printed' : undefined}>{number}</td>
      <td className={`${cell} px-[0.15em] py-[0.3em]`}>
        <input
          type="date"
          value={row.date}
          onChange={(event) => onCell(row.id, 'date', event.target.value)}
          aria-label={`Row ${number} date`}
          title={!row.date && !empty ? 'No date yet' : undefined}
          className={`${cellInput} w-[8.85em] ${row.date ? text : empty ? 'text-gray-400' : 'text-amber-700'}`}
        />
      </td>
      <td className={`${cell} ${tone} z-10 px-[0.15em] py-[0.3em] sm:sticky sm:left-0`}>
        <div className="flex items-center gap-1">
          {backload && <CornerDownRight className="ml-[0.3em] h-[1.15em] w-[1.15em] shrink-0 text-gray-500" aria-hidden="true" />}
          <input
            list={PARTICULARS_LIST_ID}
            value={row.particulars}
            onChange={(event) => onCell(row.id, 'particulars', event.target.value)}
            aria-label={`Row ${number} particulars`}
            title={backload ? 'Backload: counted with the trip above it' : 'The client; write BACKLOAD for the return load of the trip above'}
            placeholder="Client or BACKLOAD"
            maxLength={120}
            className={`${cellInput} ${NO_LIST_ARROW} ${text} shrink-0 ${backload ? 'w-[9.6em] italic' : 'w-[11.8em]'}`}
          />
        </div>
        {notes?.map((note) => (
          <p key={note.text} className={`-mt-[0.3em] px-[0.55em] pb-[0.3em] text-[0.86em] ${note.tone === 'red' ? 'text-red-700' : 'text-amber-700'}`}>{note.text}</p>
        ))}
      </td>
      <td className={`${cell} px-[0.15em] py-[0.3em]`}>
        <input list={CARGO_LIST_ID} value={row.cargo} onChange={(event) => onCell(row.id, 'cargo', event.target.value)} aria-label={`Row ${number} cargo`} maxLength={40} className={`${cellInput} ${NO_LIST_ARROW} ${text} w-[5.7em] uppercase`} />
      </td>
      {TRUCK_COLUMNS.map(({ key }) => {
        const autoKey = isTruckAutoField(key) ? key : null;
        const automatic = autoKey !== null && !row.manual[autoKey];
        const value = automatic ? toInput(cells?.[key]) : (row.values[key] ?? '');
        const tint = automatic && !row.mark ? 'bg-green-50' : '';
        return (
          <td key={key} className={`${cell} ${tint} relative px-[0.15em] py-[0.3em]`}>
            {autoKey && !automatic && (
              <span className="pointer-events-none absolute right-0 top-0 border-l-[8px] border-t-[8px] border-l-transparent border-t-orange-500" aria-hidden="true" />
            )}
            <NumberInput
              value={value}
              twoDecimals={automatic && SHARE_FIELDS.includes(key)}
              onChange={(event) => onCell(row.id, key, event.target.value)}
              onBlur={autoKey ? () => onAutoBlur(row.id, autoKey) : undefined}
              aria-label={`Row ${number} ${truckColumnLabel(key, rates).toLowerCase()}`}
              title={autoKey ? autoTitle(autoKey, rates, automatic, sharesHere) : undefined}
              className={`${cellInput} ${text} ${WIDTH[key]} text-right ${key === 'netIncome' ? 'font-semibold' : ''}`}
            />
          </td>
        );
      })}
      <td className={`${cell} px-[0.15em]`}>
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => onMark(row.id)}
            aria-label={next ? `Mark row ${number} ${next}` : `Unmark row ${number}`}
            title={row.mark ? `Marked ${row.mark}. Click to ${next ? `mark ${next}` : 'unmark'}.` : 'Mark yellow (click again for red)'}
            className={`inline-flex h-[2.2em] w-[2.1em] items-center justify-center rounded-lg ${row.mark === 'yellow' ? 'bg-yellow-400 text-yellow-950 hover:bg-yellow-500' : row.mark === 'red' ? 'bg-red-200 text-red-800 hover:bg-red-300' : 'text-gray-500 hover:bg-yellow-50 hover:text-yellow-700'}`}
          >
            <Highlighter className="h-[1.15em] w-[1.15em]" />
          </button>
          <button
            type="button"
            onClick={() => onBackload(row.id)}
            aria-label={`Add a backload row under row ${number}`}
            title="Add a BACKLOAD row under this one"
            className="inline-flex h-[2.2em] w-[2.1em] items-center justify-center rounded-lg text-gray-500 hover:bg-green-50 hover:text-green-700"
          >
            <CornerDownRight className="h-[1.15em] w-[1.15em]" />
          </button>
          <button
            type="button"
            onClick={() => onRemove(row.id)}
            aria-label={`Delete row ${number}`}
            title="Delete row"
            className="inline-flex h-[2.2em] w-[2.1em] items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-[1.15em] w-[1.15em]" />
          </button>
        </div>
      </td>
    </tr>
  );
});

export function TruckingGrid({ title, sheet, cells, totals, particulars, cargoes, onCell, onAutoBlur, onMark, onBackload, onRemove, onAddRow }: {
  title: string;
  sheet: TruckSheet;
  cells: Map<string, TruckCells>;
  totals: TruckTotals;
  particulars: string[];
  cargoes: string[];
  onAddRow: () => void;
} & Pick<RowProps, 'onCell' | 'onAutoBlur' | 'onMark' | 'onBackload' | 'onRemove'>) {
  const formId = useId();
  const [query, setQuery] = useState('');
  const [checkOnly, setCheckOnly] = useState(false);

  const { counted, sharesHere, notes, toCheck, groups } = useMemo(() => {
    const filled = sheet.rows.filter((row) => !isTruckRowEmpty(row));
    // A row carries its trip's shares unless the next filled row is its backload.
    const shares = new Set<string>();
    filled.forEach((row, index) => { if (!filled[index + 1] || !isBackload(filled[index + 1])) shares.add(row.id); });
    const trips = tripGroups(sheet.rows);
    const noteMap = new Map<string, RowNote[]>();
    for (const trip of trips) {
      const found = tripNotes(trip, cells);
      if (found.length) noteMap.set(trip[0].id, found);
    }
    const check = new Set(filled.filter((row) => row.mark || noteMap.has(row.id)).map((row) => row.id));
    return { counted: filled.length, sharesHere: shares, notes: noteMap, toCheck: check, groups: trips };
  }, [sheet.rows, cells]);

  const needle = query.trim().toLowerCase();
  const checking = checkOnly && toCheck.size > 0;
  const filtering = needle !== '' || checking;
  // A filter shows whole trips (a backload with its trip) and hides empty rows.
  const visible = useMemo(() => {
    if (!filtering) return null;
    const shown = new Set<string>();
    for (const trip of groups) {
      if (isTruckRowEmpty(trip[0])) continue;
      const matches = (!needle || trip.some((row) => `${row.particulars} ${row.cargo}`.toLowerCase().includes(needle)))
        && (!checking || trip.some((row) => toCheck.has(row.id)));
      if (matches) trip.forEach((row) => shown.add(row.id));
    }
    return shown;
  }, [filtering, groups, needle, checking, toCheck]);

  const addRow = () => {
    setQuery('');
    setCheckOnly(false);
    onAddRow();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    addRow();
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm" aria-label={`${title} trips`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 px-5 py-5 sm:px-7">
        <div className="min-w-0 flex-[1_1_20rem]">
          <h2 className="text-xl font-semibold text-gray-900">{title} trips</h2>
          <p className="mt-1 text-sm text-gray-600">Write BACKLOAD for a return load: it counts with the trip above it. A dash means no share.</p>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`${formId}-find`}>Find a client or cargo</label>
          <input
            id={`${formId}-find`}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a client or cargo"
            className="h-11 w-full rounded-xl border border-gray-300 bg-white px-4 text-sm placeholder:text-gray-400 focus:border-green-600 focus:outline-none focus:ring-2 focus:ring-green-600/25 sm:w-60"
          />
          <button
            type="button"
            onClick={() => setCheckOnly((on) => !on)}
            disabled={toCheck.size === 0}
            aria-pressed={checking}
            title={toCheck.size ? 'Show only the rows with a note under the client, or marked yellow or red. Click again to show every row.' : 'No row has a note or a mark'}
            className={`inline-flex h-11 items-center rounded-xl border px-4 text-sm font-semibold disabled:cursor-default ${toCheck.size === 0 ? 'border-gray-200 bg-white text-gray-400' : checking ? 'border-amber-500 bg-amber-200 text-amber-950' : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'}`}
          >
            {toCheck.size ? `${toCheck.size} to check` : 'Nothing to check'}
          </button>
          <button type="submit" form={formId} className="inline-flex h-11 items-center rounded-xl bg-green-800 px-5 text-sm font-semibold text-white hover:bg-green-900">
            Add row
          </button>
        </div>
      </div>

      <form id={formId} onSubmit={submit} aria-label={`Trips of ${title}`}>
        <datalist id={PARTICULARS_LIST_ID}>{['BACKLOAD', ...particulars].map((item) => <option key={item} value={item} />)}</datalist>
        <datalist id={CARGO_LIST_ID}>{cargoes.map((item) => <option key={item} value={item} />)}</datalist>
        <div className="overflow-auto border-t border-gray-100 md:max-h-[70vh]" style={{ containerType: 'inline-size' }}>
          <table className="w-full min-w-max border-separate border-spacing-0" style={{ fontSize: TABLE_FONT }}>
            <thead className="sticky top-0 z-20">
              <tr className="bg-green-50">
                <th className={`${headCell} bg-green-50 w-[2.5em] text-right`}>No.</th>
                <th className={`${headCell} bg-green-50 text-left`}>Date</th>
                <th className={`${headCell} z-30 bg-green-50 text-left sm:sticky sm:left-0`}>Particulars</th>
                <th className={`${headCell} bg-green-50 text-left`}>Cargo</th>
                {TRUCK_COLUMNS.map(({ key, hint }) => {
                  const [label, sub] = heading(key, sheet.rates);
                  return (
                    <th key={key} className={`${headCell} ${isTruckAutoField(key) ? 'bg-green-100/70' : 'bg-green-50'} text-right`} title={hint}>
                      <span className="block whitespace-nowrap">{label}</span>
                      {sub && <span className="block whitespace-nowrap text-[0.8em] font-normal text-gray-500">{sub}</span>}
                    </th>
                  );
                })}
                <th className={`${headCell} bg-green-50`}><span className="sr-only">Row actions</span></th>
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((row, index) => (!visible || visible.has(row.id)) && (
                <TruckRowView
                  key={row.id}
                  row={row}
                  index={index}
                  rates={sheet.rates}
                  cells={cells.get(row.id)}
                  sharesHere={sharesHere.has(row.id)}
                  notes={notes.get(row.id)}
                  onCell={onCell}
                  onAutoBlur={onAutoBlur}
                  onMark={onMark}
                  onBackload={onBackload}
                  onRemove={onRemove}
                />
              ))}
              {visible && visible.size === 0 && (
                <tr>
                  <td colSpan={TRUCK_COLUMNS.length + 5} className="px-7 py-8 text-center text-sm text-gray-500">
                    No trip matches{needle ? ` "${query.trim()}"` : ''}{checking ? ' among the rows to check' : ''}.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-20">
              <tr className="bg-red-50 text-red-900">
                <td className="border-t border-red-100 bg-red-50" />
                <td className="border-t border-red-100 bg-red-50 px-[0.85em] py-[0.9em] font-semibold">Totals</td>
                <td className="z-30 whitespace-nowrap border-t border-red-100 bg-red-50 px-[0.85em] py-[0.9em] sm:sticky sm:left-0">
                  {totals.trips} {totals.trips === 1 ? 'trip' : 'trips'}, {counted} {counted === 1 ? 'row' : 'rows'}
                </td>
                <td className="border-t border-red-100 bg-red-50" />
                {TRUCK_COLUMNS.map(({ key }) => (
                  <td key={key} className="border-t border-red-100 bg-red-50 px-[0.5em] py-[0.9em] text-right font-semibold tabular-nums" aria-label={`Total ${truckColumnLabel(key, sheet.rates).toLowerCase()}`}>
                    {key === 'fare' ? '' : showTotal(totals.columns[key])}
                  </td>
                ))}
                <td className="border-t border-red-100 bg-red-50" />
              </tr>
            </tfoot>
          </table>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-gray-100 px-5 py-4 text-sm text-gray-600 sm:px-7">
        <p>{filtering ? `Showing ${visible?.size ?? 0} of ${counted} ${counted === 1 ? 'row' : 'rows'}` : `Showing all ${counted} ${counted === 1 ? 'row' : 'rows'}`}</p>
        <p className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span>Enter moves to the next cell. In the last cell it adds a row.</span>
          <span className="inline-flex items-center gap-2"><span className="h-4 w-4 rounded border border-green-200 bg-green-50" aria-hidden="true" />Automatic</span>
          <span className="inline-flex items-center gap-2">
            <span className="relative h-4 w-4 rounded border border-gray-300 bg-white" aria-hidden="true">
              <span className="absolute right-0 top-0 border-l-[6px] border-t-[6px] border-l-transparent border-t-orange-500" />
            </span>
            Typed over, clear it to go back
          </span>
        </p>
      </div>
    </section>
  );
}
