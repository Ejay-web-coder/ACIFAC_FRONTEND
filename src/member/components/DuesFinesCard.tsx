import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, CircleCheck, Gavel } from 'lucide-react';
import { Skeleton } from '../../app/components/common/UiKit';
import { dueKindLabel, fetchMyDues, isFine, type Due, type MemberDuesDetail } from '../../app/services/duesApi';
import { useLiveRefresh } from '../../lib/liveUpdates';
import { errorMessage } from '../../lib/api';
import { formatDate } from '../../utils/dateTime';
import { formatPeso, sumMoney } from '../../utils/money';

const SHOWN = 3;

/** The member's unpaid fines (the penalties) and other dues, for the member dashboard: the total, the fines
 * apart, and the first few, fines first. The card opens the member's Dues list: their fines when they have
 * unpaid fines, otherwise every unpaid due. */
export function DuesFinesCard() {
  const [detail, setDetail] = useState<MemberDuesDetail | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    fetchMyDues().then((response) => { setDetail(response); setError(''); }).catch((reason) => setError(errorMessage(reason, 'Unable to load your dues.')));
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(['member_dues', 'member_dues_payments'], load);

  const unpaid = detail?.dues.filter((due) => due.status === 'unpaid') ?? [];
  const fines = unpaid.filter(isFine);
  const others = unpaid.filter((due) => !isFine(due));
  // Fines first, each part newest first (the order the server gives).
  const shown: Due[] = [...fines, ...others].slice(0, SHOWN);
  const more = unpaid.length - shown.length;
  const total = detail?.summary.unpaid ?? 0;
  const to = fines.length ? '/member/dues?kind=fines' : '/member/dues';

  return (
    <Link to={to} className="block rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)] transition hover:shadow-[var(--shadow-raised)]" aria-label={`Fines and dues: ${formatPeso(total)} still to pay. See the list.`}>
      <div className="flex items-center gap-2.5 border-b border-gray-100 px-4 py-2.5">
        <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${fines.length ? 'bg-red-50 text-red-700 ring-red-100' : 'bg-green-50 text-green-800 ring-green-100'}`}><Gavel className="h-4 w-4" aria-hidden="true" /></span>
        <h2 className="min-w-0 flex-1 truncate text-base font-bold text-gray-900">Fines and dues</h2>
        <span className="inline-flex items-center gap-0.5 text-sm font-semibold text-green-800">See list<ChevronRight className="h-4 w-4" aria-hidden="true" /></span>
      </div>
      {error ? <p className="px-4 py-3 text-sm text-red-600" role="alert">{error}</p>
        : !detail ? <div className="space-y-2 p-3" role="status" aria-label="Loading your fines and dues"><Skeleton className="h-8 w-40 rounded-lg" /><Skeleton className="h-10 rounded-xl" /></div>
          : !unpaid.length ? (
            <p className="flex items-center gap-2 px-4 py-3 text-sm text-gray-600"><CircleCheck className="h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />No unpaid fines or dues. Thank you!</p>
          ) : (
            <>
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-4 pt-3">
                <div>
                  <p className="text-xs font-medium text-gray-500">Still to pay</p>
                  <p className="text-2xl font-extrabold tabular-nums text-amber-700">{formatPeso(total)}</p>
                </div>
                <p className="text-xs text-gray-600">
                  {fines.length > 0 && <span className="font-semibold text-red-700">{fines.length === 1 ? '1 fine' : `${fines.length} fines`} {formatPeso(sumMoney(fines.map((due) => due.amount)))}</span>}
                  {fines.length > 0 && others.length > 0 && ' · '}
                  {others.length > 0 && <span>{others.length === 1 ? '1 other due' : `${others.length} other dues`} {formatPeso(sumMoney(others.map((due) => due.amount)))}</span>}
                </p>
              </div>
              <ul className="mt-2 divide-y divide-gray-100 border-t border-gray-100">
                {shown.map((due) => (
                  <li key={due.id} className="flex items-center gap-3 px-4 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-gray-900">{dueKindLabel(due)}{due.activityTitle ? `: ${due.activityTitle}` : ''}</p>
                      <p className="text-xs text-gray-500">{formatDate(due.dueDate)}</p>
                    </div>
                    {isFine(due) && <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-red-100">Fine</span>}
                    <p className="shrink-0 text-sm font-bold tabular-nums text-gray-900">{formatPeso(due.amount)}</p>
                  </li>
                ))}
              </ul>
              {more > 0 && <p className="border-t border-gray-100 px-4 py-2 text-xs font-medium text-gray-500">and {more} more</p>}
            </>
          )}
    </Link>
  );
}
