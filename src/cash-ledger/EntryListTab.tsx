// Cash Receipts and Disbursements: the entries of one kind with their
// categories, a summary per category and, for receipts, the gaps in the OR#
// sequence.
import { Fragment, useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Search, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { formatDate } from '../utils/dateTime';
import type { EntryType } from './api';
import { useCashLedger } from './CashLedgerContext';
import { categoryTypeFor, matchesSearch, numberGaps, orderedCategories, periodLabel, rowsInPeriod, totalsByCategory, type LedgerRow, type Period } from './calc';
import { EntryDetails } from './EntryDetails';
import { downloadWorkbook, printDocument, type XCell } from './exportFile';
import { formatAmount } from './money';
import { ExportButtons, PeriodPicker, inputClass, labelClass, num, td, th, useSessionState } from './ui';

interface Filters { period: Period; search: string; categoryId: number; allCategories: boolean }
const INITIAL: Filters = { period: { kind: 'all' }, search: '', categoryId: 0, allCategories: false };

export function EntryListTab({ type }: { type: EntryType }) {
  const { year, rows, categories, categoryById, loading } = useCashLedger();
  const [filters, setFilters] = useSessionState<Filters>(`${type}Filters`, INITIAL);
  const [open, setOpen] = useState<number | null>(null);
  const yearNumber = year?.year ?? new Date().getFullYear();
  const receipts = type === 'receipt';
  const numberLabel = receipts ? 'OR#' : 'CV#';
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((current) => ({ ...current, [key]: value }));

  const ofType = useMemo(() => rows.filter((row) => row.entry.entryType === type), [rows, type]);
  const shown = useMemo(() => rowsInPeriod(ofType, filters.period, yearNumber).filter((row) =>
    matchesSearch(row.entry, filters.search) && (!filters.categoryId || row.lines.some((line) => line.categoryId === filters.categoryId))), [ofType, filters, yearNumber]);
  const totals = useMemo(() => totalsByCategory(shown), [shown]);
  const grand = shown.reduce((sum, row) => sum + row.total, 0);
  const typeCategories = orderedCategories(categories, categoryTypeFor(type));
  const summary = typeCategories.filter((category) => filters.allCategories ? category.isActive || totals.get(category.id) : totals.get(category.id));
  const gaps = useMemo(() => (receipts ? numberGaps(ofType.map((row) => row.entry.orNo)) : null), [receipts, ofType]);

  const numberOf = (row: LedgerRow) => (receipts ? row.entry.orNo : row.entry.cvNo) ?? '';
  const categoryText = (row: LedgerRow) => row.lines.length === 1
    ? categoryById.get(row.lines[0].categoryId)?.name ?? ''
    : row.lines.map((line) => `${categoryById.get(line.categoryId)?.name ?? '?'} ${formatAmount(line.cents)}`).join(' · ');
  const title = `${receipts ? 'Cash Receipts' : 'Disbursements'} ${yearNumber}`;
  const subtitle = periodLabel(filters.period, yearNumber);

  const exportExcel = async () => {
    const list: XCell[][] = [
      ['Date', 'Particulars', numberLabel, 'Amount', receipts ? 'Category' : 'Categories'],
      ...shown.map((row): XCell[] => [{ date: row.entry.entryDate }, row.entry.particulars, numberOf(row), { cents: row.total }, categoryText(row)]),
      ['', 'Total', '', { cents: grand }, ''],
    ];
    const perCategory: XCell[][] = [['Category', 'Total'], ...summary.map((category): XCell[] => [category.name, { cents: totals.get(category.id) ?? 0 }]), ['Grand total', { cents: grand }]];
    const sheets = [{ name: receipts ? 'Cash receipts' : 'Disbursements', rows: list, widths: [11, 30, 9, 14, 50] }, { name: 'Summary', rows: perCategory, widths: [32, 16] }];
    if (gaps) sheets.push({ name: 'Missing OR#', rows: [['Missing OR#'], ...gaps.ranges.map((range): XCell[] => [range])], widths: [16] });
    await downloadWorkbook(`${title}${filters.period.kind === 'all' ? '' : ` ${subtitle}`}.xlsx`, sheets);
  };

  const print = () => {
    const ok = printDocument({
      title, subtitle,
      sections: [
        {
          columns: [{ label: 'Date' }, { label: 'Particulars' }, { label: numberLabel }, { label: 'Amount', align: 'right' }, { label: receipts ? 'Category' : 'Categories' }],
          rows: [...shown.map((row) => [formatDate(row.entry.entryDate, true), row.entry.particulars, numberOf(row), formatAmount(row.total), categoryText(row)]), ['', 'Total', '', formatAmount(grand), '']],
          boldRows: [shown.length],
        },
        {
          heading: `Total per ${receipts ? 'income' : 'expense'} category`,
          columns: [{ label: 'Category' }, { label: 'Total', align: 'right' }],
          rows: [...summary.map((category) => [category.name, formatAmount(totals.get(category.id) ?? 0)]), ['Grand total', formatAmount(grand)]],
          boldRows: [summary.length],
        },
      ],
    });
    if (!ok) toast.error('Allow pop-ups for this site to print.');
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-[var(--shadow-card)]" aria-label="Filters">
        <div className="flex flex-wrap items-end gap-3">
          <PeriodPicker value={filters.period} onChange={(period) => set('period', period)} year={yearNumber} />
          <label className={labelClass}>Category
            <select value={filters.categoryId} onChange={(event) => set('categoryId', Number(event.target.value))} className={`${inputClass} mt-1 max-w-56`}>
              <option value={0}>All categories</option>
              {typeCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <label className={`${labelClass} min-w-48 flex-1`}>Search
            <span className="relative mt-1 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input type="search" value={filters.search} onChange={(event) => set('search', event.target.value)} placeholder={`Particulars or ${numberLabel}`} className={`${inputClass} pl-9`} />
            </span>
          </label>
          <div className="ml-auto"><ExportButtons onExcel={() => void exportExcel()} onPrint={print} disabled={loading} /></div>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]">
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full border-separate border-spacing-0">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className={th}>Date</th>
                  <th className={`${th} min-w-44`}>Particulars</th>
                  <th className={th}>{numberLabel}</th>
                  <th className={`${th} text-right`}>Amount</th>
                  <th className={`${th} min-w-48`}>{receipts ? 'Category' : 'Categories'}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => {
                  const expanded = open === row.entry.id;
                  return (
                    <Fragment key={row.entry.id}>
                      <tr onClick={() => setOpen(expanded ? null : row.entry.id)} className={`cursor-pointer ${expanded ? 'bg-green-50' : 'hover:bg-gray-50'}`} aria-expanded={expanded}>
                        <td className={`${td} whitespace-nowrap`}>
                          <span className="inline-flex items-center gap-1">{expanded ? <ChevronDown className="h-3.5 w-3.5 text-gray-400" /> : <ChevronRight className="h-3.5 w-3.5 text-gray-400" />}{formatDate(row.entry.entryDate, true)}</span>
                        </td>
                        <td className={td}>{row.entry.particulars}</td>
                        <td className={`${td} whitespace-nowrap`}>{numberOf(row)}</td>
                        <td className={`${td} ${num} font-medium ${receipts ? 'text-green-800' : 'text-red-800'}`}>{formatAmount(row.total)}</td>
                        <td className={`${td} text-xs text-gray-600`}>{categoryText(row)}</td>
                      </tr>
                      {expanded && <tr><td colSpan={5} className="border-b border-gray-200 p-0"><EntryDetails row={row} /></td></tr>}
                    </Fragment>
                  );
                })}
                {!shown.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-gray-500">{loading ? 'Loading…' : `No ${receipts ? 'receipts' : 'disbursements'} match.`}</td></tr>}
              </tbody>
              <tfoot className="sticky bottom-0">
                <tr className="bg-gray-100 font-semibold">
                  <td className={`${td} bg-gray-100`} colSpan={3}>{shown.length} {receipts ? (shown.length === 1 ? 'receipt' : 'receipts') : (shown.length === 1 ? 'disbursement' : 'disbursements')} · Total</td>
                  <td className={`${td} ${num} bg-gray-100`}>{formatAmount(grand)}</td>
                  <td className={`${td} bg-gray-100`} />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <aside className="space-y-4">
          <section className="rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]">
            <header className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
              <h2 className="text-sm font-semibold text-gray-900">Total per {receipts ? 'income' : 'expense'} category</h2>
              <label className="inline-flex items-center gap-1.5 text-xs text-gray-600">
                <input type="checkbox" checked={filters.allCategories} onChange={(event) => set('allCategories', event.target.checked)} className="h-3.5 w-3.5 accent-green-600" />All
              </label>
            </header>
            <table className="w-full text-sm">
              <tbody>
                {summary.map((category) => (
                  <tr key={category.id} className="border-b border-gray-50">
                    <td className="px-4 py-1.5 text-gray-700">{category.name}{!category.isActive && <span className="text-xs text-gray-400"> (inactive)</span>}</td>
                    <td className={`px-4 py-1.5 ${num} ${totals.get(category.id) ? 'text-gray-900' : 'text-gray-400'}`}>{formatAmount(totals.get(category.id) ?? 0)}</td>
                  </tr>
                ))}
                {!summary.length && <tr><td className="px-4 py-3 text-gray-500" colSpan={2}>No amounts in this period.</td></tr>}
              </tbody>
              <tfoot>
                <tr className="bg-gray-50 font-semibold"><td className="px-4 py-2">Grand total</td><td className={`px-4 py-2 ${num}`}>{formatAmount(grand)}</td></tr>
              </tfoot>
            </table>
          </section>

          {gaps && (
            <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-[var(--shadow-card)]">
              <h2 className="text-sm font-semibold text-gray-900">Missing OR#</h2>
              {gaps.first === null ? (
                <p className="mt-2 text-sm text-gray-500">No numbered receipts yet.</p>
              ) : gaps.missing === 0 ? (
                <p className="mt-2 flex items-center gap-2 text-sm text-green-800"><CheckCircle2 className="h-4 w-4" />No gaps from OR# {gaps.first} to {gaps.last}.</p>
              ) : (
                <>
                  <p className="mt-2 flex items-start gap-2 text-sm text-amber-800"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{gaps.missing} {gaps.missing === 1 ? 'number is' : 'numbers are'} missing between OR# {gaps.first} and {gaps.last} in {yearNumber}:</p>
                  <p className="mt-2 flex flex-wrap gap-1.5">{gaps.ranges.map((range) => <span key={range} className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-900 ring-1 ring-amber-200">{range}</span>)}</p>
                  <p className="mt-2 text-xs text-gray-500">Cancelled receipts show here too: they have no amount, so they are not entries.</p>
                </>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
