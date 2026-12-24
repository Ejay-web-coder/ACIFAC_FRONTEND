// Ledger: the cash book as on the Excel sheet (Date, Particulars, OR#, Debit,
// CV#, Credit, Balance), optionally with one column per category and their
// totals on top. Balances are the real running balance after each entry; the
// filters only choose which rows are shown.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { toast } from 'sonner';
import { formatDate } from '../utils/dateTime';
import { useCashLedger } from './CashLedgerContext';
import {
  matchesSearch, orderedCategories, periodBalances, periodLabel, rowsInPeriod, sumCredit, sumDebit, totalsByCategory, type LedgerRow, type Period,
} from './calc';
import { CashInBankCard } from './CashInBankCard';
import { EntryDetails } from './EntryDetails';
import { downloadWorkbook, printDocument, type XCell } from './exportFile';
import { amountCell, formatAmount } from './money';
import { ExportButtons, PeriodPicker, inputClass, labelClass, num, td, th, useSessionState } from './ui';

interface Filters { period: Period; type: 'all' | 'receipt' | 'disbursement'; categoryId: number; search: string; showCategories: boolean }
const INITIAL: Filters = { period: { kind: 'all' }, type: 'all', categoryId: 0, search: '', showCategories: false };

export function LedgerTab() {
  const { year, rows, beginning, categories, categoryById, loading } = useCashLedger();
  const [filters, setFilters] = useSessionState<Filters>('ledgerFilters', INITIAL);
  const [open, setOpen] = useState<number | null>(null);
  const [params, setParams] = useSearchParams();
  const yearNumber = year?.year ?? new Date().getFullYear();
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((current) => ({ ...current, [key]: value }));

  const shown = useMemo(() => rowsInPeriod(rows, filters.period, yearNumber).filter((row) =>
    (filters.type === 'all' || row.entry.entryType === filters.type)
    && (!filters.categoryId || row.lines.some((line) => line.categoryId === filters.categoryId))
    && matchesSearch(row.entry, filters.search)), [rows, filters, yearNumber]);
  const { opening, closing } = periodBalances(rows, beginning, filters.period, yearNumber);
  const debit = sumDebit(shown);
  const credit = sumCredit(shown);
  const totals = useMemo(() => totalsByCategory(shown), [shown]);
  // Category columns: every category with an amount in what is shown, income first (as on the sheet).
  const columns = useMemo(() => orderedCategories(categories).filter((category) => totals.get(category.id)), [categories, totals]);
  const narrowed = filters.type !== 'all' || filters.categoryId !== 0 || filters.search.trim() !== '';
  const openingLabel = filters.period.kind === 'all' ? 'Beginning balance' : 'Balance forward';

  // After saving, the ledger opens on the entry (filters cleared if they hide it), then scrolls to it.
  const target = Number(params.get('entry')) || null;
  const [scrollTo, setScrollTo] = useState<number | null>(null);
  useEffect(() => {
    if (!target || loading || !rows.some((row) => row.entry.id === target)) return;
    if (!shown.some((row) => row.entry.id === target)) setFilters((current) => ({ ...current, period: { kind: 'all' }, type: 'all', categoryId: 0, search: '' }));
    setOpen(target);
    setScrollTo(target);
    setParams((current) => { current.delete('entry'); return current; }, { replace: true });
  }, [target, rows, shown, loading, setFilters, setParams]);
  useEffect(() => {
    if (!scrollTo) return;
    const element = document.getElementById(`ledger-row-${scrollTo}`);
    if (!element) return;
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setScrollTo(null);
  }, [scrollTo, shown]);

  const lineAmount = (row: LedgerRow, categoryId: number) => row.lines.find((line) => line.categoryId === categoryId)?.cents ?? 0;
  const title = `Cash Ledger ${yearNumber}`;
  const subtitle = [periodLabel(filters.period, yearNumber), narrowed ? 'filtered' : ''].filter(Boolean).join(' · ');

  const exportExcel = async () => {
    // The original layout: totals on top, headers, the opening balance, then the entries with one column per category.
    const exportColumns = orderedCategories(categories).filter((category) => category.isActive || totals.get(category.id));
    const sheetRows: XCell[][] = [
      ['', 'TOTALS', '', { cents: debit }, '', { cents: credit }, { cents: closing }, '', ...exportColumns.map((category) => ({ cents: totals.get(category.id) ?? 0 }))],
      ['Date', 'Particulars', 'OR#', 'Debit', 'CV#', 'Credit', 'Balance', '', ...exportColumns.map((category) => category.name)],
      ['', openingLabel, '', '', '', '', { cents: opening }],
      ...shown.map((row): XCell[] => [
        { date: row.entry.entryDate }, row.entry.particulars, row.entry.orNo ?? '', row.debit ? { cents: row.debit } : '', row.entry.cvNo ?? '',
        row.credit ? { cents: row.credit } : '', { cents: row.balance }, '',
        ...exportColumns.map((category) => { const cents = lineAmount(row, category.id); return cents ? { cents } : ''; }),
      ]),
    ];
    await downloadWorkbook(`${title}${filters.period.kind === 'all' ? '' : ` ${subtitle}`}.xlsx`, [{ name: `LEDGER ${yearNumber}`, rows: sheetRows, widths: [11, 28, 8, 13, 8, 13, 14, 2, ...exportColumns.map(() => 13)] }]);
  };

  const print = () => {
    const extra = filters.showCategories ? columns : [];
    const ok = printDocument({
      title, subtitle, landscape: true,
      sections: [{
        columns: [{ label: 'Date' }, { label: 'Particulars' }, { label: 'OR#' }, { label: 'Debit', align: 'right' }, { label: 'CV#' }, { label: 'Credit', align: 'right' }, { label: 'Balance', align: 'right' }, ...extra.map((category) => ({ label: category.name, align: 'right' as const }))],
        rows: [
          ['', openingLabel, '', '', '', '', formatAmount(opening), ...extra.map(() => '')],
          ...shown.map((row) => [formatDate(row.entry.entryDate, true), row.entry.particulars, row.entry.orNo ?? '', amountCell(row.debit), row.entry.cvNo ?? '', amountCell(row.credit), formatAmount(row.balance), ...extra.map((category) => amountCell(lineAmount(row, category.id)))]),
          ['', 'Totals', '', formatAmount(debit), '', formatAmount(credit), formatAmount(closing), ...extra.map((category) => formatAmount(totals.get(category.id) ?? 0))],
        ],
        boldRows: [0, shown.length + 1],
      }],
    });
    if (!ok) toast.error('Allow pop-ups for this site to print.');
  };

  const income = orderedCategories(categories, 'income');
  const expense = orderedCategories(categories, 'expense');
  const colSpan = 7 + (filters.showCategories ? columns.length : 0);

  return (
    <div className="space-y-4">
      <CashInBankCard key={year?.id ?? 0} />
      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-[var(--shadow-card)]" aria-label="Filters">
        <div className="flex flex-wrap items-end gap-3">
          <PeriodPicker value={filters.period} onChange={(period) => set('period', period)} year={yearNumber} />
          <label className={labelClass}>Type
            <select value={filters.type} onChange={(event) => set('type', event.target.value as Filters['type'])} className={`${inputClass} mt-1`}>
              <option value="all">Receipts and disbursements</option>
              <option value="receipt">Receipts only</option>
              <option value="disbursement">Disbursements only</option>
            </select>
          </label>
          <label className={labelClass}>Category
            <select value={filters.categoryId} onChange={(event) => set('categoryId', Number(event.target.value))} className={`${inputClass} mt-1 max-w-56`}>
              <option value={0}>All categories</option>
              <optgroup label="Income (receipts)">{income.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</optgroup>
              <optgroup label="Expense (disbursements)">{expense.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</optgroup>
            </select>
          </label>
          <label className={`${labelClass} min-w-48 flex-1`}>Search
            <span className="relative mt-1 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input type="search" value={filters.search} onChange={(event) => set('search', event.target.value)} placeholder="Particulars, OR# or CV#" className={`${inputClass} pl-9`} />
            </span>
          </label>
          <label className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-gray-700">
            <input type="checkbox" checked={filters.showCategories} onChange={(event) => set('showCategories', event.target.checked)} className="h-4 w-4 rounded border-gray-300 accent-green-600" />
            Show category columns
          </label>
          <div className="ml-auto"><ExportButtons onExcel={() => void exportExcel()} onPrint={print} disabled={loading} /></div>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]">
        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full border-separate border-spacing-0">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className={th}>Date</th>
                <th className={`${th} min-w-48`}>Particulars</th>
                <th className={th}>OR#</th>
                <th className={`${th} text-right`}>Debit</th>
                <th className={th}>CV#</th>
                <th className={`${th} text-right`}>Credit</th>
                <th className={`${th} text-right`}>Balance</th>
                {filters.showCategories && columns.map((category) => (
                  <th key={category.id} className={`${th} text-right ${category.type === 'income' ? 'bg-green-50' : 'bg-red-50/60'}`}>{category.name}</th>
                ))}
              </tr>
              {filters.showCategories && (
                <tr className="bg-gray-100 font-semibold">
                  <td className={`${td} bg-gray-100 text-xs uppercase text-gray-600`} colSpan={3}>Totals</td>
                  <td className={`${td} ${num} bg-gray-100`}>{formatAmount(debit)}</td>
                  <td className={`${td} bg-gray-100`} />
                  <td className={`${td} ${num} bg-gray-100`}>{formatAmount(credit)}</td>
                  <td className={`${td} bg-gray-100`} />
                  {columns.map((category) => <td key={category.id} className={`${td} ${num} bg-gray-100`}>{formatAmount(totals.get(category.id) ?? 0)}</td>)}
                </tr>
              )}
            </thead>
            <tbody>
              <tr className="bg-amber-50/60">
                <td className={td} />
                <td className={`${td} font-semibold`}>{openingLabel}</td>
                <td className={td} colSpan={4} />
                <td className={`${td} ${num} font-semibold`}>{formatAmount(opening)}</td>
                {filters.showCategories && columns.map((category) => <td key={category.id} className={td} />)}
              </tr>
              {shown.map((row) => {
                const expanded = open === row.entry.id;
                return (
                  <Fragment key={row.entry.id}>
                    <tr
                      id={`ledger-row-${row.entry.id}`}
                      onClick={() => setOpen(expanded ? null : row.entry.id)}
                      className={`cursor-pointer ${expanded ? 'bg-green-50' : 'hover:bg-gray-50'}`}
                      aria-expanded={expanded}
                    >
                      <td className={`${td} whitespace-nowrap`}>
                        <span className="inline-flex items-center gap-1">{expanded ? <ChevronDown className="h-3.5 w-3.5 text-gray-400" /> : <ChevronRight className="h-3.5 w-3.5 text-gray-400" />}{formatDate(row.entry.entryDate, true)}</span>
                      </td>
                      <td className={td}>
                        <button type="button" className="text-left hover:underline" onClick={(event) => { event.stopPropagation(); setOpen(expanded ? null : row.entry.id); }}>{row.entry.particulars}</button>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>{row.entry.orNo ?? ''}</td>
                      <td className={`${td} ${num} text-green-800`}>{amountCell(row.debit)}</td>
                      <td className={`${td} whitespace-nowrap`}>{row.entry.cvNo ?? ''}</td>
                      <td className={`${td} ${num} text-red-800`}>{amountCell(row.credit)}</td>
                      <td className={`${td} ${num} font-medium ${row.balance < 0 ? 'text-red-700' : ''}`}>{formatAmount(row.balance)}</td>
                      {filters.showCategories && columns.map((category) => <td key={category.id} className={`${td} ${num}`}>{amountCell(lineAmount(row, category.id))}</td>)}
                    </tr>
                    {expanded && (
                      <tr><td colSpan={colSpan} className="border-b border-gray-200 p-0"><EntryDetails row={row} /></td></tr>
                    )}
                  </Fragment>
                );
              })}
              {!shown.length && (
                <tr><td colSpan={colSpan} className="px-4 py-10 text-center text-sm text-gray-500">{loading ? 'Loading…' : 'No entries match.'}</td></tr>
              )}
            </tbody>
            <tfoot className="sticky bottom-0">
              <tr className="bg-gray-100 font-semibold">
                <td className={`${td} bg-gray-100`} colSpan={3}>{shown.length} {shown.length === 1 ? 'entry' : 'entries'} · Totals</td>
                <td className={`${td} ${num} bg-gray-100 text-green-800`}>{formatAmount(debit)}</td>
                <td className={`${td} bg-gray-100`} />
                <td className={`${td} ${num} bg-gray-100 text-red-800`}>{formatAmount(credit)}</td>
                <td className={`${td} ${num} bg-gray-100`} title="Cash balance at the end of the period">{formatAmount(closing)}</td>
                {filters.showCategories && columns.map((category) => <td key={category.id} className={`${td} bg-gray-100`} />)}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      <p className="text-xs text-gray-500">
        Ending balance for {periodLabel(filters.period, yearNumber)}: <span className="font-semibold tabular-nums text-gray-800">{formatAmount(closing)}</span>.
        {' '}Balances are the cash balance after each entry, in date order then the order entered{narrowed ? '; the type, category and search filters only hide rows' : ''}. Click a row for its categories, Edit or Delete.
        {filters.categoryId !== 0 && <> Of the totals, {categoryById.get(filters.categoryId)?.name}: <span className="font-semibold tabular-nums">{formatAmount(totals.get(filters.categoryId) ?? 0)}</span>.</>}
      </p>
    </div>
  );
}
