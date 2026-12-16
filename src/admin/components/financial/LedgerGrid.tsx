// The ledger sheet on screen, laid out like the paper one: the totals over the
// column headings, then one row per day's operation. Enter moves to the next
// cell (see enterToNextField); Enter in the very last cell adds a row.
// Automatic cells (green) show what they are computed from in their heading;
// typed over, they turn amber and keep what was typed.
import { memo, type FormEvent } from 'react';
import { Highlighter, Plus, Trash2 } from 'lucide-react';
import {
  AUTO_FIELDS, COLUMNS, areaLabel, cellValue, formatTotal, isAutoField, isRowEmpty,
  type AutoField, type LedgerRow, type LedgerSheet, type NumericField, type Rates, type SheetTotals,
} from './financialRecord';

export type CellField = 'date' | 'client' | NumericField;

export const CLIENTS_LIST_ID = 'financial-record-clients';

const UNITS: Record<NumericField, string> = {
  area: 'ha', ani: 'sacks', hunos: 'sacks', diesel: '₱', sako: '₱', maintenance: '₱', misc: '₱', food: '₱',
  bilad: '₱', canvas: '₱', perDiem: '₱', directLabor: '₱', kilos: 'kg', sales: '₱',
};
const FROM_LABEL = { ani: 'Ani', hunos: 'Hunos', area: 'Area' } as const;
const WIDTH: Partial<Record<NumericField, string>> = { area: 'w-16', ani: 'w-16', hunos: 'w-16', misc: 'w-20', maintenance: 'w-24', directLabor: 'w-24', sales: 'w-28', diesel: 'w-24' };

const cellInput = 'h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm tabular-nums text-gray-900 placeholder:text-gray-300 focus:border-green-600 focus:outline-none focus:ring-2 focus:ring-green-600/30';
const AUTO_CLASS = 'border-green-200 bg-green-50 text-green-900';
const TYPED_OVER_CLASS = 'border-amber-300 bg-amber-50 text-amber-900';
const headCell = 'border-b border-gray-200 bg-white px-1.5 py-2 text-center align-bottom text-[11px] font-semibold uppercase tracking-wide text-gray-600';

const toInput = (value: number | null) => (value === null ? '' : String(value));

function rateText(rates: Rates, key: AutoField) {
  const { from, rate } = AUTO_FIELDS[key];
  return `${FROM_LABEL[from].toLowerCase()} × ${rates[rate] || '0'}`;
}

function autoTitle(key: AutoField, rates: Rates, automatic: boolean) {
  const formula = `${FROM_LABEL[AUTO_FIELDS[key].from]} × ₱${rates[AUTO_FIELDS[key].rate] || '0'}`;
  return automatic
    ? `Automatic: ${formula}. Type to change it for this row (0 for none).`
    : `Typed over (automatic would be ${formula}). Clear it to make it automatic again.`;
}

interface RowProps {
  row: LedgerRow;
  index: number;
  rates: Rates;
  onCell: (rowId: string, field: CellField, value: string) => void;
  onAutoBlur: (rowId: string, field: AutoField) => void;
  onHighlight: (rowId: string) => void;
  onRemove: (rowId: string) => void;
}

