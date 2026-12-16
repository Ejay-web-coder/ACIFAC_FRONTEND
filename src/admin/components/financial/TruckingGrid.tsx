// The trucking sheet on screen, laid out like the Excel one: the totals over the
// column headings, then one row per trip. Enter moves to the next cell; Enter in
// the very last cell adds a row. Computed cells (green) say how in their heading;
// typed over, they turn amber and keep what was typed. A BACKLOAD row is indented
// under its trip, whose shares are on its last row.
import { memo, type FormEvent } from 'react';
import { CornerDownRight, Highlighter, Plus, Trash2 } from 'lucide-react';
import { formatTotal } from './financialRecord';
import {
  MARKED_COLUMNS, TRUCK_COLUMNS, isBackload, isTruckAutoField, isTruckRowEmpty, nextMark, truckColumnLabel, truckFormula,
  type TruckAutoField, type TruckCells, type TruckField, type TruckRates, type TruckRow, type TruckSheet, type TruckTotals,
} from './truckingRecord';

export type TruckCellField = 'date' | 'particulars' | 'cargo' | TruckField;

export const PARTICULARS_LIST_ID = 'trucking-record-particulars';
export const CARGO_LIST_ID = 'trucking-record-cargo';

const WIDTH: Partial<Record<TruckField, string>> = { fare: 'w-16', netKg: 'w-24', food: 'w-20', pamasahe: 'w-28', maintenance: 'w-24' };
const cellInput = 'h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm tabular-nums text-gray-900 placeholder:text-gray-300 focus:border-green-600 focus:outline-none focus:ring-2 focus:ring-green-600/30';
const AUTO_CLASS = 'border-green-200 bg-green-50 text-green-900';
const TYPED_OVER_CLASS = 'border-amber-300 bg-amber-50 text-amber-900';
const MARK_CLASS = { yellow: 'border-yellow-400 bg-yellow-200 text-yellow-950', red: 'border-red-400 bg-red-200 text-red-950' } as const;
const headCell = 'border-b border-gray-200 bg-white px-1.5 py-2 text-center align-bottom text-[11px] font-semibold uppercase tracking-wide text-gray-600';

const toInput = (value: number | null | undefined) => (value === null || value === undefined ? '' : String(value));

function autoTitle(key: TruckAutoField, rates: TruckRates, automatic: boolean, sharesHere: boolean) {
  const formula = truckFormula(key, rates);
  if (!automatic) return `Typed over (automatic: ${formula}). Clear it to make it automatic again; type - for none.`;
  if (key !== 'pamasahe' && !sharesHere) return "This trip's shares are on its last row (the backload under it).";
  return `Automatic: ${formula}. Type to change it for this row.`;
}

interface RowProps {
  row: TruckRow;
  index: number;
  rates: TruckRates;
  cells: TruckCells | undefined;
  /** The trip's shares are computed on this row: it is the trip's last row. */
  sharesHere: boolean;
  onCell: (rowId: string, field: TruckCellField, value: string) => void;
  onAutoBlur: (rowId: string, field: TruckAutoField) => void;
  onMark: (rowId: string) => void;
  onBackload: (rowId: string) => void;
  onRemove: (rowId: string) => void;
}

