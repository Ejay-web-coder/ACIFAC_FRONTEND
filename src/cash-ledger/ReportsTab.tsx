// Reports: the monthly summary per category, income rows and expense rows,
// January to December plus the year's total, with the net and the balance at
// the end of each month. Every category is included, those added later too.
import { useMemo } from 'react';
import { toast } from 'sonner';
import { useCashLedger } from './CashLedgerContext';
import { SHORT_MONTHS, monthlyByCategory, monthlySummary, orderedCategories } from './calc';
import { downloadWorkbook, printDocument, type XCell } from './exportFile';
import { amountCell, formatAmount } from './money';
import { ExportButtons, num, td, th, useSessionState } from './ui';
import type { LedgerCategory } from './api';

export function ReportsTab() {
  const { year, rows, beginning, categories, loading } = useCashLedger();
  const [options, setOptions] = useSessionState<{ hideEmpty: boolean }>('reports', { hideEmpty: true });
  const yearNumber = year?.year ?? new Date().getFullYear();
  const byCategory = useMemo(() => monthlyByCategory(rows), [rows]);
  const months = useMemo(() => monthlySummary(rows, beginning), [rows, beginning]);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const valuesOf = (category: LedgerCategory) => byCategory.get(category.id) ?? Array(12).fill(0);
  const listed = (type: LedgerCategory['type']) => orderedCategories(categories, type).filter((category) => !options.hideEmpty || byCategory.has(category.id));
  const income = listed('income');
  const expense = listed('expense');
  const receipts = months.map((month) => month.receipts);
  const disbursements = months.map((month) => month.disbursements);
  const net = months.map((month) => month.net);
  const ending = months.map((month) => month.ending);
  const title = `Monthly summary per category ${yearNumber}`;

  // [label, twelve months, total or null (no total for balances), kind]
  type Line = [string, number[], number | null, 'heading' | 'category' | 'total' | 'balance'];
  const lines: Line[] = [
    ['RECEIPTS (income)', [], null, 'heading'],
    ...income.map((category): Line => [category.name, valuesOf(category), sum(valuesOf(category)), 'category']),
    ['Total receipts', receipts, sum(receipts), 'total'],
    ['DISBURSEMENTS (expenses)', [], null, 'heading'],
    ...expense.map((category): Line => [category.name, valuesOf(category), sum(valuesOf(category)), 'category']),
    ['Total disbursements', disbursements, sum(disbursements), 'total'],
    ['Net (receipts less disbursements)', net, sum(net), 'total'],
    ['Ending balance', ending, ending[11] ?? beginning, 'balance'],
  ];

  const exportExcel = () => downloadWorkbook(`${title}.xlsx`, [{
    name: `Summary ${yearNumber}`,
    rows: [
      ['Category', ...SHORT_MONTHS, 'Total'],
      ['Beginning balance', ...SHORT_MONTHS.map(() => ''), { cents: beginning }],
      ...lines.map(([label, values, total, kind]): XCell[] => kind === 'heading' ? [label] : [label, ...values.map((cents) => ({ cents })), total === null ? '' : { cents: total }]),
    ],
    widths: [34, ...SHORT_MONTHS.map(() => 13), 15],
  }]);

  const print = () => {
    const ok = printDocument({
      title, subtitle: `Beginning balance ${formatAmount(beginning)}`, landscape: true,
      sections: [{
        columns: [{ label: 'Category' }, ...SHORT_MONTHS.map((month) => ({ label: month, align: 'right' as const })), { label: 'Total', align: 'right' }],
        rows: lines.map(([label, values, total, kind]) => kind === 'heading' ? [label, ...SHORT_MONTHS.map(() => ''), ''] : [label, ...values.map(amountCell), total === null ? '' : formatAmount(total)]),
        boldRows: lines.map(([, , , kind], index) => (kind === 'category' ? -1 : index)).filter((index) => index >= 0),
      }],
    });
    if (!ok) toast.error('Allow pop-ups for this site to print.');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <p className="text-sm text-gray-500">Beginning balance {formatAmount(beginning)}. Totals come from the amounts of every entry.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={options.hideEmpty} onChange={(event) => setOptions({ hideEmpty: event.target.checked })} className="h-4 w-4 accent-green-600" />
            Hide categories with no amount
          </label>
          <ExportButtons onExcel={() => void exportExcel()} onPrint={print} disabled={loading} />
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]">
        <div className="max-h-[75vh] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className={`${th} sticky left-0 z-20 min-w-56`}>Category</th>
                {SHORT_MONTHS.map((month) => <th key={month} className={`${th} text-right`}>{month}</th>)}
                <th className={`${th} text-right`}>Total</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(([label, values, total, kind], lineIndex) => {
                if (kind === 'heading') {
                  return <tr key={lineIndex}><td colSpan={14} className="sticky left-0 border-b border-gray-200 bg-gray-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-gray-700">{label}</td></tr>;
                }
                const strong = kind !== 'category';
                return (
                  <tr key={lineIndex} className={strong ? 'bg-gray-50 font-semibold' : 'hover:bg-gray-50'}>
                    <td className={`${td} sticky left-0 ${strong ? 'bg-gray-50' : 'bg-white'}`}>{label}</td>
                    {values.map((cents, index) => <td key={index} className={`${td} ${num} ${cents < 0 ? 'text-red-700' : ''}`}>{kind === 'category' ? amountCell(cents) : formatAmount(cents)}</td>)}
                    <td className={`${td} ${num} font-semibold ${(total ?? 0) < 0 ? 'text-red-700' : ''}`}>{total === null ? '' : formatAmount(total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
