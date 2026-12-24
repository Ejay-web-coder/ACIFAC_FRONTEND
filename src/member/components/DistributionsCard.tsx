import { useCallback, useEffect, useState } from 'react';
import { HandCoins, PiggyBank } from 'lucide-react';
import { fetchMyDistributions, ratePercent, type DistributionKind, type MyDistribution } from '../../app/services/distributionsApi';
import { useLiveRefresh } from '../../lib/liveUpdates';
import { formatPeso } from '../../utils/money';

const ICONS: Record<DistributionKind, typeof HandCoins> = { patronage: HandCoins, dividends: PiggyBank };
const BASIS: Record<DistributionKind, string> = { patronage: 'your patronage', dividends: 'your dividends total' };
const EARLIER_SHOWN = 3;

/** The member's patronage refund and dividends as the office entered them: the latest year in full,
 * the earlier years in a line each. Nothing is shown until the office enters one. */
export function DistributionsCard() {
  const [rows, setRows] = useState<MyDistribution[] | null>(null);

  const load = useCallback(() => {
    // A failure only hides the card: the rest of the dashboard still shows.
    fetchMyDistributions().then(setRows).catch(() => setRows([]));
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(['member_distributions'], load);

  if (!rows?.length) return null;
  const latestYear = rows[0].year;
  const latest = rows.filter((row) => row.year === latestYear);
  const earlierYears = [...new Set(rows.filter((row) => row.year !== latestYear).map((row) => row.year))].slice(0, EARLIER_SHOWN);

  return (
    <section className="rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]" aria-labelledby="my-distributions-title">
      <div className="flex items-center gap-2.5 border-b border-gray-100 px-4 py-2.5">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-green-50 text-green-800 ring-1 ring-green-100"><HandCoins className="h-4 w-4" aria-hidden="true" /></span>
        <h2 id="my-distributions-title" className="min-w-0 flex-1 text-base font-bold leading-snug text-gray-900">Patronage refund and dividends {latestYear}</h2>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2">
        {latest.map((row) => {
          const Icon = ICONS[row.kind];
          return (
            <div key={row.kind} className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-medium text-gray-600"><Icon className="h-4 w-4" aria-hidden="true" />{row.label}</p>
              <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-gray-900">{formatPeso(row.amount)}</p>
              <p className="text-xs text-gray-500">{ratePercent(row.rate)} of {BASIS[row.kind]}, {formatPeso(row.memberTotal)}</p>
            </div>
          );
        })}
      </div>
      {earlierYears.length > 0 && (
        <ul className="divide-y divide-gray-100 border-t border-gray-100 text-sm">
          {earlierYears.map((year) => (
            <li key={year} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 px-4 py-2">
              <span className="w-12 font-semibold text-gray-700">{year}</span>
              {rows.filter((row) => row.year === year).map((row) => (
                <span key={row.kind} className="text-gray-600">{row.label} <strong className="tabular-nums text-gray-900">{formatPeso(row.amount)}</strong></span>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
