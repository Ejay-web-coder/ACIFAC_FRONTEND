import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowLeft, ChevronRight, HandCoins, LoaderCircle, PiggyBank, Search, Trash2, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { EmptyState, ListSkeleton, StatusBadge } from '../../app/components/common/UiKit';
import { confirmAction } from '../../app/components/common/ConfirmDialog';
import { Modal, inputClass, labelClass, peso, primaryButton, secondaryButton } from '../components/machinery/shared';
import { useLiveRefresh } from '../../lib/liveUpdates';
import { getOperationYear } from '../../lib/operationYear';
import { errorMessage } from '../../lib/api';
import { dateOnlyToday, formatDate } from '../../utils/dateTime';
import {
  deleteMemberDistribution, DISTRIBUTION_KINDS, DISTRIBUTION_LABELS, fetchDistributions, previewAmount, ratePercent, saveDistributionYear, saveMemberDistribution, searchDistributionMembers,
  type DistributionKind, type DistributionKindSummary, type DistributionMemberMatch, type DistributionYear,
} from '../../app/services/distributionsApi';

// Patronage & Dividends: search a member, pick Patronage refund or Dividends,
// type the total of all members and the member's total; the pool comes from
// the Cash Ledger (35% of the year's overall income, receipts minus disbursements, for each):
//   pool / total of all members = rate;  rate x member's total = the member's amount.
// The member sees their amounts on their dashboard.

const KIND_TEXT: Record<DistributionKind, { all: string; member: string; icon: typeof HandCoins; tone: string }> = {
  patronage: { all: 'Total patronage of all members', member: "This member's patronage", icon: HandCoins, tone: 'bg-teal-50 text-teal-800 ring-teal-100' },
  dividends: { all: 'Total dividends of all members', member: "This member's dividends total", icon: PiggyBank, tone: 'bg-purple-50 text-purple-800 ring-purple-100' },
};
const YEARS_SHOWN = 10;

interface PickedMember { memberId: number; name: string; memberNumber: string | null }

const moneyText = (value: number | null | undefined) => (value === null || value === undefined ? '' : String(value));
const parseAmount = (text: string) => (/^\d+(\.\d{1,2})?$/.test(text.trim()) ? Number(text.trim()) : null);

