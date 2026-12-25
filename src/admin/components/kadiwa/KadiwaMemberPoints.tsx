import { useEffect, useState } from 'react';
import { Award, Search, Trash2, UserRound, Users, Wallet, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  deleteKadiwaMemberPoints, fetchKadiwaMemberPoints, fetchKadiwaMemberPointsDetail,
  type KadiwaBranchFilter, type KadiwaMemberPoints as MemberRow, type KadiwaMemberPointsPurchase,
} from '../../../app/services/authApi';
import { dateOnlyToday, formatDate } from '../../../utils/dateTime';
import { Pagination } from '../../../app/components/common/UiKit';
import { usePagination } from '../../../app/components/common/usePagination';
import { confirmAction } from '../../../app/components/common/ConfirmDialog';
import { peso } from './InventoryForms';

// The members who buy at the Kadiwa Store, for the office: how much each bought
// and the Kadiwa points earned, 1 per PHP 100, from the member purchases written
// on the day's sales (a vendor's sale counts once confirmed). The points are the
// store's own: they are not part of the patronage refund.

type Period = 'month' | 'year' | 'all';
const PERIODS: { id: Period; label: string }[] = [{ id: 'month', label: 'This month' }, { id: 'year', label: 'This year' }, { id: 'all', label: 'All time' }];

function periodRange(period: Period) {
  const today = dateOnlyToday();
  if (period === 'all') return {};
  return { from: period === 'month' ? `${today.slice(0, 7)}-01` : `${today.slice(0, 4)}-01-01`, to: today };
}
const pointsText = (points: number) => `${points.toLocaleString('en-PH', { maximumFractionDigits: 2 })} ${points === 1 ? 'pt' : 'pts'}`;

type PointsParams = { from?: string; to?: string; branch: KadiwaBranchFilter };
// Asks first, then takes the points off. True once they are deleted.
async function removePoints(member: MemberRow, params: PointsParams, question: string, sale?: string) {
  if (!(await confirmAction(question, { confirmLabel: 'Delete', danger: true }))) return false;
  try {
    const result = await deleteKadiwaMemberPoints(member.memberId, { ...params, ...(sale ? { sale } : {}) });
    toast.success(`${pointsText(Number(result.points))} of ${member.name} deleted`);
    return true;
  } catch (error) {
    toast.error('The points were not deleted', { description: error instanceof Error ? error.message : 'Please try again.' });
    return false;
  }
}

