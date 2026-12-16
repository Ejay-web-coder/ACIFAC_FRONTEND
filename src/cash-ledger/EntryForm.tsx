// New Entry (and Edit): a receipt or a disbursement with its amount lines. The
// total and the balance before and after the entry are worked out as it is typed.
// Enter moves to the next field (on the last amount it adds a line; in an empty
// new line it goes on to Remarks), Ctrl+Enter saves and starts the next entry.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, History, Lock, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '../lib/api';
import { dateOnlyToday } from '../utils/dateTime';
import { createEntry, fetchEntry, fetchLastEntryOf, saveEntry, type EntryType, type LedgerEntry } from './api';
import { useCashLedger } from './CashLedgerContext';
import { balanceBeforePosition, categoryTypeFor, nextNumber } from './calc';
import { centsToText, formatAmount, parseCents } from './money';
import { AmountInput, CategoryPicker, inputClass, labelClass, primaryButton, secondaryButton, smallButton } from './ui';

const TYPE_KEY = 'acifac.cashLedger.lastType';
const PARTICULARS_LIST = 'cash-ledger-particulars';

interface Line { key: number; categoryId: number | null; amount: string }
let lineKeys = 0;
const newLine = (categoryId: number | null = null, amount = ''): Line => ({ key: ++lineKeys, categoryId, amount });

function lastType(): EntryType {
  try { return window.localStorage.getItem(TYPE_KEY) === 'disbursement' ? 'disbursement' : 'receipt'; } catch { return 'receipt'; }
}

export function EntryForm() {
  const { entryId } = useParams();
  const editId = entryId ? Number(entryId) : null;
  const { entries, year, loading, selectYear, refresh } = useCashLedger();
  const [missing, setMissing] = useState(false);
  const entry = editId ? entries.find((item) => item.id === editId) ?? null : null;

  // Editing an entry of another year: that year is opened first; one added meanwhile: the year is reloaded.
  useEffect(() => {
    if (!editId || entry || loading) return;
    let active = true;
    fetchEntry(editId)
      .then((found) => {
        if (!active || !year) return;
        if (found.yearId !== year.id) selectYear(found.yearId);
        else void refresh();
      })
      .catch(() => { if (active) setMissing(true); });
    return () => { active = false; };
  }, [editId, entry, loading, year, selectYear, refresh]);

  if (editId && missing) return <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-600">This entry no longer exists.</div>;
  if (!year || (editId && !entry)) return <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">Loading…</div>;
  return <EntryFormBody key={editId ?? `new-${year.id}`} entry={entry} />;
}

