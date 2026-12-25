import { useCallback, useEffect, useState, type ComponentType, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, CircleDollarSign, Landmark, Pencil, PhilippinePeso, PiggyBank, Plus, ShieldCheck, Store, Trash2, Tractor, Truck, Wallet, X } from 'lucide-react';
import { toast } from 'sonner';
import type { AdminDashboardData } from '../../../app/services/authApi';
import {
  addOtherIncomeSource, deleteOtherIncome, fetchOtherIncome, fetchOtherIncomeSources, OTHER_INCOME_SOURCES, recordOtherIncome, removeOtherIncomeSource,
  type OtherIncomeEntry, type OtherIncomeSource,
} from '../../../app/services/otherIncomeApi';
import { confirmAction } from '../../../app/components/common/ConfirmDialog';
import { apiPut, errorMessage } from '../../../lib/api';
import { useLiveRefresh } from '../../../lib/liveUpdates';
import { dateOnlyToday, formatDate, formatDateTime } from '../../../utils/dateTime';
import { fetchLedgerIncome, type LedgerIncome } from '../../../cash-ledger/api';

type Stats = AdminDashboardData['stats'];
type Icon = ComponentType<{ className?: string }>;

const peso = (value: number | null | undefined) => `₱${Number(value ?? 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Shorter names for the statutory funds (Overall Income).
const FUND_NAMES: Record<string, string> = { reserve: 'Reserve Fund', education: 'Education & Training', community: 'Community Development', optional: 'Optional Fund' };

// What each part of the capital is, and where it is kept.
const CAPITAL_PARTS: Record<string, { text: string; href?: string; module?: string; icon: Icon }> = {
  shareCapital: { text: 'Share capital the members added in the operation year only. Earlier years are not counted here (see the Share Capital card).', href: '/admin/savings', module: 'Savings & Share Capital', icon: Landmark },
  savings: { text: 'Members\' savings: deposits less withdrawals.', href: '/admin/savings', module: 'Savings & Share Capital', icon: PiggyBank },
  loans: { text: 'Loan payments collected less the loans released: below zero while money lent out is still to be collected.', href: '/admin/loans', module: 'Loans & Payments', icon: PhilippinePeso },
  machinery: { text: 'Total sales of harvest bags (Bag Sales). Expenses are not taken off.', href: '/admin/machinery', module: 'Machinery Operations', icon: Tractor },
  kadiwa: { text: 'Net sales: sales less the expenses entered with each sale.', href: '/admin/kadiwa', module: 'Kadiwa Store', icon: Store },
  trucking: { text: "The trucking record's net income: the maintenance and coop shares of every trip (saved records only).", href: '/trucking', module: 'Trucking', icon: Truck },
  kadiwaCapital: { text: 'The capital (puhunan) given to the Kadiwa store branches: out of the cooperative until the store returns it (Store Capital > Return capital).', href: '/admin/kadiwa', module: 'Kadiwa Store', icon: Store },
};

// Where the net income comes from.
const INCOME_SOURCES: Array<{ key: 'kadiwa' | 'machinery' | 'trucking' | 'loans'; title: string; text: string; href: string; module: string; icon: Icon }> = [
  { key: 'kadiwa', title: 'Kadiwa Store income', text: 'Net sales: sales less the expenses entered with each sale.', href: '/admin/kadiwa', module: 'Kadiwa Store', icon: Store },
  { key: 'machinery', title: 'Machinery income', text: 'Rental fees of rentals that have started, service fees collected, harvest bags sold and other income, less machinery expenses.', href: '/admin/machinery', module: 'Machinery Operations', icon: Tractor },
  { key: 'trucking', title: 'Trucking income', text: 'The NET INCOME of the trucking record (maintenance + coop share of each trip), as last saved under Trucking.', href: '/trucking', module: 'Trucking', icon: Truck },
  { key: 'loans', title: 'Loan income', text: 'Interest and late penalties collected from loan payments. Principal repaid is not income.', href: '/admin/loans', module: 'Loans & Payments', icon: PhilippinePeso },
];

/** A window over the dashboard: Escape or a click outside closes it. */
function Window({ id, title, subtitle, onClose, children, footer, wide = false }: {
  id: string; title: string; subtitle: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="acf-modal fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby={id} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`flex max-h-[92vh] w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} flex-col overflow-hidden rounded-2xl bg-white shadow-2xl`}>
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
          <div>
            <h2 id={id} className="text-xl font-bold text-gray-900">{title}</h2>
            <p className="mt-0.5 text-sm text-gray-600">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label={`Close ${title}`}><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
        {footer}
      </div>
    </div>
  );
}

/** One line of a breakdown: icon, title and amount, what it is, and a link to its module. */
function PartRow({ icon: PartIcon, title, amount, text, href, module, children }: {
  icon: Icon; title: string; amount: number; text: string; href?: string; module?: string; children?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 px-5 py-4">
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-green-50 text-green-700 ring-1 ring-green-100"><PartIcon className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-semibold text-gray-900">{title}</p>
          <p className={`shrink-0 text-lg font-bold tabular-nums ${amount < 0 ? 'text-red-600' : 'text-gray-900'}`}>{peso(amount)}</p>
        </div>
        <p className="mt-0.5 text-xs text-gray-500">{text}</p>
        {href && <Link to={href} className="mt-1 inline-flex items-center gap-0.5 text-xs font-semibold text-green-700 hover:underline">Open {module}<ChevronRight className="h-3.5 w-3.5" /></Link>}
        {children}
      </div>
    </li>
  );
}

/** Others: membership fees, absence fines and transfer fees, and other income the office records. */
// In the Net Income of Operation the operation year's others; in the Capital (all time) `capital` gives them.
function OthersRow({ stats, onRecord, capital }: { stats: Stats; onRecord: () => void; capital?: { total: number } }) {
  const others = (capital ? stats.capitalOthersBreakdown : stats.othersBreakdown) ?? { membershipFees: 0, duesFines: 0, recorded: 0 };
  const total = capital ? capital.total : stats.netIncomeBreakdown.others ?? others.membershipFees + others.duesFines + others.recorded;
  return (
    <PartRow icon={Wallet} title="Others" amount={total} text="Other money that came into the cooperative:">
      <dl className="mt-1.5 space-y-0.5 rounded-lg bg-gray-50 p-2 text-xs text-gray-700">
        <div className="flex justify-between gap-3"><dt>Membership fees (members&apos; forms)</dt><dd className="tabular-nums">{peso(others.membershipFees)}</dd></div>
        <div className="flex justify-between gap-3"><dt><Link to="/admin/dues" className="hover:underline">Absence fines and transfer fees collected (Dues)</Link></dt><dd className="tabular-nums">{peso(others.duesFines)}</dd></div>
        <div className="flex justify-between gap-3"><dt>Other income recorded by the office</dt><dd className="tabular-nums">{peso(others.recorded)}</dd></div>
      </dl>
      <button type="button" onClick={onRecord} className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-green-600 px-3 text-xs font-semibold text-green-700 hover:bg-green-50">
        <Plus className="h-3.5 w-3.5" />Record other income (donations, grants, interest…)
      </button>
    </PartRow>
  );
}

/** PCIC Income: one amount the office types in (crop insurance received); "Set amount" changes it. */
function PcicRow({ stats, amount, onChanged }: { stats: Stats; amount: number; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const valid = /^\d+(\.\d{1,2})?$/.test(value.trim());
  const updated = stats.pcicIncome?.updatedAt ? `Last set ${formatDateTime(stats.pcicIncome.updatedAt)}${stats.pcicIncome.updatedBy ? ` by ${stats.pcicIncome.updatedBy}` : ''}.` : 'Not entered yet.';

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    try {
      await apiPut('/api/pcic-income', { amount: value.trim() });
      toast.success('PCIC income saved', { description: peso(Number(value)) });
      setEditing(false);
      onChanged();
    } catch (error) {
      toast.error('Unable to save the PCIC income', { description: errorMessage(error, 'Please try again.') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <PartRow icon={ShieldCheck} title="PCIC Income" amount={amount} text={`Money received from the Philippine Crop Insurance Corporation (PCIC), as entered by the office. ${updated}`}>
      {editing ? (
        <form onSubmit={save} className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-gray-700">Amount (₱)
            <input autoFocus inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} placeholder="0.00" aria-invalid={(value !== '' && !valid) || undefined} className="mt-1 block h-9 w-40 rounded-lg border border-gray-300 px-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-200" />
          </label>
          <button type="submit" disabled={!valid || saving} className="inline-flex h-9 items-center rounded-lg bg-green-600 px-3 text-xs font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
          <button type="button" onClick={() => setEditing(false)} disabled={saving} className="inline-flex h-9 items-center rounded-lg border border-gray-300 px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50">Cancel</button>
        </form>
      ) : (
        <button type="button" onClick={() => { setValue(amount ? amount.toFixed(2) : ''); setEditing(true); }} className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-green-600 px-3 text-xs font-semibold text-green-700 hover:bg-green-50">
          <Pencil className="h-3.5 w-3.5" />{amount ? 'Change amount' : 'Enter amount'}
        </button>
      )}
    </PartRow>
  );
}

function TotalBar({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t-2 border-gray-200 bg-gray-50 px-5 py-4">
      <p className="font-bold text-gray-900">{label}</p>
      <p className={`text-2xl font-bold tabular-nums ${amount < 0 ? 'text-red-600' : 'text-green-800'}`}>{peso(amount)}</p>
    </div>
  );
}

/** Where the cooperative's money is: share capital, savings, loans, machinery, Kadiwa Store, trucking, PCIC income and others. */
export function CapitalBreakdownModal({ stats, onClose, onRecordOther, onChanged }: { stats: Stats; onClose: () => void; onRecordOther: () => void; onChanged: () => void }) {
  const parts = stats.capital?.parts ?? [];
  return (
    <Window id="capital-title" title="Capital" subtitle={`The cash the cooperative holds, all records to date (share capital: ${stats.year ?? 'this year'} only)`} onClose={onClose} footer={<TotalBar label="Total Capital" amount={stats.capital?.total ?? 0} />}>
      <ul className="divide-y divide-gray-100">
        {parts.map((part) => part.key === 'others'
          ? <OthersRow key={part.key} stats={stats} onRecord={onRecordOther} capital={{ total: part.amount }} />
          : part.key === 'pcic' ? <PcicRow key={part.key} stats={stats} amount={part.amount} onChanged={onChanged} />
          : <PartRow key={part.key} icon={CAPITAL_PARTS[part.key]?.icon ?? CircleDollarSign} title={part.label} amount={part.amount} text={CAPITAL_PARTS[part.key]?.text ?? ''} href={CAPITAL_PARTS[part.key]?.href} module={CAPITAL_PARTS[part.key]?.module} />)}
      </ul>
    </Window>
  );
}

/** Where the net income of operation comes from: the cooperative's modules. */
export function NetIncomeBreakdownModal({ stats, onClose, onRecordOther }: { stats: Stats; onClose: () => void; onRecordOther: () => void }) {
  return (
    <Window id="net-income-title" title="Net Income of Operation" subtitle={stats.year ? `The ${stats.year} records, by source (it starts again at zero each January 1)` : 'By source'} onClose={onClose}>
      <ul className="divide-y divide-gray-100">
        {INCOME_SOURCES.map((source) => (
          <PartRow key={source.key} icon={source.icon} title={source.title} amount={stats.netIncomeBreakdown[source.key] ?? 0} text={source.text} href={source.href} module={source.module} />
        ))}
        <OthersRow stats={stats} onRecord={onRecordOther} />
      </ul>
      <TotalBar label={`Total Net Income of Operation${stats.year ? ` ${stats.year}` : ''}`} amount={stats.netIncome} />
      <p className="px-5 pb-4 pt-3 text-xs text-gray-500">The statutory funds, dividends and patronage refunds are taken from the Cash Ledger (receipts minus disbursements), not from this figure.</p>
    </Window>
  );
}

/** A list of Cash Ledger categories with their totals for the year. */
function CategoryList({ title, rows, total, empty }: { title: string; rows: Array<{ name: string; amount: number }>; total: number; empty: string }) {
  return (
    <section className="px-5 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
        <p className="font-bold tabular-nums text-gray-900">{peso(total)}</p>
      </div>
      {rows.length === 0 ? <p className="mt-2 text-sm text-gray-500">{empty}</p> : (
        <dl className="mt-2 space-y-1 text-sm">
          {rows.map((row) => (
            <div key={row.name} className="flex justify-between gap-3"><dt className="min-w-0 truncate text-gray-700" title={row.name}>{row.name}</dt><dd className="shrink-0 tabular-nums text-gray-900">{peso(row.amount)}</dd></div>
          ))}
        </dl>
      )}
    </section>
  );
}

/**
 * The ending balance from the Cash Ledger for a year: the beginning balance, receipts
 * and disbursements by category, and how receipts minus disbursements (without the
 * beginning balance) is set aside and shared out in Patronage & Dividends.
 */
export function OverallIncomeModal({ initialYear, onClose }: { initialYear?: number; onClose: () => void }) {
  const [year, setYear] = useState<number | undefined>(initialYear);
  const [data, setData] = useState<LedgerIncome | null>(null);
  const [loadError, setLoadError] = useState('');
  const [changes, setChanges] = useState(0);
  useLiveRefresh(['cash_ledger'], () => setChanges((count) => count + 1));

  useEffect(() => {
    let current = true;
    setLoadError('');
    fetchLedgerIncome(year)
      .then((result) => { if (current) setData(result); })
      .catch((error) => { if (current) setLoadError(errorMessage(error, 'Unable to load the Cash Ledger.')); });
    return () => { current = false; };
  }, [year, changes]);

  const shown = data && (year === undefined || data.year === year) ? data : null;
  const years = data ? [...new Set([...(data.years ?? []), data.year])].sort((a, b) => b - a) : [];

  return (
    <Window id="overall-income-title" title="Ending Balance" subtitle="From the Cash Ledger: beginning balance plus receipts minus disbursements" onClose={onClose} wide
      footer={shown?.exists ? <TotalBar label={`Ending Balance ${shown.year}`} amount={(Math.round((shown.beginning ?? 0) * 100) + Math.round(shown.net * 100)) / 100} /> : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-5 py-3">
        <label className="text-sm font-medium text-gray-700">
          Year
          <select value={year ?? data?.year ?? ''} onChange={(event) => setYear(Number(event.target.value))} disabled={!data} className="ml-2 rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
            {years.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <Link to="/cash-ledger" className="inline-flex items-center gap-0.5 text-sm font-semibold text-green-700 hover:underline">Open Cash Ledger<ChevronRight className="h-4 w-4" /></Link>
      </div>
      {loadError ? <p className="px-5 py-4 text-sm text-red-700" role="alert">{loadError}</p>
        : !shown ? <p className="px-5 py-4 text-sm text-gray-500">Loading…</p>
          : !shown.exists ? (
            <p className="px-5 py-4 text-sm text-gray-600">The Cash Ledger has no year {shown.year} yet, so there is no ending balance for it. Add the year in the Cash Ledger under Settings.</p>
          ) : (
            <>
              <div className="divide-y divide-gray-100">
                {shown.beginning !== undefined && (
                  <div className="flex justify-between gap-3 px-5 py-3 text-sm font-semibold text-gray-900"><span>Beginning balance {shown.year}</span><span className="tabular-nums">{peso(shown.beginning)}</span></div>
                )}
                <CategoryList title="Receipts (income)" rows={shown.income} total={shown.receipts} empty="No receipts entered yet." />
                <CategoryList title="Disbursements (expenses)" rows={shown.expenses} total={shown.disbursements} empty="No disbursements entered yet." />
              </div>
              <section className="border-t border-gray-200 px-5 py-4">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">How it is set aside and shared out</h3>
                <dl className="mt-2 space-y-1 text-sm">
                  <div className="mb-1 flex justify-between gap-3 border-b border-gray-200 pb-2 font-semibold text-gray-900"><dt>Receipts minus disbursements</dt><dd className="tabular-nums">{peso(shown.net)}</dd></div>
                  {shown.statutoryFunds.map((fund) => (
                    <div key={fund.key} className="flex justify-between gap-3"><dt className="text-gray-700">{FUND_NAMES[fund.key] ?? fund.label} ({fund.percent}%)</dt><dd className="tabular-nums text-gray-900">{peso(fund.amount)}</dd></div>
                  ))}
                  {shown.shares.map((share, index) => (
                    <div key={share.key} className={`flex justify-between gap-3 font-semibold text-green-800 ${index === 0 ? 'mt-1 border-t border-gray-200 pt-2' : ''}`}><dt>{share.label} ({share.percent}%)</dt><dd className="tabular-nums">{peso(share.amount)}</dd></div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-gray-500">
                  {shown.net <= 0 ? 'Disbursements are not below receipts, so nothing is set aside or shared out. ' : ''}
                  The beginning balance is not shared out. Statutory funds are set aside first; the dividends and patronage refund pools are what <Link to="/patronage-dividends" className="font-semibold text-green-700 hover:underline">Patronage &amp; Dividends</Link> shares out to the members.
                  {shown.isClosed ? '' : ` ${shown.year} is still open in the Cash Ledger, so these change as entries are added.`}
                </p>
              </section>
            </>
          )}
    </Window>
  );
}

const inputClass = 'mt-1 h-10 w-full rounded-lg border border-gray-300 px-3 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-200';

/** The other income the office records: the list, a form to add one, and deleting one recorded by mistake. */
export function OtherIncomeModal({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [entries, setEntries] = useState<OtherIncomeEntry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({ receivedOn: dateOnlyToday(), source: '', amount: '', reference: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);

  const load = useCallback(() => {
    fetchOtherIncome()
      .then((result) => { setEntries(result.entries); setTotal(result.total); setLoadError(''); })
      .catch((error) => setLoadError(errorMessage(error, 'Unable to load other income.')));
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(['other_income'], load);

  // The choices for the source, kept by the office. While they cannot be loaded, the first six are suggested and cannot be edited.
  const [sources, setSources] = useState<OtherIncomeSource[] | null>(null);
  const [sourcesError, setSourcesError] = useState('');
  const [editingSources, setEditingSources] = useState(false);
  const [newSource, setNewSource] = useState('');
  const [sourceBusy, setSourceBusy] = useState(false);
  const loadSources = useCallback(() => {
    fetchOtherIncomeSources()
      .then((rows) => { setSources(rows); setSourcesError(''); })
      .catch((error) => setSourcesError(errorMessage(error, 'Unable to load the choices.')));
  }, []);
  useEffect(() => { loadSources(); }, [loadSources]);
  useLiveRefresh(['other_income_sources'], loadSources);
  const sourceNames = sources ? sources.map((source) => source.name) : OTHER_INCOME_SOURCES;
  const isChoice = (name: string) => sourceNames.some((source) => source.toLowerCase() === name.trim().replace(/\s+/g, ' ').toLowerCase());

  const addSource = async (name: string) => {
    const cleaned = name.trim().replace(/\s+/g, ' ');
    if (!cleaned || sourceBusy || !sources) return;
    if (isChoice(cleaned)) { toast.error(`"${cleaned}" is already a choice`); return; }
    setSourceBusy(true);
    try {
      const added = await addOtherIncomeSource(cleaned);
      toast.success('Choice added', { description: added.name });
      setNewSource('');
      loadSources();
    } catch (error) {
      toast.error('Unable to add the choice', { description: errorMessage(error, 'Please try again.') });
    } finally {
      setSourceBusy(false);
    }
  };

  const removeSource = async (source: OtherIncomeSource) => {
    if (sourceBusy) return;
    setSourceBusy(true);
    try {
      await removeOtherIncomeSource(source.id);
      toast.success('Choice removed', { description: `${source.name}. Entries already recorded with it keep their source.` });
      loadSources();
    } catch (error) {
      toast.error('Unable to remove the choice', { description: errorMessage(error, 'Please try again.') });
    } finally {
      setSourceBusy(false);
    }
  };

  const amountValid = /^\d+(\.\d{1,2})?$/.test(form.amount.trim()) && Number(form.amount) > 0;
  const ready = Boolean(form.receivedOn) && form.source.trim() !== '' && amountValid;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    try {
      await recordOtherIncome({ receivedOn: form.receivedOn, source: form.source.trim(), amount: form.amount.trim(), reference: form.reference.trim() || undefined, notes: form.notes.trim() || undefined });
      toast.success('Other income recorded', { description: `${form.source.trim()}: ${peso(Number(form.amount))}` });
      setForm({ receivedOn: dateOnlyToday(), source: '', amount: '', reference: '', notes: '' });
      load();
      onChanged();
    } catch (error) {
      toast.error('Unable to record the other income', { description: errorMessage(error, 'Please try again.') });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (entry: OtherIncomeEntry) => {
    if (!(await confirmAction(`Delete ${entry.source} of ${peso(entry.amount)} (${formatDate(entry.receivedOn)})? Only delete an entry recorded by mistake; the audit log keeps it.`, { confirmLabel: 'Delete', danger: true }))) return;
    setDeleting(entry.id);
    try {
      await deleteOtherIncome(entry.id);
      toast.success('Other income deleted');
      load();
      onChanged();
    } catch (error) {
      toast.error('Unable to delete it', { description: errorMessage(error, 'Please try again.') });
    } finally {
      setDeleting(null);
    }
  };

  return (
    <Window id="other-income-title" title="Other Income" subtitle="Money from outside the cooperative's modules: donations, grants, bank interest, rent…" onClose={onClose} wide
      footer={<TotalBar label="Recorded other income" amount={total} />}>
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 border-b border-gray-200 px-5 py-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-gray-700">Date received *
          <input type="date" required max={dateOnlyToday()} value={form.receivedOn} onChange={(event) => setForm({ ...form, receivedOn: event.target.value })} className={inputClass} />
        </label>
        <label className="text-sm font-medium text-gray-700">Amount (₱) *
          <input inputMode="decimal" required value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} placeholder="0.00" aria-invalid={(form.amount !== '' && !amountValid) || undefined} className={inputClass} />
        </label>
        <div className="sm:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="other-income-source" className="text-sm font-medium text-gray-700">Source *</label>
            {sources && (
              <button type="button" onClick={() => setEditingSources(!editingSources)} aria-expanded={editingSources} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-green-700 hover:bg-green-50">
                <Pencil className="h-3.5 w-3.5" />{editingSources ? 'Done editing choices' : 'Edit choices'}
              </button>
            )}
          </div>
          <input id="other-income-source" list="other-income-sources" required maxLength={200} value={form.source} onChange={(event) => setForm({ ...form, source: event.target.value })} placeholder="e.g., Donation from the municipality" className={inputClass} />
          <datalist id="other-income-sources">{sourceNames.map((source) => <option key={source} value={source} />)}</datalist>
          {sources && form.source.trim() !== '' && !isChoice(form.source) && (
            <button type="button" onClick={() => void addSource(form.source)} disabled={sourceBusy} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-green-700 hover:underline disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" />Add "{form.source.trim().replace(/\s+/g, ' ')}" to the choices
            </button>
          )}
          {sourcesError && <p className="mt-1 text-xs text-gray-500">{sourcesError} The usual choices are suggested; any source may still be typed.</p>}
          {editingSources && sources && (
            <div className="mt-2 rounded-xl border border-gray-200 bg-gray-50 p-3">
              <p className="text-xs text-gray-600">The choices shown under Source. Removing one does not change the entries already recorded with it.</p>
              {sources.length === 0 ? <p className="mt-2 text-sm text-gray-500">No choices yet.</p> : (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {sources.map((source) => (
                    <li key={source.id} className="inline-flex items-center gap-1 rounded-full border border-gray-300 bg-white py-1 pl-3 pr-1 text-sm text-gray-800">
                      {source.name}
                      <button type="button" onClick={() => void removeSource(source)} disabled={sourceBusy} className="rounded-full p-1 text-gray-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50" aria-label={`Remove the choice ${source.name}`} title="Remove this choice">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex gap-2">
                <input aria-label="New choice" maxLength={200} value={newSource} onChange={(event) => setNewSource(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void addSource(newSource); } }}
                  placeholder="New choice, e.g., Sale of rice straw" className={`${inputClass.replace("mt-1 ", "")} bg-white`} />
                <button type="button" onClick={() => void addSource(newSource)} disabled={sourceBusy || newSource.trim() === ''} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-green-600 bg-white px-3 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-50">
                  <Plus className="h-4 w-4" />Add
                </button>
              </div>
            </div>
          )}
        </div>
        <label className="text-sm font-medium text-gray-700">Reference / OR No. <span className="font-normal text-gray-500">(optional)</span>
          <input maxLength={100} value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} className={inputClass} />
        </label>
        <label className="text-sm font-medium text-gray-700">Notes <span className="font-normal text-gray-500">(optional)</span>
          <input maxLength={1000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className={inputClass} />
        </label>
        <div className="flex items-end justify-end sm:col-span-2">
          <button type="submit" disabled={!ready || saving} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-green-600 px-4 text-sm font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50">
            <Plus className="h-4 w-4" />{saving ? 'Recording…' : 'Record other income'}
          </button>
        </div>
      </form>
      <div className="px-5 py-4">
        {loadError ? <p className="text-sm text-red-700">{loadError}</p>
          : entries === null ? <p className="text-sm text-gray-500">Loading…</p>
            : entries.length === 0 ? <p className="text-sm text-gray-500">No other income recorded yet.</p>
              : (
                <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
                  {entries.map((entry) => (
                    <li key={entry.id} className="flex items-start gap-3 p-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="truncate font-medium text-gray-900" title={entry.source}>{entry.source}</p>
                          <p className="shrink-0 font-semibold tabular-nums text-gray-900">{peso(entry.amount)}</p>
                        </div>
                        <p className="text-xs text-gray-500">
                          {formatDate(entry.receivedOn)}{entry.reference ? ` · Ref. ${entry.reference}` : ''}{entry.recordedBy ? ` · Recorded by ${entry.recordedBy}` : ''}
                        </p>
                        {entry.notes && <p className="mt-0.5 break-words text-xs text-gray-600">{entry.notes}</p>}
                      </div>
                      <button type="button" onClick={() => void remove(entry)} disabled={deleting === entry.id} className="rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-50" aria-label={`Delete ${entry.source}`} title="Recorded by mistake: delete it">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
      </div>
    </Window>
  );
}
