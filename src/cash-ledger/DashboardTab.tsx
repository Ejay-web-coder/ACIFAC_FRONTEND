// Cash Ledger dashboard: the balances and totals of the selected year or month,
// the month-by-month table and the year's biggest expense categories.
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownCircle, ArrowUpCircle, CirclePlus, Landmark, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { StatCard } from '../app/components/common/UiKit';
import { CashInBankCard } from './CashInBankCard';
import { useCashLedger } from './CashLedgerContext';
import { MONTHS, monthlySummary, orderedCategories, periodBalances, periodLabel, rowsInPeriod, sumCredit, sumDebit, totalsByCategory, type Period } from './calc';
import { downloadWorkbook, printDocument, type XCell } from './exportFile';
import { formatAmount } from './money';
import { ExportButtons, PeriodPicker, num, primaryButton, td, th, useSessionState } from './ui';

export function DashboardTab() {
  const { year, rows, beginning, categories, loading } = useCashLedger();
  const [state, setState] = useSessionState<{ period: Period }>('dashboard', { period: { kind: 'all' } });
  const yearNumber = year?.year ?? new Date().getFullYear();
  const period = state.period.kind === 'range' ? { kind: 'all' } as Period : state.period;

  const inPeriod = useMemo(() => rowsInPeriod(rows, period, yearNumber), [rows, period, yearNumber]);
  const { opening, closing } = periodBalances(rows, beginning, period, yearNumber);
  const receipts = sumDebit(inPeriod);
  const disbursements = sumCredit(inPeriod);
  const months = useMemo(() => monthlySummary(rows, beginning), [rows, beginning]);
  const lastMonth = rows.length ? rows[rows.length - 1].month : 0;

  const topExpenses = useMemo(() => {
    const totals = totalsByCategory(rows.filter((row) => row.entry.entryType === 'disbursement'));
    return orderedCategories(categories, 'expense')
      .map((category) => ({ category, cents: totals.get(category.id) ?? 0 }))
      .filter((item) => item.cents > 0)
      .sort((a, b) => b.cents - a.cents)
      .slice(0, 10);
  }, [rows, categories]);
  const totalExpenses = sumCredit(rows);
  const biggest = topExpenses[0]?.cents ?? 0;
  const label = periodLabel(period, yearNumber);
  const isYear = period.kind === 'all';

  const exportExcel = () => downloadWorkbook(`Cash Ledger dashboard ${yearNumber}.xlsx`, [
    {
      name: 'Summary',
      rows: [
        ['Period', label],
        ['Beginning balance', { cents: opening }],
        ['Total receipts', { cents: receipts }],
        ['Total disbursements', { cents: disbursements }],
        [isYear ? 'Current balance' : 'Ending balance', { cents: closing }],
      ],
      widths: [22, 18],
    },
    {
      name: 'Monthly',
      rows: [
        ['Month', 'Receipts', 'Disbursements', 'Net', 'Ending balance'],
        ...months.map((month): XCell[] => [MONTHS[month.month - 1], { cents: month.receipts }, { cents: month.disbursements }, { cents: month.net }, { cents: month.ending }]),
        ['Total', { cents: sumDebit(rows) }, { cents: totalExpenses }, { cents: sumDebit(rows) - totalExpenses }, { cents: months[11]?.ending ?? beginning }],
      ],
      widths: [14, 16, 16, 16, 16],
    },
    { name: 'Top expenses', rows: [['Category', 'Total', 'Share'], ...topExpenses.map((item): XCell[] => [item.category.name, { cents: item.cents }, totalExpenses ? `${((item.cents / totalExpenses) * 100).toFixed(1)}%` : ''])], widths: [30, 16, 10] },
  ]);

  const print = () => {
    const ok = printDocument({
      title: `Cash Ledger ${yearNumber}`, subtitle: label,
      sections: [
        { columns: [{ label: label }, { label: 'Amount', align: 'right' }], rows: [['Beginning balance', formatAmount(opening)], ['Total receipts', formatAmount(receipts)], ['Total disbursements', formatAmount(disbursements)], [isYear ? 'Current balance' : 'Ending balance', formatAmount(closing)]], boldRows: [3] },
        {
          heading: 'Month by month',
          columns: [{ label: 'Month' }, { label: 'Receipts', align: 'right' }, { label: 'Disbursements', align: 'right' }, { label: 'Net', align: 'right' }, { label: 'Ending balance', align: 'right' }],
          rows: months.map((month) => [MONTHS[month.month - 1], formatAmount(month.receipts), formatAmount(month.disbursements), formatAmount(month.net), formatAmount(month.ending)]),
        },
        { heading: 'Top 10 expense categories', columns: [{ label: 'Category' }, { label: 'Total', align: 'right' }], rows: topExpenses.map((item) => [item.category.name, formatAmount(item.cents)]) },
      ],
    });
    if (!ok) toast.error('Allow pop-ups for this site to print.');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PeriodPicker value={period} onChange={(next) => setState({ period: next })} year={yearNumber} allowRange={false} />
        <div className="flex flex-wrap gap-2">
          <Link to="/cash-ledger/new" className={primaryButton}><CirclePlus className="h-4 w-4" />New entry</Link>
          <ExportButtons onExcel={() => void exportExcel()} onPrint={print} disabled={loading} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={isYear ? `Beginning balance ${yearNumber}` : `Balance at start of ${MONTHS[(period as { month: number }).month - 1]}`} value={formatAmount(opening)} icon={Landmark} tone="soft" loading={loading} />
        <StatCard label="Total receipts" value={formatAmount(receipts)} icon={ArrowDownCircle} tone="green" loading={loading} detail={`${inPeriod.filter((row) => row.debit).length} receipts · ${label}`} />
        <StatCard label="Total disbursements" value={formatAmount(disbursements)} icon={ArrowUpCircle} tone="warning" loading={loading} detail={`${inPeriod.filter((row) => row.credit).length} disbursements · ${label}`} />
        <StatCard label={isYear ? 'Current balance' : `Balance at end of ${MONTHS[(period as { month: number }).month - 1]}`} value={formatAmount(closing)} icon={Wallet} tone="dark" loading={loading} detail={closing < 0 ? 'Below zero' : undefined} />
      </div>

      <CashInBankCard key={year?.id ?? 0} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]">
          <header className="border-b border-gray-100 px-4 py-3"><h2 className="text-sm font-semibold text-gray-900">Month by month, {yearNumber}</h2></header>
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0">
              <thead>
                <tr><th className={th}>Month</th><th className={`${th} text-right`}>Receipts</th><th className={`${th} text-right`}>Disbursements</th><th className={`${th} text-right`}>Net</th><th className={`${th} text-right`}>Ending balance</th></tr>
              </thead>
              <tbody>
                {months.map((month) => {
                  const selected = period.kind === 'month' && period.month === month.month;
                  const future = month.month > lastMonth && month.entries === 0;
                  return (
                    <tr key={month.month} className={`${selected ? 'bg-green-50' : ''} ${future ? 'text-gray-400' : ''} cursor-pointer hover:bg-gray-50`} onClick={() => setState({ period: selected ? { kind: 'all' } : { kind: 'month', month: month.month } })}>
                      <td className={`${td} ${future ? 'text-gray-400' : ''}`}>{MONTHS[month.month - 1]}</td>
                      <td className={`${td} ${num} ${future ? 'text-gray-400' : 'text-green-800'}`}>{formatAmount(month.receipts)}</td>
                      <td className={`${td} ${num} ${future ? 'text-gray-400' : 'text-red-800'}`}>{formatAmount(month.disbursements)}</td>
                      <td className={`${td} ${num} ${future ? 'text-gray-400' : month.net < 0 ? 'text-red-700' : ''}`}>{formatAmount(month.net)}</td>
                      <td className={`${td} ${num} font-medium ${future ? 'text-gray-400' : month.ending < 0 ? 'text-red-700' : ''}`}>{formatAmount(month.ending)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-gray-50 font-semibold">
                  <td className={td}>Year</td>
                  <td className={`${td} ${num}`}>{formatAmount(sumDebit(rows))}</td>
                  <td className={`${td} ${num}`}>{formatAmount(totalExpenses)}</td>
                  <td className={`${td} ${num}`}>{formatAmount(sumDebit(rows) - totalExpenses)}</td>
                  <td className={`${td} ${num}`}>{formatAmount(months[11]?.ending ?? beginning)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">Click a month to see its figures in the cards above.</p>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]">
          <header className="border-b border-gray-100 px-4 py-3"><h2 className="text-sm font-semibold text-gray-900">Top 10 expense categories, {yearNumber}</h2></header>
          {topExpenses.length ? (
            <ol className="space-y-3 p-4">
              {topExpenses.map((item, index) => (
                <li key={item.category.id}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate text-gray-800"><span className="mr-1.5 text-xs text-gray-400">{index + 1}.</span>{item.category.name}</span>
                    <span className="shrink-0 tabular-nums font-semibold text-gray-900">{formatAmount(item.cents)}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
                      <div className="h-full rounded-full bg-green-600" style={{ width: `${biggest ? Math.max(2, (item.cents / biggest) * 100) : 0}%` }} />
                    </div>
                    <span className="w-12 text-right text-xs tabular-nums text-gray-500">{totalExpenses ? `${((item.cents / totalExpenses) * 100).toFixed(1)}%` : ''}</span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="p-4 text-sm text-gray-500">No disbursements in {yearNumber} yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