const TruckRowView = memo(function TruckRowView({ row, index, rates, cells, sharesHere, onCell, onAutoBlur, onMark, onBackload, onRemove }: RowProps) {
  const empty = isTruckRowEmpty(row);
  const backload = isBackload(row);
  const number = index + 1;
  const next = nextMark(row.mark);
  return (
    <tr data-row-id={row.id} className="hover:bg-gray-50/60">
      <td className={`border-b border-gray-100 px-2 text-center text-xs tabular-nums ${empty ? 'text-gray-300' : 'text-gray-500'}`} title={empty ? 'Empty row: not counted or printed' : undefined}>{number}</td>
      <td className="border-b border-gray-100 p-1">
        <input type="date" value={row.date} onChange={(event) => onCell(row.id, 'date', event.target.value)} aria-label={`Row ${number} date`} className={`${cellInput} w-[9.25rem]`} />
      </td>
      <td className="z-10 border-b border-gray-100 bg-white p-1 sm:sticky sm:left-0">
        <div className="flex items-center gap-1">
          {backload && <CornerDownRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />}
          <input
            list={PARTICULARS_LIST_ID}
            value={row.particulars}
            onChange={(event) => onCell(row.id, 'particulars', event.target.value)}
            aria-label={`Row ${number} particulars`}
            title={backload ? 'Backload: counted with the trip above it' : 'The client; write BACKLOAD for the return load of the trip above'}
            placeholder="Client or BACKLOAD"
            maxLength={120}
            className={`${cellInput} ${backload ? 'w-40 italic text-gray-700' : 'w-[11.25rem]'}`}
          />
        </div>
      </td>
      <td className="border-b border-gray-100 p-1">
        <input list={CARGO_LIST_ID} value={row.cargo} onChange={(event) => onCell(row.id, 'cargo', event.target.value)} aria-label={`Row ${number} cargo`} placeholder="Cargo" maxLength={40} className={`${cellInput} w-24 uppercase`} />
      </td>
      {TRUCK_COLUMNS.map(({ key }) => {
        const autoKey = isTruckAutoField(key) ? key : null;
        const automatic = autoKey !== null && !row.manual[autoKey];
        const value = automatic ? toInput(cells?.[key]) : (row.values[key] ?? '');
        const marked = row.mark && MARKED_COLUMNS.includes(key) ? MARK_CLASS[row.mark] : '';
        return (
          <td key={key} className="border-b border-gray-100 p-1">
            <input
              inputMode="decimal"
              autoComplete="off"
              value={value}
              onChange={(event) => onCell(row.id, key, event.target.value)}
              onBlur={autoKey ? () => onAutoBlur(row.id, autoKey) : undefined}
              aria-label={`Row ${number} ${truckColumnLabel(key, rates).toLowerCase()}`}
              title={autoKey ? autoTitle(autoKey, rates, automatic, sharesHere) : undefined}
              className={`${cellInput} ${WIDTH[key] ?? 'w-24'} text-right ${marked || (automatic ? AUTO_CLASS : autoKey ? TYPED_OVER_CLASS : '')} ${marked && autoKey && !automatic ? 'font-semibold' : ''}`}
            />
          </td>
        );
      })}
      <td className="border-b border-gray-100 px-1">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onMark(row.id)}
            aria-label={next ? `Mark row ${number} ${next}` : `Unmark row ${number}`}
            title={row.mark ? `Marked ${row.mark}. Click to ${next ? `mark ${next}` : 'unmark'}.` : 'Mark yellow (click again for red)'}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${row.mark === 'yellow' ? 'bg-yellow-200 text-yellow-900 hover:bg-yellow-300' : row.mark === 'red' ? 'bg-red-200 text-red-900 hover:bg-red-300' : 'text-gray-400 hover:bg-yellow-50 hover:text-yellow-700'}`}
          >
            <Highlighter className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onBackload(row.id)}
            aria-label={`Add a backload row under row ${number}`}
            title="Add a BACKLOAD row under this one"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:bg-green-50 hover:text-green-700"
          >
            <CornerDownRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onRemove(row.id)}
            aria-label={`Delete row ${number}`}
            title="Delete row"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
});

export function TruckingGrid({ sheet, cells, totals, particulars, cargoes, onCell, onAutoBlur, onMark, onBackload, onRemove, onAddRow }: {
  sheet: TruckSheet;
  cells: Map<string, TruckCells>;
  totals: TruckTotals;
  particulars: string[];
  cargoes: string[];
  onAddRow: () => void;
} & Pick<RowProps, 'onCell' | 'onAutoBlur' | 'onMark' | 'onBackload' | 'onRemove'>) {
  const counted = sheet.rows.filter((row) => !isTruckRowEmpty(row)).length;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onAddRow();
  };
  // A row carries its trip's shares unless the next filled row is its backload.
  const sharesHere = new Set<string>();
  const filled = sheet.rows.filter((row) => !isTruckRowEmpty(row));
  filled.forEach((row, index) => { if (!filled[index + 1] || !isBackload(filled[index + 1])) sharesHere.add(row.id); });

  return (
    <form onSubmit={submit} aria-label={`Trips of ${sheet.truck || 'this truck'}`}>
      <datalist id={PARTICULARS_LIST_ID}>{['BACKLOAD', ...particulars].map((item) => <option key={item} value={item} />)}</datalist>
      <datalist id={CARGO_LIST_ID}>{cargoes.map((item) => <option key={item} value={item} />)}</datalist>
      <div className="overflow-auto md:max-h-[68vh]">
        <table className="min-w-max border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-20">
            <tr>
              <th colSpan={2} className="border-b border-red-100 bg-white px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-red-800">Totals</th>
              <th className="z-30 border-b border-red-100 bg-white px-2 py-1.5 text-left text-xs font-normal text-gray-500 sm:sticky sm:left-0">
                {totals.trips} {totals.trips === 1 ? 'trip' : 'trips'}{counted !== totals.trips ? ` · ${counted} rows` : ''}
              </th>
              <th className="border-b border-red-100 bg-white" />
              {TRUCK_COLUMNS.map(({ key }) => (
                <th key={key} className="border-b border-red-200 bg-red-100 px-2 py-1.5 text-right text-xs font-semibold tabular-nums text-red-900" aria-label={`Total ${truckColumnLabel(key, sheet.rates).toLowerCase()}`}>
                  {key === 'fare' ? '' : formatTotal(totals.columns[key])}
                </th>
              ))}
              <th className="border-b border-red-100 bg-white" />
            </tr>
            <tr>
              <th className={`${headCell} w-10`}>#</th>
              <th className={`${headCell} text-left`}>Date</th>
              <th className={`${headCell} z-30 text-left sm:sticky sm:left-0`}>Particulars</th>
              <th className={`${headCell} text-left`}>Cargo</th>
              {TRUCK_COLUMNS.map(({ key, hint, unit }) => {
                const auto = isTruckAutoField(key);
                return (
                  <th key={key} className={headCell} title={hint}>
                    <span className="block whitespace-nowrap">{truckColumnLabel(key, sheet.rates)}</span>
                    <span className={`block whitespace-nowrap text-[10px] font-medium normal-case tracking-normal ${auto ? 'text-green-700' : 'text-gray-400'}`}>
                      {auto ? truckFormula(key, sheet.rates).replace(' of pamasahe − expenses − food', ' of the trip') : unit}
                    </span>
                  </th>
                );
              })}
              <th className={headCell}><span className="sr-only">Row actions</span></th>
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, index) => (
              <TruckRowView
                key={row.id}
                row={row}
                index={index}
                rates={sheet.rates}
                cells={cells.get(row.id)}
                sharesHere={sharesHere.has(row.id)}
                onCell={onCell}
                onAutoBlur={onAutoBlur}
                onMark={onMark}
                onBackload={onBackload}
                onRemove={onRemove}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-2 border-t border-gray-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <button type="submit" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-4 text-sm font-semibold text-green-700 hover:bg-green-50">
          <Plus className="h-4 w-4" />Add row
        </button>
        <p className="text-xs text-gray-500">
          Enter moves to the next cell; Enter in the last cell adds a row.
          <span className="ml-2 inline-flex items-center gap-1"><span className="h-3 w-3 rounded border border-green-200 bg-green-50" aria-hidden="true" />automatic</span>
          <span className="ml-2 inline-flex items-center gap-1"><span className="h-3 w-3 rounded border border-amber-300 bg-amber-50" aria-hidden="true" />typed over</span>
        </p>
      </div>
    </form>
  );
}