export function PatronageDividends() {
  const thisYear = Number(dateOnlyToday().slice(0, 4));
  // Opens on the operation year (Settings > Annual Book).
  const [year, setYear] = useState(() => getOperationYear());
  const [data, setData] = useState<DistributionYear | null>(null);
  const [loadError, setLoadError] = useState('');
  const [picked, setPicked] = useState<PickedMember | null>(null);
  const [kind, setKind] = useState<DistributionKind | null>(null);
  const [editingYear, setEditingYear] = useState<DistributionKind | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetchDistributions(year);
      setData(response);
      setLoadError('');
    } catch (error) {
      setLoadError(errorMessage(error, 'Unable to load patronage refunds and dividends.'));
    }
  }, [year]);
  useEffect(() => { setData(null); void load(); }, [load]);
  useLiveRefresh(['member_distributions', 'member_distribution_years', 'cash_ledger'], () => { void load(); });

  const pick = (member: PickedMember, chosen: DistributionKind | null = null) => { setPicked(member); setKind(chosen); };
  const close = () => { setPicked(null); setKind(null); };
  const pickedRow = picked && data ? data.members.find((row) => row.memberId === picked.memberId) ?? null : null;

  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-600">
        Search a member, choose <strong>Patronage refund</strong> or <strong>Dividends</strong>, then type the total of all members and the member's total.
        The pool comes from the Cash Ledger: {data?.kinds.patronage.percent ?? 35}% of the year's overall income (receipts minus disbursements) for each. Pool ÷ total of all members = rate; rate × the member's total = what the member gets. Members see theirs on their dashboard.
      </p>

      <MemberSearch onPick={(member) => pick(member)} />

      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm font-medium text-gray-700">
          Year
          <select value={year} onChange={(event) => setYear(Number(event.target.value))} className="ml-2 rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
            {Array.from({ length: YEARS_SHOWN }, (_, index) => thisYear - index).map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        {data && (
          <p className="text-sm text-gray-600">
            {data.ledger && !data.ledger.exists
              ? <>The <Link to="/cash-ledger" className="font-semibold text-green-700 hover:underline">Cash Ledger</Link> has no year {data.year}, so there is no income to share.</>
              : <>Overall income from the <Link to="/cash-ledger" className="font-semibold text-green-700 hover:underline">Cash Ledger</Link> {data.year}{data.yearComplete ? '' : ' so far'}{data.ledger ? <> ({peso(data.ledger.receipts)} receipts − {peso(data.ledger.disbursements)} disbursements)</> : null}: <strong className={`tabular-nums ${data.netIncome < 0 ? 'text-red-600' : 'text-gray-900'}`}>{peso(data.netIncome)}</strong></>}
          </p>
        )}
      </div>

      {loadError && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">{loadError}</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {DISTRIBUTION_KINDS.map((option) => <PoolCard key={option} kind={option} summary={data?.kinds[option] ?? null} onEditTotal={() => setEditingYear(option)} />)}
      </div>

      <section className="rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]" aria-labelledby="distribution-members-title">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          <h2 id="distribution-members-title" className="font-bold text-gray-900">Members with patronage refund or dividends in {year}</h2>
          {data && <span className="text-sm text-gray-500">{data.members.length} {data.members.length === 1 ? 'member' : 'members'}</span>}
        </header>
        {!data && !loadError ? <div className="p-4"><ListSkeleton rows={3} /></div>
          : !data?.members.length ? <EmptyState icon={Users} compact title="None entered yet" message={`Search a member above to enter their patronage refund or dividends for ${year}.`} />
            : (
              <ul className="divide-y divide-gray-100">
                {data.members.map((row) => (
                  <li key={row.memberId}>
                    <button type="button" onClick={() => pick({ memberId: row.memberId, name: row.name, memberNumber: row.memberNumber })}
                      className="flex w-full flex-col gap-2 px-4 py-3 text-left hover:bg-gray-50 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-gray-900">{row.name}</p>
                        <p className="text-xs text-gray-500">{row.memberNumber || `ID ${row.memberId}`}{row.status !== 'active' && <> · <StatusBadge status={row.status} /></>}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:w-[26rem]">
                        {DISTRIBUTION_KINDS.map((option) => {
                          const figures = row[option];
                          return (
                            <div key={option} className="min-w-0">
                              <p className="text-xs text-gray-500">{DISTRIBUTION_LABELS[option]}</p>
                              {figures ? <>
                                <p className="font-bold tabular-nums text-gray-900">{peso(figures.amount)}</p>
                                <p className="truncate text-xs text-gray-500">{ratePercent(figures.rate)} × {peso(figures.memberTotal)}</p>
                              </> : <p className="text-sm text-gray-400">Not entered</p>}
                            </div>
                          );
                        })}
                      </div>
                      <ChevronRight className="hidden h-4 w-4 shrink-0 text-gray-400 sm:block" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
      </section>

      {picked && !kind && (
        <Modal title={picked.name} description={`${picked.memberNumber || `ID ${picked.memberId}`} · ${year}: which one do you want to enter?`} onClose={close}>
          <div className="grid gap-3 sm:grid-cols-2">
            {DISTRIBUTION_KINDS.map((option) => {
              const { icon: Icon, tone } = KIND_TEXT[option];
              const figures = pickedRow?.[option] ?? null;
              return (
                <button key={option} type="button" onClick={() => setKind(option)} disabled={!data}
                  className="flex flex-col items-start gap-2 rounded-2xl border border-gray-200 p-4 text-left hover:border-green-300 hover:bg-green-50/40 disabled:opacity-60">
                  <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ring-1 ${tone}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
                  <span className="font-bold text-gray-900">{DISTRIBUTION_LABELS[option]}</span>
                  <span className="text-sm text-gray-600">{figures ? <>Entered: <strong className="tabular-nums text-gray-900">{peso(figures.amount)}</strong></> : 'Not entered yet'}</span>
                </button>
              );
            })}
          </div>
        </Modal>
      )}

      {picked && kind && data && (
        <DistributionForm key={`${picked.memberId}-${kind}-${year}`} kind={kind} year={year} member={picked} summary={data.kinds[kind]} data={data}
          existing={pickedRow?.[kind] ?? null} onBack={() => setKind(null)} onClose={close} onSaved={() => { close(); void load(); }} />
      )}

      {editingYear && data?.kinds[editingYear].saved && (
        <YearTotalForm kind={editingYear} year={year} summary={data.kinds[editingYear]} onClose={() => setEditingYear(null)} onSaved={() => { setEditingYear(null); void load(); }} />
      )}
    </div>
  );
}

function PoolCard({ kind, summary, onEditTotal }: { kind: DistributionKind; summary: DistributionKindSummary | null; onEditTotal: () => void }) {
  const { icon: Icon, tone, all } = KIND_TEXT[kind];
  const saved = summary?.saved ?? null;
  const poolChanged = Boolean(saved && summary && saved.pool !== summary.systemPool);
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-2.5">
        <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ${tone}`}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
        <h2 className="font-bold text-gray-900">{DISTRIBUTION_LABELS[kind]}</h2>
      </div>
      {!summary ? <div className="acf-skeleton mt-3 h-16" aria-hidden="true" /> : (
        <dl className="mt-3 space-y-1.5 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-gray-600">Pool from the Cash Ledger ({summary.percent}% of overall income)</dt><dd className="font-bold tabular-nums text-gray-900">{peso(summary.systemPool)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-gray-600">{all}</dt><dd className="tabular-nums text-gray-900">{saved ? peso(saved.allMembersTotal) : '-'}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-gray-600">Rate (pool ÷ total of all members)</dt><dd className="tabular-nums text-gray-900">{saved ? ratePercent(saved.rate) : '-'}</dd></div>
          <div className="flex justify-between gap-3 border-t border-gray-100 pt-1.5"><dt className="text-gray-600">Given to {summary.members} {summary.members === 1 ? 'member' : 'members'}</dt><dd className="font-semibold tabular-nums text-gray-900">{peso(summary.totalAmount)}</dd></div>
        </dl>
      )}
      {poolChanged && saved && summary && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 p-2.5 text-xs text-amber-900 ring-1 ring-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>The amounts use the pool at the last save, {peso(saved.pool)}. The Cash Ledger's pool is now {peso(summary.systemPool)}: save a member or the total of all members to use it.</span>
        </p>
      )}
      {saved && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-gray-500">Last saved {formatDate(saved.updatedAt)}{saved.updatedBy ? ` by ${saved.updatedBy}` : ''}</p>
          <button type="button" onClick={onEditTotal} className="text-sm font-semibold text-green-800 hover:underline">Change total of all members</button>
        </div>
      )}
    </section>
  );
}

function MemberSearch({ onPick }: { onPick: (member: PickedMember) => void }) {
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState<DistributionMemberMatch[] | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const text = search.trim();
    if (!text) { setMatches(null); return undefined; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchDistributionMembers(text)
        .then((rows) => { if (!cancelled) setMatches(rows); })
        .catch((error) => { if (!cancelled) { setMatches([]); toast.error(errorMessage(error, 'Unable to search members.')); } })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [search]);

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-[var(--shadow-card)]" aria-labelledby="distribution-search-title">
      <h2 id="distribution-search-title" className="font-bold text-gray-900">Find a member</h2>
      <div className="relative mt-2">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or member ID" aria-label="Search members"
          className="w-full rounded-xl border border-gray-300 py-2 pl-9 pr-9 focus:outline-none focus:ring-2 focus:ring-green-600" />
        {searching && <LoaderCircle className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" aria-label="Searching" />}
      </div>
      {matches && (
        matches.length ? (
          <ul className="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-200">
            {matches.map((match) => (
              <li key={match.id}>
                <button type="button" onClick={() => { onPick({ memberId: match.id, name: match.full_name, memberNumber: match.member_number }); setSearch(''); }}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-green-50/60">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-gray-900">{match.full_name}</p>
                    <p className="text-xs text-gray-500">{match.member_number || `ID ${match.id}`}</p>
                  </div>
                  {match.status !== 'active' && <StatusBadge status={match.status} />}
                  <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : !searching && <p className="mt-2 text-sm text-gray-500">No member matches "{search.trim()}".</p>
      )}
    </section>
  );
}

// The sum with the figures typed in, as the server will work it out.
function Calculation({ pool, all, member }: { pool: number; all: number | null; member: number | null }) {
  const hasAll = all !== null && all > 0;
  const { rate, amount } = hasAll ? previewAmount(pool, all, member ?? 0) : { rate: 0, amount: 0 };
  return (
    <div className="rounded-xl border border-green-100 bg-green-50/60 px-3 py-2.5 font-mono text-[13px] leading-relaxed text-green-950" aria-live="polite">
      <p className="break-words">{peso(pool)} ÷ {hasAll ? peso(all) : '…'} = {hasAll ? ratePercent(rate) : '…'}</p>
      <p className="break-words">{hasAll ? ratePercent(rate) : '…'} × {member !== null ? peso(member) : '…'} = <strong>{hasAll && member !== null ? peso(amount) : '…'}</strong></p>
    </div>
  );
}

function DistributionForm({ kind, year, member, summary, data, existing, onBack, onClose, onSaved }: {
  kind: DistributionKind;
  year: number;
  member: PickedMember;
  summary: DistributionKindSummary;
  data: DistributionYear;
  existing: { memberTotal: number; amount: number } | null;
  onBack: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const text = KIND_TEXT[kind];
  const [allText, setAllText] = useState(moneyText(summary.saved?.allMembersTotal));
  const [memberText, setMemberText] = useState(moneyText(existing?.memberTotal));
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState('');
  const all = parseAmount(allText);
  const own = parseAmount(memberText);
  const othersAffected = summary.saved && all !== null && all !== summary.saved.allMembersTotal ? summary.members - (existing ? 1 : 0) : 0;
  const problem = useMemo(() => {
    if (all === null || all <= 0) return allText.trim() ? 'The total of all members must be an amount more than 0, with at most 2 decimals.' : '';
    if (own === null) return memberText.trim() ? "The member's total must be an amount of 0 or more, with at most 2 decimals." : '';
    if (own > all) return "This member's total cannot be more than the total of all members.";
    return '';
  }, [all, own, allText, memberText]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (problem || all === null || own === null) { setError(problem || 'Fill in both totals.'); return; }
    setBusy('save');
    setError('');
    try {
      const response = await saveMemberDistribution(kind, year, member.memberId, { allMembersTotal: allText.trim(), memberTotal: memberText.trim() });
      toast.success(`${DISTRIBUTION_LABELS[kind]} of ${member.name} saved: ${peso(response.data.amount)}.`);
      onSaved();
    } catch (reason) {
      setError(errorMessage(reason, 'Unable to save.'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!(await confirmAction(`Delete the ${DISTRIBUTION_LABELS[kind].toLowerCase()} ${year} of ${member.name}? The member will no longer see it on their dashboard.`, { confirmLabel: 'Delete', danger: true }))) return;
    setBusy('delete');
    try {
      await deleteMemberDistribution(kind, year, member.memberId);
      toast.success(`${DISTRIBUTION_LABELS[kind]} of ${member.name} deleted.`);
      onSaved();
    } catch (reason) {
      setError(errorMessage(reason, 'Unable to delete.'));
      setBusy(null);
    }
  };

  return (
    <Modal title={`${DISTRIBUTION_LABELS[kind]} ${year}`} description={`${member.name} · ${member.memberNumber || `ID ${member.memberId}`}`} onClose={onClose}
      footer={<>
        {existing && <button type="button" onClick={() => { void remove(); }} disabled={busy !== null} className={`${secondaryButton} mr-auto text-red-700 hover:bg-red-50`}>{busy === 'delete' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}Delete</button>}
        <button type="button" onClick={onBack} disabled={busy !== null} className={secondaryButton}><ArrowLeft className="h-4 w-4" />Back</button>
        <button type="submit" form="distribution-form" disabled={busy !== null || Boolean(problem) || all === null || own === null} className={primaryButton}>{busy === 'save' && <LoaderCircle className="h-4 w-4 animate-spin" />}Save</button>
      </>}>
      <form id="distribution-form" onSubmit={(event) => { void submit(event); }} className="space-y-4">
        <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm">
          <p className="text-gray-600">{DISTRIBUTION_LABELS[kind]} pool from the Cash Ledger: {summary.percent}% of the overall income for {year}{data.yearComplete ? '' : ' so far'}</p>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-gray-900">{peso(summary.systemPool)}</p>
          {summary.systemPool <= 0 && <p className="mt-1 text-xs text-amber-800">There is no overall income for {year} in the Cash Ledger yet (receipts minus disbursements), so every member's amount is ₱0.00.</p>}
        </div>
        <label className={labelClass}>
          {text.all}
          <input inputMode="decimal" value={allText} onChange={(event) => setAllText(event.target.value)} className={`${inputClass} tabular-nums`} placeholder="0.00" autoFocus={!allText} required />
          <span className="mt-1 block text-xs font-normal text-gray-500">
            The same for every member in {year}.{othersAffected > 0 ? ` Changing it changes the amount of the ${othersAffected} other ${othersAffected === 1 ? 'member' : 'members'} too.` : ''}
          </span>
        </label>
        <label className={labelClass}>
          {text.member}
          <input inputMode="decimal" value={memberText} onChange={(event) => setMemberText(event.target.value)} className={`${inputClass} tabular-nums`} placeholder="0.00" autoFocus={Boolean(allText)} required />
        </label>
        <Calculation pool={summary.systemPool} all={all} member={own} />
        {existing && <p className="text-xs text-gray-500">Saved now: {peso(existing.amount)} from a member's total of {peso(existing.memberTotal)}.</p>}
        {(error || problem) && <p className="text-sm text-red-600" role="alert">{error || problem}</p>}
      </form>
    </Modal>
  );
}

function YearTotalForm({ kind, year, summary, onClose, onSaved }: {
  kind: DistributionKind;
  year: number;
  summary: DistributionKindSummary;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [allText, setAllText] = useState(moneyText(summary.saved?.allMembersTotal));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = parseAmount(allText);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (all === null || all <= 0) { setError('Enter an amount more than 0, with at most 2 decimals.'); return; }
    setBusy(true);
    setError('');
    try {
      await saveDistributionYear(kind, year, allText.trim());
      toast.success(`${DISTRIBUTION_LABELS[kind]} ${year} updated.`);
      onSaved();
    } catch (reason) {
      setError(errorMessage(reason, 'Unable to save.'));
      setBusy(false);
    }
  };

  return (
    <Modal title={`${DISTRIBUTION_LABELS[kind]} ${year}: total of all members`} description={`The amounts of all ${summary.members} ${summary.members === 1 ? 'member' : 'members'} are worked out again with it and the Cash Ledger's pool now.`} onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={secondaryButton}>Cancel</button>
        <button type="submit" form="distribution-year-form" disabled={busy || all === null || all <= 0} className={primaryButton}>{busy && <LoaderCircle className="h-4 w-4 animate-spin" />}Save</button>
      </>}>
      <form id="distribution-year-form" onSubmit={(event) => { void submit(event); }} className="space-y-4">
        <p className="text-sm text-gray-600">Pool from the Cash Ledger: <strong className="tabular-nums text-gray-900">{peso(summary.systemPool)}</strong></p>
        <label className={labelClass}>
          {KIND_TEXT[kind].all}
          <input inputMode="decimal" value={allText} onChange={(event) => setAllText(event.target.value)} className={`${inputClass} tabular-nums`} autoFocus required />
        </label>
        {all !== null && all > 0 && <p className="text-sm text-gray-700">Rate: <strong className="tabular-nums">{peso(summary.systemPool)} ÷ {peso(all)} = {ratePercent(summary.systemPool / all)}</strong></p>}
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