export function KadiwaMemberPoints({ branch, refreshKey, showBranch, onChanged }: { onChanged: () => void; branch: KadiwaBranchFilter; refreshKey: number; showBranch: boolean }) {
  const [period, setPeriod] = useState<Period>('year');
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [totals, setTotals] = useState({ members: 0, amount: 0, points: 0 });
  const [pesosPerPoint, setPesosPerPoint] = useState(100);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<MemberRow | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchKadiwaMemberPoints({ ...periodRange(period), branch })
      .then((data) => { if (!active) return; setMembers(data.members); setTotals(data.totals); setPesosPerPoint(data.pesosPerPoint || 100); setError(''); })
      .catch((loadError: Error) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period, branch, refreshKey]);

  const query = search.trim().toLowerCase();
  const shown = query ? members.filter((row) => `${row.name} ${row.memberNumber} ${row.barangay ?? ''}`.toLowerCase().includes(query)) : members;
  const pages = usePagination(shown, { resetKey: `${period}|${branch}|${query}` });
  // Rank by the whole list (most bought first), whatever the search shows.
  const rank = new Map(members.map((row, index) => [row.memberId, index + 1]));
  const periodLabel = PERIODS.find((item) => item.id === period)?.label.toLowerCase() ?? '';
  // Every point shown for the member: of this period, and of the branch shown.
  const removeMember = async (row: MemberRow) => {
    const where = `${period === 'all' ? 'of all time' : `of ${periodLabel}`}${branch === 'all' ? '' : ' at this branch'}`;
    if (await removePoints(row, { ...periodRange(period), branch }, `Delete the ${pointsText(row.points)} of ${row.name} ${where} (${row.purchases} ${row.purchases === 1 ? 'purchase' : 'purchases'}, ${peso(row.amount)})? The store's sales stay as they are. This cannot be undone.`)) { setOpen(null); onChanged(); }
  };
  const removeButton = (row: MemberRow) => (
    <button type="button" onClick={(event) => { event.stopPropagation(); void removeMember(row); }} className="shrink-0 rounded-lg p-2 text-red-600 hover:bg-red-50" aria-label={`Delete the points of ${row.name}`} title="Delete points"><Trash2 className="h-4 w-4" /></button>
  );

  return (
    <div className="rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]">
      <div className="flex flex-col gap-3 border-b border-gray-200 p-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Members who buy</h2>
          <p className="text-sm text-gray-600">Every ₱{pesosPerPoint} a member buys earns 1 Kadiwa point. Write who bought on New Sale, under Member purchases. These points are the store&apos;s own: they do not count in the patronage refund.</p>
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <div className="inline-flex rounded-lg bg-gray-100 p-0.5 text-sm font-medium" role="group" aria-label="Period">
            {PERIODS.map((item) => (
              <button key={item.id} type="button" onClick={() => setPeriod(item.id)} aria-pressed={period === item.id}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 ${period === item.id ? 'bg-white text-green-800 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>{item.label}</button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search member or ID" aria-label="Search members by name or member ID" className="w-full rounded-xl border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-green-600" />
          </div>
        </div>
      </div>

      {error && <p className="mx-4 mt-4 text-sm text-red-600 sm:mx-6" role="alert">{error}</p>}
      <div className="grid grid-cols-3 gap-2 p-4 sm:gap-4 sm:px-6">
        {[
          { label: 'Members', value: String(totals.members), icon: Users, tone: 'border-blue-100 bg-blue-50 text-blue-900' },
          { label: 'Total bought', value: peso(totals.amount), icon: Wallet, tone: 'border-emerald-100 bg-emerald-50 text-emerald-900' },
          { label: 'Points', value: totals.points.toLocaleString('en-PH', { maximumFractionDigits: 2 }), icon: Award, tone: 'border-amber-100 bg-amber-50 text-amber-900' },
        ].map((card) => (
          <div key={card.label} className={`rounded-xl border p-3 sm:p-4 ${card.tone}`}>
            <p className="flex items-center gap-1.5 text-xs opacity-80 sm:text-sm"><card.icon className="hidden h-4 w-4 sm:block" />{card.label}</p>
            <p className="break-words text-lg font-bold tabular-nums sm:text-2xl">{card.value}</p>
          </div>
        ))}
      </div>

      {loading && !members.length ? (
        <p className="px-4 py-10 text-center text-sm text-gray-500">Loading the members…</p>
      ) : !shown.length ? (
        <p className="px-4 py-10 text-center text-sm text-gray-500">{query ? 'No member matches your search.' : `No member purchases ${period === 'all' ? 'yet' : periodLabel}. Write them on New Sale, under Member purchases.`}</p>
      ) : (
        <>
          {/* Phones: one card per member */}
          <ul className="divide-y divide-gray-100 border-t border-gray-100 md:hidden">
            {pages.pageItems.map((row) => (
              <li key={row.memberId} className="flex items-center pr-2">
                <button type="button" onClick={() => setOpen(row)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left hover:bg-gray-50">
                  <span className="w-6 shrink-0 text-xs font-semibold text-gray-400">#{rank.get(row.memberId)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-gray-900">{row.name}</span>
                    <span className="block text-xs text-gray-500">{row.memberNumber} · {row.purchases} {row.purchases === 1 ? 'sale' : 'sales'} · last {formatDate(row.lastPurchase)}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-bold tabular-nums text-green-800">{pointsText(row.points)}</span>
                    <span className="block text-xs tabular-nums text-gray-600">{peso(row.amount)}</span>
                  </span>
                </button>
                {removeButton(row)}
              </li>
            ))}
          </ul>

          {/* Tablet and up */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="w-12 px-4 py-3 font-medium">#</th>
                  <th className="px-4 py-3 font-medium">Member</th>
                  <th className="px-4 py-3 text-right font-medium">Sales</th>
                  <th className="px-4 py-3 text-right font-medium">Total bought</th>
                  <th className="px-4 py-3 text-right font-medium">Points</th>
                  <th className="px-4 py-3 font-medium">Last purchase</th>
                  <th className="px-4 py-3"><span className="sr-only">Delete</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {pages.pageItems.map((row) => (
                  <tr key={row.memberId} onClick={() => setOpen(row)} className="cursor-pointer hover:bg-gray-50">
                    <td className="px-4 py-3 text-gray-400">{rank.get(row.memberId)}</td>
                    <td className="px-4 py-3">
                      <button type="button" onClick={(event) => { event.stopPropagation(); setOpen(row); }} className="text-left font-semibold text-gray-900 hover:text-green-800 hover:underline">{row.name}</button>
                      <p className="text-xs text-gray-500">{row.memberNumber}{row.barangay ? ` · ${row.barangay}` : ''}{row.status !== 'active' ? ` · ${row.status}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-gray-700">{row.purchases}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-gray-900">{peso(row.amount)}</td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-green-800">{row.points.toLocaleString('en-PH', { maximumFractionDigits: 2 })}</td>
                    <td className="px-4 py-3 text-gray-700">{formatDate(row.lastPurchase)}</td>
                    <td className="px-4 py-3 text-right">{removeButton(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={pages.page} totalPages={pages.totalPages} total={pages.total} pageSize={pages.pageSize} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} label="members" />
        </>
      )}

      {open && <MemberPurchasesModal member={open} params={{ ...periodRange(period), branch }} periodLabel={PERIODS.find((item) => item.id === period)?.label ?? ''} showBranch={showBranch} onChanged={onChanged} onClose={() => setOpen(null)} />}
    </div>
  );
}

// One member's purchases in the period, newest first, each with its points.
function MemberPurchasesModal({ member, params, periodLabel, showBranch, onChanged, onClose }: {
  onChanged: () => void; member: MemberRow; params: PointsParams; periodLabel: string; showBranch: boolean; onClose: () => void;
}) {
  const [purchases, setPurchases] = useState<KadiwaMemberPointsPurchase[] | null>(null);
  const [error, setError] = useState('');
  const { from, to, branch } = params;

  useEffect(() => {
    let active = true;
    fetchKadiwaMemberPointsDetail(member.memberId, { from, to, branch })
      .then((data) => { if (active) setPurchases(data.purchases); })
      .catch((loadError: Error) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [member.memberId, from, to, branch]);

  const remove = async (row: KadiwaMemberPointsPurchase) => {
    if (!(await removePoints(member, { from, to, branch }, `Delete the ${pointsText(row.points)} of ${member.name} from sale ${row.saleId} (${formatDate(row.saleDate)}, ${peso(row.amount)})? The sale itself stays. This cannot be undone.`, row.saleId))) return;
    const left = (purchases ?? []).filter((other) => other.saleId !== row.saleId);
    setPurchases(left);
    onChanged();
    if (!left.length) onClose();
  };
  const amount = purchases ? Math.round(purchases.reduce((sum, row) => sum + row.amount, 0) * 100) / 100 : member.amount;
  const points = purchases ? Math.round(amount) / 100 : member.points;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="acf-modal fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-2 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="member-points-title">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <div className="rounded-xl bg-green-50 p-2.5 ring-1 ring-green-100"><UserRound className="h-5 w-5 text-green-700" /></div>
            <div className="min-w-0">
              <h2 id="member-points-title" className="truncate text-lg font-bold text-gray-900">{member.name}</h2>
              <p className="text-sm text-gray-600">{member.memberNumber} · {periodLabel}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2 px-4 pt-4 sm:px-6">
          <div className="rounded-xl bg-gray-50 p-3"><p className="text-xs text-gray-600">Total bought</p><p className="text-lg font-bold tabular-nums text-gray-900">{peso(amount)}</p></div>
          <div className="rounded-xl bg-green-50 p-3"><p className="text-xs text-green-800">Kadiwa points</p><p className="text-lg font-bold tabular-nums text-green-800">{points.toLocaleString('en-PH', { maximumFractionDigits: 2 })}</p></div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : !purchases ? <p className="text-sm text-gray-500">Loading the purchases…</p> : (
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 text-sm">
              {purchases.map((row) => (
                <li key={row.saleId} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-gray-900">{formatDate(row.saleDate)}</span>
                    <span className="block truncate text-xs text-gray-500">{row.saleId}{showBranch && row.branchName ? ` · ${row.branchName}` : ''} · {row.seller}</span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block font-medium text-gray-900">{peso(row.amount)}</span>
                    <span className="block text-xs text-green-700">{pointsText(row.points)}</span>
                  </span>
                  <button type="button" onClick={() => void remove(row)} className="shrink-0 rounded-lg p-2 text-red-600 hover:bg-red-50" aria-label={`Delete the points from sale ${row.saleId}`} title="Delete"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