const LedgerRowView = memo(function LedgerRowView({ row, index, rates, onCell, onAutoBlur, onHighlight, onRemove }: RowProps) {
  const empty = isRowEmpty(row);
  const number = index + 1;
  return (
    <tr data-row-id={row.id} className="hover:bg-gray-50/60">
      <td className={`border-b border-gray-100 px-2 text-center text-xs tabular-nums ${empty ? 'text-gray-300' : 'text-gray-500'}`} title={empty ? 'Empty row: not counted or printed' : undefined}>{number}</td>
      <td className="border-b border-gray-100 p-1">
        <input type="date" value={row.date} onChange={(event) => onCell(row.id, 'date', event.target.value)} aria-label={`Row ${number} date`} className={`${cellInput} w-[9.25rem]`} />
      </td>
      <td className="z-10 border-b border-gray-100 bg-white p-1 sm:sticky sm:left-0">
        <input
          list={CLIENTS_LIST_ID}
          value={row.client}
          onChange={(event) => onCell(row.id, 'client', event.target.value)}
          aria-label={`Row ${number} client`}
          placeholder="Client"
          maxLength={120}
          className={`${cellInput} w-48 ${row.highlight ? 'border-yellow-400 bg-yellow-100 font-medium' : ''}`}
        />
      </td>
      {COLUMNS.map(({ key, label }) => {
        const autoKey = isAutoField(key) ? key : null;
        const automatic = autoKey !== null && !row.manual[autoKey];
        const value = automatic ? toInput(cellValue(row, key, rates)) : (row.values[key] ?? '');
        return (
          <td key={key} className="border-b border-gray-100 p-1">
            <input
              inputMode="decimal"
              autoComplete="off"
              value={value}
              onChange={(event) => onCell(row.id, key, event.target.value)}
              onBlur={autoKey ? () => onAutoBlur(row.id, autoKey) : undefined}
              aria-label={`Row ${number} ${label.toLowerCase()}`}
              title={autoKey ? autoTitle(autoKey, rates, automatic) : undefined}
              className={`${cellInput} ${WIDTH[key] ?? 'w-20'} text-right ${automatic ? AUTO_CLASS : autoKey ? TYPED_OVER_CLASS : ''}`}
            />
          </td>
        );
      })}
      <td className="border-b border-gray-100 px-1">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onHighlight(row.id)}
            aria-pressed={Boolean(row.highlight)}
            aria-label={`${row.highlight ? 'Unmark' : 'Mark'} row ${number} in yellow`}
            title={row.highlight ? 'Marked: the client is yellow on the PDF. Click to unmark.' : 'Mark in yellow on the PDF'}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${row.highlight ? 'bg-yellow-200 text-yellow-900 hover:bg-yellow-300' : 'text-gray-400 hover:bg-yellow-50 hover:text-yellow-700'}`}
          >
            <Highlighter className="h-4 w-4" />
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

export function LedgerGrid({ sheet, tractor = false, totals, clients, onCell, onAutoBlur, onHighlight, onRemove, onAddRow }: {
  sheet: LedgerSheet;
  /** A tractor's sheet: the area is the area operated. */
  tractor?: boolean;
  totals: SheetTotals;
  clients: string[];
  onAddRow: () => void;
} & Pick<RowProps, 'onCell' | 'onAutoBlur' | 'onHighlight' | 'onRemove'>) {
  const counted = sheet.rows.filter((row) => !isRowEmpty(row)).length;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onAddRow();
  };

  return (
    <form onSubmit={submit} aria-label={`Ledger rows for ${sheet.machine || 'this machine'}`}>
      <datalist id={CLIENTS_LIST_ID}>{clients.map((client) => <option key={client} value={client} />)}</datalist>
      <div className="overflow-auto md:max-h-[68vh]">
        <table className="min-w-max border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-20">
            {/* The totals over the headings, as on the paper sheet. */}
            <tr>
              <th colSpan={2} className="border-b border-red-100 bg-white px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-red-800">Totals</th>
              <th className="z-30 border-b border-red-100 bg-white px-2 py-1.5 text-left text-xs font-normal text-gray-500 sm:sticky sm:left-0">
                {counted} {counted === 1 ? 'row' : 'rows'}
              </th>
              {COLUMNS.map(({ key, label }) => (
                <th key={key} className="border-b border-red-200 bg-red-100 px-2 py-1.5 text-right text-xs font-semibold tabular-nums text-red-900" aria-label={`Total ${label.toLowerCase()}`}>
                  {formatTotal(totals.columns[key])}
                </th>
              ))}
              <th className="border-b border-red-100 bg-white" />
            </tr>
            <tr>
              <th className={`${headCell} w-10`}>#</th>
              <th className={`${headCell} text-left`}>Date</th>
              <th className={`${headCell} z-30 text-left sm:sticky sm:left-0`}>Client</th>
              {COLUMNS.map(({ key, label, hint }) => (
                <th key={key} className={headCell} title={key === 'area' ? `${areaLabel(tractor)}, hectares` : hint}>
                  <span className="block whitespace-nowrap">{label}</span>
                  <span className={`block whitespace-nowrap text-[10px] font-medium normal-case tracking-normal ${isAutoField(key) ? 'text-green-700' : 'text-gray-400'}`}>
                    {isAutoField(key) ? rateText(sheet.rates, key) : UNITS[key]}
                  </span>
                </th>
              ))}
              <th className={headCell}><span className="sr-only">Row actions</span></th>
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, index) => (
              <LedgerRowView
                key={row.id}
                row={row}
                index={index}
                rates={sheet.rates}
                onCell={onCell}
                onAutoBlur={onAutoBlur}
                onHighlight={onHighlight}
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
