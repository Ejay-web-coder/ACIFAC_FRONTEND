import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Eye, RefreshCw, Save } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '../../lib/api';
import { useLiveRefresh } from '../../lib/liveUpdates';
import { currentYear, isPastYear, setOperationYear, useOperationYear } from '../../lib/operationYear';
import { fetchAnnualBook, fetchAnnualBooks, saveAnnualBook, type AnnualBookSummary, type SavedBook, type YearFigures } from '../../app/services/annualBookApi';
import { formatDateTime } from '../../utils/dateTime';
import { confirmAction } from '../../app/components/common/ConfirmDialog';

const peso = (value: number | null | undefined) => `₱${Number(value ?? 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const count = (value: number) => value.toLocaleString('en-PH');
// How many earlier years the year picker offers besides the saved ones.
const YEARS_BACK = 10;

type BookData = Awaited<ReturnType<typeof fetchAnnualBook>>;

function savedNote(row: { autoSaved: boolean; savedBy: string | null; savedAt: string | null }) {
  if (!row.savedAt) return 'Not saved';
  return `${row.autoSaved ? 'Saved by the system' : `Saved by ${row.savedBy || 'an administrator'}`}, ${formatDateTime(row.savedAt)}`;
}

/** The figures that are counted by date (the balances carried over move on after a year is saved). */
const datedPart = (figures: YearFigures) => JSON.stringify({ ...figures, carriedOver: { shareCapital: figures.carriedOver.shareCapital, savings: figures.carriedOver.savings } });

function Lines({ title, rows, total }: { title: string; rows: Array<[string, string]>; total?: [string, string] }) {
  return (
    <div className="rounded-xl border border-gray-200 p-4">
      <h4 className="text-sm font-bold text-gray-900">{title}</h4>
      <dl className="mt-2 space-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3"><dt className="text-gray-600">{label}</dt><dd className="text-right font-medium tabular-nums text-gray-900">{value}</dd></div>
        ))}
        {total && <div className="flex justify-between gap-3 border-t border-gray-200 pt-1"><dt className="font-semibold text-gray-900">{total[0]}</dt><dd className="text-right font-bold tabular-nums text-green-700">{total[1]}</dd></div>}
      </dl>
    </div>
  );
}

function YearBook({ figures, isCurrent }: { figures: YearFigures; isCurrent: boolean }) {
  const { netIncome, overallIncome, kadiwa, machinery, loans, savings, shareCapital, dues, attendance, members, carriedOver } = figures;
  const nextYear = figures.year + 1;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      <Lines title="Net Income of Operation" rows={[
        ['Kadiwa Store', peso(netIncome.parts.kadiwa)], ['Machinery', peso(netIncome.parts.machinery)], ['Trucking', peso(netIncome.parts.trucking)],
        ['Loans (interest and penalties)', peso(netIncome.parts.loans)], ['Others', peso(netIncome.parts.others)],
      ]} total={['Total', peso(netIncome.total)]} />
      <Lines title="Overall Income (Cash Ledger)" rows={overallIncome.exists
        ? [['Receipts', peso(overallIncome.receipts)], ['Disbursements', peso(overallIncome.disbursements)]]
        : [['The Cash Ledger has no such year', '—']]}
        total={overallIncome.exists ? ['Receipts - disbursements', peso(overallIncome.net)] : undefined} />
      <Lines title="Kadiwa Store" rows={[
        ['Sales recorded', count(kadiwa.sales)], ['Gross sales', peso(kadiwa.gross)], ['Cost of goods', peso(kadiwa.costOfGoods)], ['Expenses', peso(kadiwa.expenses)],
      ]} total={['Net sales', peso(kadiwa.netSales)]} />
      <Lines title="Machinery" rows={[
        ['Bookings', `${count(machinery.bookings)} · ${peso(machinery.bookingFees)}`], ['Services', `${count(machinery.services)} · ${peso(machinery.serviceFeesCharged)} charged`],
        ['Service fees collected', peso(machinery.serviceFeesCollected)], ['Bag sales (hunos)', peso(machinery.bagSales)], ['Expenses', peso(machinery.expenses)],
      ]} />
      <Lines title="Loans & Payments" rows={[
        ['Loans released', `${count(loans.released)} · ${peso(loans.amountReleased)}`], ['Payments', count(loans.payments)], ['Principal', peso(loans.principal)],
        ['Interest', peso(loans.interest)], ['Late penalties', peso(loans.penalties)],
      ]} total={['Collected', peso(loans.collected)]} />
      <Lines title="Savings, Share Capital and Dues" rows={[
        ['Savings deposits', peso(savings.deposits)], ['Savings withdrawals', peso(savings.withdrawals)],
        ['Share capital paid', `${count(shareCapital.contributions)} · ${peso(shareCapital.paid)}`], ['Dues collected', peso(dues.collected)],
        ['Activities held', count(attendance.activities)], ['New members', count(members.joined)],
      ]} />
      <div className="md:col-span-2 xl:col-span-3">
        <Lines title={isCurrent ? 'Balances now (they carry over into the next year)' : `Carried over into ${nextYear}`} rows={[
          ['Active members', count(carriedOver.activeMembers)],
          [isCurrent ? 'Share capital' : `Share capital (December 31, ${figures.year})`, peso(carriedOver.shareCapital)],
          [isCurrent ? 'Savings balance' : `Savings balance (December 31, ${figures.year})`, peso(carriedOver.savings)],
          [isCurrent ? 'Unpaid loans' : 'Unpaid loans (when saved)', peso(carriedOver.unpaidLoans)],
          [isCurrent ? 'Kadiwa store capital (puhunan)' : 'Kadiwa store capital (when saved)', peso(carriedOver.kadiwaCapital)],
          [isCurrent ? 'Kadiwa stock at cost' : 'Kadiwa stock at cost (when saved)', peso(carriedOver.kadiwaStock)],
        ]} />
      </div>
    </div>
  );
}

export function AnnualBookSettings() {
  const operationYear = useOperationYear();
  const thisYear = currentYear();
  const [list, setList] = useState<{ current: AnnualBookSummary; years: AnnualBookSummary[] } | null>(null);
  const [openYear, setOpenYear] = useState<number>(operationYear);
  const [book, setBook] = useState<BookData | null>(null);
  const [saving, setSaving] = useState(false);

  const loadList = useCallback(() => {
    fetchAnnualBooks().then(setList).catch((error) => toast.error(errorMessage(error, 'Unable to load the Annual Book.')));
  }, []);
  const loadBook = useCallback(() => {
    setBook(null);
    fetchAnnualBook(openYear).then(setBook).catch((error) => toast.error(errorMessage(error, `Unable to load ${openYear}.`)));
  }, [openYear]);
  useEffect(loadList, [loadList]);
  useEffect(loadBook, [loadBook]);
  useLiveRefresh(['annual_books'], () => { loadList(); loadBook(); });

  // The picker: this year, every saved year, and the ten before this one.
  const years = useMemo(() => {
    const set = new Set<number>([thisYear, operationYear, ...(list?.years.map((row) => row.year) ?? [])]);
    for (let year = thisYear - 1; year >= thisYear - YEARS_BACK; year -= 1) set.add(year);
    return [...set].sort((a, b) => b - a);
  }, [thisYear, operationYear, list]);

  const rows = list ? [list.current, ...list.years] : [];
  const saved: SavedBook | null = book?.saved ?? null;
  const shown = saved?.figures ?? book?.live ?? null;
  const changedSinceSaved = Boolean(saved && book && datedPart(saved.figures) !== datedPart(book.live));

  const save = async () => {
    if (!book || book.isCurrent || saving) return;
    if (saved && !(await confirmAction(`Save ${book.year} again with the figures as the records add up now? The figures saved ${formatDateTime(saved.savedAt)} are replaced.`, { confirmLabel: 'Save again' }))) return;
    setSaving(true);
    try {
      await saveAnnualBook(book.year);
      toast.success(`${book.year} saved in the Annual Book`);
      loadList();
      loadBook();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to save the year.'));
    } finally {
      setSaving(false);
    }
  };

  const show = (year: number) => {
    setOperationYear(year);
    toast.success(year === thisYear ? `Operations are back on ${thisYear}` : `Every operation page now shows ${year}`, { description: year === thisYear ? undefined : `Choose ${thisYear} here, or Back to ${thisYear} at the top of any page, to return.` });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900"><BookOpen className="h-5 w-5 text-green-700" /> Annual Book</h2>
        <p className="mt-1 text-sm text-gray-600">
          The dashboard and every operation page count one year at a time. On January 1 the operations start again at zero, and the year that ended is saved here by itself.
          Nothing is deleted. Members, share capital, savings balances, unpaid loans, the Kadiwa stock and the store capital carry over into the new year.
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-green-200 bg-green-50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-gray-900">Operations shown</p>
          <p className="text-xs text-gray-600">{isPastYear(operationYear) ? `Looking back at ${operationYear} in this browser tab. A new tab or sign-in starts on ${thisYear}.` : `The current year. It moves to ${thisYear + 1} by itself on January 1.`}</p>
        </div>
        <div className="flex gap-2">
          <select aria-label="Operation year" value={operationYear} onChange={(event) => show(Number(event.target.value))} className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold">
            {years.map((year) => <option key={year} value={year}>{year}{year === thisYear ? ' (this year)' : ''}</option>)}
          </select>
          {isPastYear(operationYear) && (
            <button type="button" onClick={() => show(thisYear)} className="h-10 rounded-xl bg-green-600 px-4 text-sm font-semibold text-white hover:bg-green-700">Back to {thisYear}</button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-4 py-3">Year</th>
              <th className="px-4 py-3 text-right">Net Income of Operation</th>
              <th className="px-4 py-3 text-right">Overall Income</th>
              <th className="px-4 py-3 text-right">Kadiwa Net Sales</th>
              <th className="px-4 py-3 text-right">Loan Collections</th>
              <th className="px-4 py-3">Saved</th>
              <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {!list && <tr><td colSpan={7} className="px-4 py-6 text-center text-gray-500">Loading…</td></tr>}
            {rows.map((row) => (
              <tr key={row.year} className={row.year === openYear ? 'bg-green-50/60' : ''}>
                <td className="whitespace-nowrap px-4 py-3 font-semibold text-gray-900">{row.year}{row.year === thisYear && <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">This year</span>}</td>
                <td className="px-4 py-3 text-right tabular-nums">{peso(row.netIncome)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{row.overallIncome === null ? <span className="text-gray-400">—</span> : peso(row.overallIncome)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{peso(row.kadiwaNetSales)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{peso(row.loanCollected)}</td>
                <td className="px-4 py-3 text-xs text-gray-600">{row.year === thisYear ? `In progress; saved by itself on January 1, ${thisYear + 1}` : savedNote(row)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  <button type="button" onClick={() => setOpenYear(row.year)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-green-700 hover:bg-green-50"><Eye className="h-4 w-4" /> View</button>
                  {row.year !== operationYear && <button type="button" onClick={() => show(row.year)} className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-100">Show operations</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="space-y-3" aria-live="polite">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-base font-bold text-gray-900">{openYear} Annual Book</h3>
            <p className="text-xs text-gray-600">
              {!book ? 'Loading…'
                : book.isCurrent ? `This year so far, as the records add up now. It is saved by itself on January 1, ${openYear + 1}.`
                : saved ? `${savedNote(saved)}.` : 'Not saved yet. The figures below are the records as they add up now.'}
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={loadBook} className="inline-flex h-10 items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50"><RefreshCw className="h-4 w-4" /> Refresh</button>
            {book && !book.isCurrent && (
              <button type="button" onClick={save} disabled={saving} className="inline-flex h-10 items-center gap-2 rounded-xl bg-green-600 px-4 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60">
                <Save className="h-4 w-4" /> {saving ? 'Saving…' : saved ? 'Save again' : 'Save to Annual Book'}
              </button>
            )}
          </div>
        </div>
        {changedSinceSaved && book && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Records of {openYear} were added or changed after it was saved: the net income of operation is now {peso(book.live.netIncome.total)} (saved: {peso(saved?.figures.netIncome.total)}). Save again to keep the new figures.
          </p>
        )}
        {shown && <YearBook figures={shown} isCurrent={Boolean(book?.isCurrent)} />}
      </section>
    </div>
  );
}