function EntryFormBody({ entry }: { entry: LedgerEntry | null }) {
  const navigate = useNavigate();
  const location = useLocation();
  const carried = (location.state ?? {}) as { date?: string; type?: EntryType };
  const { year, entries, rows, beginning, categories, categoryById, particulars, refresh } = useCashLedger();
  const yearNumber = year!.year;
  const closed = Boolean(year?.isClosed);
  const editing = entry !== null;

  const defaultDate = () => {
    const today = dateOnlyToday();
    if (today.startsWith(`${yearNumber}-`)) return today;
    return rows.at(-1)?.entry.entryDate ?? `${yearNumber}-01-01`;
  };

  const [type, setType] = useState<EntryType>(entry?.entryType ?? carried.type ?? lastType());
  const [date, setDate] = useState(entry?.entryDate ?? (carried.date?.startsWith(`${yearNumber}-`) ? carried.date : defaultDate()));
  const [particularsText, setParticulars] = useState(entry?.particulars ?? '');
  // OR# follows the next number until it is typed over.
  const [orAuto, setOrAuto] = useState(!entry);
  const [orTyped, setOrTyped] = useState(entry?.orNo ?? '');
  const [cvNo, setCvNo] = useState(entry?.cvNo ?? '');
  const [remarks, setRemarks] = useState(entry?.remarks ?? '');
  const [lines, setLines] = useState<Line[]>(() => (entry ? entry.lines.map((line) => newLine(line.categoryId, formatAmount(parseCents(line.amount) ?? 0))) : [newLine()]));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [loadingLast, setLoadingLast] = useState(false);

  const particularsRef = useRef<HTMLInputElement>(null);
  const remarksRef = useRef<HTMLInputElement>(null);
  const fieldRefs = useRef(new Map<number, { category: HTMLInputElement | null; amount: HTMLInputElement | null }>());
  const [focusRequest, setFocusRequest] = useState<{ key: number; field: 'category' | 'amount' } | null>(null);

  const others = useMemo(() => entries.filter((item) => item.id !== entry?.id), [entries, entry]);
  const nextOr = useMemo(() => nextNumber(others.filter((item) => item.entryType === 'receipt').map((item) => item.orNo), '1'), [others]);
  const nextCv = useMemo(() => nextNumber(others.filter((item) => item.entryType === 'disbursement').map((item) => item.cvNo), '1'), [others]);
  const orNo = orAuto ? nextOr : orTyped;

  // Categories of the entry's kind, most used first; deactivated ones only when the entry already has them.
  const keepIds = useMemo(() => new Set(entry?.lines.map((line) => line.categoryId) ?? []), [entry]);
  const choices = useMemo(() => categories
    .filter((category) => category.type === categoryTypeFor(type) && (category.isActive || keepIds.has(category.id)))
    .sort((a, b) => b.uses - a.uses || a.sortOrder - b.sortOrder), [categories, type, keepIds]);

  // Live figures.
  const lineCents = lines.map((line) => (line.amount.trim() ? parseCents(line.amount) : null));
  const total = lineCents.reduce<number>((sum, cents) => sum + (cents && cents > 0 ? cents : 0), 0);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date) && date.startsWith(`${yearNumber}-`);
  const before = balanceBeforePosition(rows, beginning, dateOk ? date : `${yearNumber}-12-31`, entry?.id ?? null);
  const after = before + (type === 'receipt' ? total : -total);

  useEffect(() => {
    if (!focusRequest) return;
    const target = fieldRefs.current.get(focusRequest.key)?.[focusRequest.field];
    if (target) { target.focus(); target.select?.(); }
    setFocusRequest(null);
  }, [focusRequest, lines]);

  const setLine = (key: number, change: Partial<Line>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));
  const addLine = () => {
    const line = newLine();
    setLines((current) => [...current, line]);
    setFocusRequest({ key: line.key, field: 'category' });
  };
  const removeLine = (key: number) => setLines((current) => (current.length > 1 ? current.filter((line) => line.key !== key) : [newLine()]));

  const changeType = (next: EntryType) => {
    if (next === type) return;
    setType(next);
    // Categories of the other kind cannot stay; their amounts do.
    setLines((current) => current.map((line) => (line.categoryId && categoryById.get(line.categoryId)?.type !== categoryTypeFor(next) ? { ...line, categoryId: null } : line)));
    setErrors({});
  };

  const loadFromLast = async () => {
    const name = particularsText.trim();
    if (!name) { setErrors((current) => ({ ...current, particulars: 'Enter the particulars first.' })); particularsRef.current?.focus(); return; }
    setLoadingLast(true);
    try {
      const last = await fetchLastEntryOf(name, type, entry?.id);
      if (!last) { toast.info(`No earlier ${type} for ${name}.`); return; }
      const usable = last.lines.map((line) => line.categoryId).filter((id) => {
        const category = categoryById.get(id);
        return category && category.type === categoryTypeFor(type) && (category.isActive || keepIds.has(id));
      });
      setLines((current) => {
        const kept = current.filter((line) => line.categoryId || line.amount.trim());
        const have = new Set(kept.map((line) => line.categoryId));
        const added = usable.filter((id) => !have.has(id)).map((id) => newLine(id));
        const next = [...kept, ...added];
        const firstBlank = next.find((line) => !line.amount.trim());
        if (firstBlank) setFocusRequest({ key: firstBlank.key, field: 'amount' });
        return next.length ? next : [newLine()];
      });
      toast.success(`Categories of ${name}'s entry of ${last.entryDate} loaded. Enter the amounts.`);
    } catch (reason) {
      toast.error(errorMessage(reason, 'Unable to load the last entry.'));
    } finally {
      setLoadingLast(false);
    }
  };

  const validate = () => {
    const found: Record<string, string> = {};
    if (!dateOk) found.date = `Enter a date in ${yearNumber}.`;
    if (!particularsText.trim()) found.particulars = 'Enter the particulars.';
    if (type === 'receipt') {
      if (!orNo.trim()) found.orNo = 'Enter the OR#.';
      else if (others.some((item) => item.orNo && item.orNo.toUpperCase() === orNo.trim().toUpperCase())) found.orNo = `OR# ${orNo.trim()} is already used in ${yearNumber}.`;
    } else if (cvNo.trim() && others.some((item) => item.cvNo && item.cvNo.toUpperCase() === cvNo.trim().toUpperCase())) {
      found.cvNo = `CV# ${cvNo.trim()} is already used in ${yearNumber}.`;
    }
    let valid = 0;
    lines.forEach((line, index) => {
      const hasAmount = Boolean(line.amount.trim());
      if (!line.categoryId && !hasAmount) return;
      if (!line.categoryId) found[`category-${line.key}`] = 'Choose a category.';
      const cents = lineCents[index];
      if (!hasAmount) found[`amount-${line.key}`] = 'Enter the amount.';
      else if (cents === null || cents <= 0) found[`amount-${line.key}`] = 'An amount above zero, at most 2 decimals.';
      else if (line.categoryId) valid += 1;
    });
    if (!valid && !Object.keys(found).some((key) => key.startsWith('amount-') || key.startsWith('category-'))) found.lines = 'Enter at least one amount.';
    return found;
  };

  const save = async (then: 'done' | 'next') => {
    if (saving || closed) return;
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) {
      toast.error(Object.values(found)[0]);
      return;
    }
    const input = {
      yearId: year!.id,
      entryDate: date,
      entryType: type,
      particulars: particularsText.trim(),
      orNo: type === 'receipt' ? orNo.trim() : null,
      cvNo: type === 'disbursement' ? cvNo.trim() || null : null,
      remarks: remarks.trim() || null,
      lines: lines.filter((line) => line.categoryId && line.amount.trim()).map((line) => ({ categoryId: line.categoryId!, amount: centsToText(parseCents(line.amount)!) })),
    };
    setSaving(true);
    try {
      const result = editing ? await saveEntry(entry.id, input) : await createEntry(input);
      try { window.localStorage.setItem(TYPE_KEY, type); } catch { /* only a convenience */ }
      toast.success(result.message ?? 'Saved.');
      await refresh();
      if (then === 'done') {
        navigate(`/cash-ledger/ledger?entry=${result.data.id}`);
      } else if (editing) {
        navigate('/cash-ledger/new', { state: { date, type } });
      } else {
        // Save & New: same date and type, everything else cleared, back to Particulars.
        setParticulars('');
        setOrAuto(true);
        setOrTyped('');
        setCvNo('');
        setRemarks('');
        setLines([newLine()]);
        setErrors({});
        particularsRef.current?.focus();
      }
    } catch (reason) {
      const message = errorMessage(reason, 'Unable to save the entry.');
      toast.error(message);
      if (/OR#/.test(message)) setErrors({ orNo: message });
      else if (/CV#/.test(message)) setErrors({ cvNo: message });
      else setErrors({ form: message });
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = (event: FormEvent) => { event.preventDefault(); void save('done'); };
  const onFormKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save('next'); }
  };
  const cancel = useCallback(() => {
    if (location.key !== 'default') navigate(-1);
    else navigate('/cash-ledger/ledger');
  }, [location.key, navigate]);

  const refFor = (key: number) => {
    if (!fieldRefs.current.has(key)) fieldRefs.current.set(key, { category: null, amount: null });
    return fieldRefs.current.get(key)!;
  };

  const errorText = (key: string) => errors[key] && <p className="mt-1 text-xs font-medium text-red-600">{errors[key]}</p>;

  return (
    <form onSubmit={onSubmit} onKeyDown={onFormKeyDown} noValidate className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-5 rounded-2xl border border-gray-200 bg-white p-4 shadow-[var(--shadow-card)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-gray-900">{editing ? `Edit ${entry.entryType}` : 'New entry'}</h2>
          {editing && entry.importId && <span className="text-xs text-gray-500">Imported from Excel</span>}
        </div>
        {closed && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />{yearNumber} is closed. Reopen it under Settings to add or change entries.
          </div>
        )}

        <fieldset disabled={closed || saving} className="space-y-5">
          <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-2">
            {([
              ['receipt', 'Receipt', 'money in', ArrowDownCircle, 'border-green-600 bg-green-50 text-green-800'],
              ['disbursement', 'Disbursement', 'money out', ArrowUpCircle, 'border-red-500 bg-red-50 text-red-800'],
            ] as const).map(([value, label, hint, Icon, activeClass]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={type === value}
                onClick={() => changeType(value)}
                className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left ${type === value ? activeClass : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}
              >
                <Icon className="h-6 w-6 shrink-0" />
                <span><span className="block text-sm font-semibold">{label}</span><span className="block text-xs opacity-80">{hint}</span></span>
              </button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-[170px_minmax(0,1fr)_170px]">
            <label className={labelClass}>Date
              <input type="date" value={date} min={`${yearNumber}-01-01`} max={`${yearNumber}-12-31`} onChange={(event) => setDate(event.target.value)} className={`${inputClass} mt-1`} aria-invalid={Boolean(errors.date) || undefined} />
              {errorText('date')}
            </label>
            <label className={labelClass}>Particulars
              <input
                ref={particularsRef}
                type="text"
                list={PARTICULARS_LIST}
                value={particularsText}
                autoFocus={!editing}
                autoComplete="off"
                maxLength={300}
                placeholder="Who paid, or who was paid"
                onChange={(event) => setParticulars(event.target.value)}
                className={`${inputClass} mt-1`}
                aria-invalid={Boolean(errors.particulars) || undefined}
              />
              <datalist id={PARTICULARS_LIST}>{particulars.map((name) => <option key={name} value={name} />)}</datalist>
              {errorText('particulars')}
            </label>
            {type === 'receipt' ? (
              <label className={labelClass}>OR#
                <input
                  type="text"
                  value={orNo}
                  maxLength={30}
                  autoComplete="off"
                  onChange={(event) => { setOrAuto(false); setOrTyped(event.target.value); }}
                  className={`${inputClass} mt-1`}
                  aria-invalid={Boolean(errors.orNo) || undefined}
                />
                {orAuto ? <p className="mt-1 text-xs font-normal text-gray-500">Next number</p> : errorText('orNo')}
              </label>
            ) : (
              <label className={labelClass}>CV# <span className="font-normal text-gray-400">(optional)</span>
                <input type="text" value={cvNo} maxLength={30} autoComplete="off" placeholder={`Next: ${nextCv}`} onChange={(event) => setCvNo(event.target.value)} className={`${inputClass} mt-1`} aria-invalid={Boolean(errors.cvNo) || undefined} />
                {errors.cvNo ? errorText('cvNo') : !cvNo && <button type="button" onClick={() => setCvNo(nextCv)} className="mt-1 text-xs font-semibold text-green-700 hover:underline">Use {nextCv}</button>}
              </label>
            )}
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-gray-900">Amounts</p>
              <button type="button" onClick={() => void loadFromLast()} disabled={loadingLast || !particularsText.trim()} className={smallButton}>
                <History className="h-3.5 w-3.5" />{loadingLast ? 'Loading…' : 'Load categories from last entry of this payee'}
              </button>
            </div>
            <div className="space-y-2">
              <div className="hidden grid-cols-[minmax(0,1fr)_180px_40px] gap-2 px-1 text-xs font-semibold text-gray-500 sm:grid">
                <span>{type === 'receipt' ? 'Income category' : 'Expense category'}</span><span className="text-right">Amount</span><span />
              </div>
              {lines.map((line, index) => {
                const taken = new Set(lines.filter((other) => other.key !== line.key).map((other) => other.categoryId));
                const refs = refFor(line.key);
                const last = index === lines.length - 1;
                return (
                  <div key={line.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,140px)_40px] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_180px_40px]">
                    <div>
                      <CategoryPicker
                        options={choices.filter((category) => !taken.has(category.id))}
                        value={line.categoryId}
                        onChange={(id) => setLine(line.key, { categoryId: id })}
                        onChosen={() => setFocusRequest({ key: line.key, field: 'amount' })}
                        onEmptyEnter={last && lines.length > 1 && !line.amount.trim() ? () => { removeLine(line.key); remarksRef.current?.focus(); } : undefined}
                        inputRef={(element) => { refs.category = element; }}
                        ariaLabel={`Category, line ${index + 1}`}
                        invalid={Boolean(errors[`category-${line.key}`])}
                      />
                      {errorText(`category-${line.key}`)}
                    </div>
                    <div>
                      <AmountInput
                        value={line.amount}
                        onChange={(value) => setLine(line.key, { amount: value })}
                        inputRef={(element) => { refs.amount = element; }}
                        ariaLabel={`Amount, line ${index + 1}`}
                        invalid={Boolean(errors[`amount-${line.key}`])}
                        onKeyDown={(event) => {
                          // Enter on the last amount: a new line, as on the paper ledger.
                          if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.shiftKey && last && line.amount.trim() && line.categoryId) {
                            event.preventDefault();
                            addLine();
                          }
                        }}
                      />
                      {errorText(`amount-${line.key}`)}
                    </div>
                    <button type="button" onClick={() => removeLine(line.key)} className="inline-flex h-[38px] w-10 items-center justify-center rounded-xl text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove line ${index + 1}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
            {errorText('lines')}
            <button type="button" onClick={addLine} className={`${smallButton} mt-2`}><Plus className="h-3.5 w-3.5" />Add line</button>
          </div>

          <label className={labelClass}>Remarks <span className="font-normal text-gray-400">(optional)</span>
            <input ref={remarksRef} type="text" value={remarks} maxLength={1000} onChange={(event) => setRemarks(event.target.value)} className={`${inputClass} mt-1`} />
          </label>
        </fieldset>

        {errors.form && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{errors.form}</div>}
        <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4">
          <button type="submit" disabled={saving || closed} className={primaryButton}>{saving ? 'Saving…' : 'Save'}</button>
          <button type="button" onClick={() => void save('next')} disabled={saving || closed} className={secondaryButton} title="Ctrl+Enter">Save &amp; New</button>
          <button type="button" onClick={cancel} className={secondaryButton}>Cancel</button>
          <span className="ml-auto hidden text-xs text-gray-500 sm:inline">Enter: next field · Ctrl+Enter: Save &amp; New</span>
        </div>
      </div>

      <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start" aria-live="polite">
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-[var(--shadow-card)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Worked out as you type</p>
          <dl className="mt-3 space-y-3">
            <div>
              <dt className="text-xs text-gray-500">Total of this entry</dt>
              <dd className={`text-2xl font-bold tabular-nums ${type === 'receipt' ? 'text-green-700' : 'text-red-700'}`}>{formatAmount(total)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-gray-100 pt-3">
              <dt className="text-sm text-gray-600">Balance before this entry</dt>
              <dd className="font-semibold tabular-nums text-gray-900">{formatAmount(before)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-sm text-gray-600">{type === 'receipt' ? 'Plus receipt' : 'Less disbursement'}</dt>
              <dd className="font-semibold tabular-nums text-gray-900">{type === 'receipt' ? '+' : '−'}{formatAmount(total)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-gray-100 pt-3">
              <dt className="text-sm font-semibold text-gray-900">Balance after this entry</dt>
              <dd className={`text-lg font-bold tabular-nums ${after < 0 ? 'text-red-700' : 'text-gray-900'}`}>{formatAmount(after)}</dd>
            </div>
          </dl>
          {after < 0 && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />The balance would go below zero. You can still save.
            </p>
          )}
          {dateOk && <p className="mt-3 text-xs text-gray-500">On {date}, after that day&apos;s earlier entries{editing ? ', in its place in the ledger' : ''}.</p>}
        </div>
      </aside>
    </form>
  );
}
