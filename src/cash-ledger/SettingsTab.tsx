// Cash Ledger settings: the years (beginning balance, closing), the categories
// (add, rename, reorder, deactivate) and the one-time import of the Excel file.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, Lock, LockOpen, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '../app/components/common/ConfirmDialog';
import { errorMessage } from '../lib/api';
import { addCategory, addYear, deleteCategory, removeYear, reorderCategories, updateCategory, updateYear, type CategoryType, type LedgerCategory, type LedgerYear } from './api';
import { useCashLedger } from './CashLedgerContext';
import { orderedCategories } from './calc';
import { ImportPanel } from './ImportPanel';
import { centsOf, centsToText, formatAmount, parseCents } from './money';
import { AmountInput, inputClass, labelClass, num, primaryButton, smallButton, td, th } from './ui';

export function SettingsTab() {
  const { year, loading } = useCashLedger();
  const { hash } = useLocation();
  // While the selected year has no entries the import comes first: that is how its data gets in.
  const importFirst = Boolean(year && year.entryCount === 0 && !year.isClosed);
  useEffect(() => {
    if (hash !== '#import' || loading) return;
    document.getElementById('import')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [hash, loading]);
  return (
    <div className="space-y-5">
      {importFirst && <ImportPanel />}
      <YearsSection />
      <CategoriesSection />
      {!importFirst && <ImportPanel />}
    </div>
  );
}

const card = 'rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]';

function YearsSection() {
  const { years, refresh, selectYear } = useCashLedger();
  const [editing, setEditing] = useState<{ id: number; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const suggestedYear = years.length ? Math.max(...years.map((item) => item.year)) + 1 : new Date().getFullYear();
  // The year after the newest one until it is typed over (the years load after this first renders).
  const [newYearTyped, setNewYearTyped] = useState<string | null>(null);
  const newYear = newYearTyped ?? String(suggestedYear);
  const [beginningTyped, setBeginningTyped] = useState<string | null>(null);
  // The new year's beginning balance: the previous year's ending balance until it is typed over.
  const previous = useMemo(() => years.filter((item) => item.year < Number(newYear)).sort((a, b) => b.year - a.year)[0] ?? null, [years, newYear]);
  const beginning = beginningTyped ?? formatAmount(previous ? centsOf(previous.endingBalance) : 0);

  const run = async (action: () => Promise<{ message?: string }>, fallback: string) => {
    setBusy(true);
    try {
      const result = await action();
      if (result.message) toast.success(result.message);
      await refresh();
      return true;
    } catch (reason) {
      toast.error(errorMessage(reason, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const year = Number(newYear);
    const cents = parseCents(beginning);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) { toast.error('Enter a year from 2000 to 2100.'); return; }
    if (cents === null) { toast.error('Enter the beginning balance as an amount.'); return; }
    // Left as filled in: carried, so it follows the ending balance of the year before.
    const carried = beginningTyped === null && previous !== null;
    const ok = await run(async () => {
      const result = await addYear(year, carried ? '' : centsToText(cents));
      selectYear(result.data.id);
      return result;
    }, 'Unable to add the year.');
    if (ok) { setNewYearTyped(null); setBeginningTyped(null); }
  };

  const saveBeginning = async (item: LedgerYear) => {
    const cents = parseCents(editing?.value ?? '');
    if (cents === null) { toast.error('Enter the beginning balance as an amount.'); return; }
    if (await run(() => updateYear(item.id, { beginningBalance: centsToText(cents) }), 'Unable to save the beginning balance.')) setEditing(null);
  };

  // The year before `item` in the ledger, whose ending balance a carried beginning balance follows.
  const yearBefore = (item: LedgerYear) => years.filter((other) => other.year < item.year).sort((a, b) => b.year - a.year)[0] ?? null;
  const carry = async (item: LedgerYear) => {
    const before = yearBefore(item);
    if (!before) return;
    await run(() => updateYear(item.id, { beginningCarried: true }), 'Unable to change the beginning balance.');
  };

  const toggleClosed = async (item: LedgerYear) => {
    const closing = !item.isClosed;
    const message = closing
      ? `Close ${item.year}? Its entries can no longer be added, changed or deleted until it is reopened.`
      : `Reopen ${item.year}? Its entries can be changed again.`;
    if (!(await confirmAction(message, { confirmLabel: closing ? 'Close year' : 'Reopen' }))) return;
    await run(() => updateYear(item.id, { isClosed: closing }), 'Unable to change the year.');
  };

  const remove = async (item: LedgerYear) => {
    if (!(await confirmAction(`Remove ${item.year}? It has no entries.`, { confirmLabel: 'Remove', danger: true }))) return;
    await run(() => removeYear(item.id), 'Unable to remove the year.');
  };

  return (
    <section className={card}>
      <header className="border-b border-gray-100 px-4 py-3 sm:px-5">
        <h2 className="text-base font-semibold text-gray-900">Years</h2>
        <p className="text-sm text-gray-500">
          The ending balance of a year is the beginning balance of the next, and it follows any entry added or changed later in the year before.
          On January 1 the new year is added by itself. A closed year&apos;s entries are locked.
        </p>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr>
              <th className={th}>Year</th><th className={`${th} text-right`}>Beginning balance</th><th className={`${th} text-right`}>Receipts</th>
              <th className={`${th} text-right`}>Disbursements</th><th className={`${th} text-right`}>Ending balance</th><th className={th}>Entries</th><th className={th} />
            </tr>
          </thead>
          <tbody>
            {years.map((item) => (
              <tr key={item.id}>
                <td className={`${td} font-semibold`}>{item.year}{item.isClosed && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600"><Lock className="h-3 w-3" />Closed</span>}</td>
                <td className={`${td} ${num}`}>
                  {editing?.id === item.id ? (
                    <span className="flex items-center justify-end gap-1">
                      <span className="w-36"><AmountInput value={editing.value} onChange={(value) => setEditing({ id: item.id, value })} ariaLabel={`Beginning balance ${item.year}`} /></span>
                      <button type="button" onClick={() => void saveBeginning(item)} disabled={busy} className={smallButton} aria-label="Save"><Check className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => setEditing(null)} className={smallButton} aria-label="Cancel"><X className="h-3.5 w-3.5" /></button>
                    </span>
                  ) : (
                    <span className="inline-flex flex-col items-end">
                      <span className="inline-flex items-center gap-2">
                        {formatAmount(centsOf(item.beginningBalance))}
                        {!item.isClosed && <button type="button" onClick={() => setEditing({ id: item.id, value: formatAmount(centsOf(item.beginningBalance)) })} className="text-gray-400 hover:text-green-700" aria-label={`Change the beginning balance of ${item.year}`}><Pencil className="h-3.5 w-3.5" /></button>}
                      </span>
                      {item.beginningCarried && yearBefore(item)
                        ? <span className="text-xs font-normal text-gray-500">Ending balance of {yearBefore(item)?.year}</span>
                        : yearBefore(item) && !item.isClosed && (
                          <button type="button" onClick={() => void carry(item)} disabled={busy} className="text-xs font-semibold text-green-700 hover:underline">Use the ending balance of {yearBefore(item)?.year}</button>
                        )}
                    </span>
                  )}
                </td>
                <td className={`${td} ${num}`}>{formatAmount(centsOf(item.receipts))}</td>
                <td className={`${td} ${num}`}>{formatAmount(centsOf(item.disbursements))}</td>
                <td className={`${td} ${num} font-semibold`}>{formatAmount(centsOf(item.endingBalance))}</td>
                <td className={td}>{item.entryCount}</td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  <span className="inline-flex gap-1.5">
                    <button type="button" onClick={() => void toggleClosed(item)} disabled={busy} className={smallButton}>{item.isClosed ? <><LockOpen className="h-3.5 w-3.5" />Reopen</> : <><Lock className="h-3.5 w-3.5" />Close year</>}</button>
                    {item.entryCount === 0 && <button type="button" onClick={() => void remove(item)} disabled={busy} className={`${smallButton} text-red-700`} aria-label={`Remove ${item.year}`}><Trash2 className="h-3.5 w-3.5" /></button>}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form onSubmit={(event) => void add(event)} className="flex flex-wrap items-end gap-3 border-t border-gray-100 px-4 py-4 sm:px-5">
        <label className={labelClass}>Add year
          <input type="number" min={2000} max={2100} value={newYear} onChange={(event) => { setNewYearTyped(event.target.value); setBeginningTyped(null); }} className={`${inputClass} mt-1 w-28`} />
        </label>
        <label className={labelClass}>Beginning balance
          <span className="mt-1 block w-44"><AmountInput value={beginning} onChange={setBeginningTyped} ariaLabel="Beginning balance of the new year" /></span>
        </label>
        <button type="submit" disabled={busy} className={primaryButton}><Plus className="h-4 w-4" />Add year</button>
        <p className="w-full text-xs text-gray-500">{previous ? `Filled in with the ending balance of ${previous.year}. Left as it is, it follows that ending balance; an amount typed over it stays as typed.` : 'The first year: enter its beginning balance.'}</p>
      </form>
    </section>
  );
}

function CategoriesSection() {
  const { categories, refreshCategories } = useCashLedger();
  return (
    <section className={card}>
      <header className="border-b border-gray-100 px-4 py-3 sm:px-5">
        <h2 className="text-base font-semibold text-gray-900">Categories</h2>
        <p className="text-sm text-gray-500">The columns of the cash book. A category already used cannot be deleted, only deactivated (it then no longer appears on new entries).</p>
      </header>
      <div className="grid gap-0 lg:grid-cols-2 lg:divide-x lg:divide-gray-100">
        <CategoryList type="income" title="Income (receipts, Debit)" categories={orderedCategories(categories, 'income')} reload={refreshCategories} />
        <CategoryList type="expense" title="Expense (disbursements, Credit)" categories={orderedCategories(categories, 'expense')} reload={refreshCategories} />
      </div>
    </section>
  );
}

function CategoryList({ type, title, categories, reload }: { type: CategoryType; title: string; categories: LedgerCategory[]; reload: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: number; value: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>, fallback: string, success?: string) => {
    setBusy(true);
    try {
      await action();
      if (success) toast.success(success);
      await reload();
      return true;
    } catch (reason) {
      toast.error(errorMessage(reason, fallback));
      await reload().catch(() => undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const move = (index: number, step: -1 | 1) => {
    const ids = categories.map((category) => category.id);
    const target = index + step;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    void run(() => reorderCategories(type, ids), 'Unable to change the order.');
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    if (await run(() => addCategory(type, name.trim()), 'Unable to add the category.', `${name.trim()} added.`)) setName('');
  };

  const rename = async () => {
    if (!renaming?.value.trim()) return;
    if (await run(() => updateCategory(renaming.id, { name: renaming.value.trim() }), 'Unable to rename the category.')) setRenaming(null);
  };

  const remove = async (category: LedgerCategory) => {
    if (!(await confirmAction(`Delete the category ${category.name}? No entry uses it.`, { confirmLabel: 'Delete', danger: true }))) return;
    await run(() => deleteCategory(category.id), 'Unable to delete the category.', `${category.name} deleted.`);
  };

  return (
    <div className="p-4 sm:p-5">
      <h3 className="mb-2 text-sm font-semibold text-gray-900">{title}</h3>
      <ol className="divide-y divide-gray-100 rounded-xl border border-gray-200">
        {categories.map((category, index) => (
          <li key={category.id} className={`flex items-center gap-2 px-2 py-1.5 ${category.isActive ? '' : 'bg-gray-50'}`}>
            <span className="flex shrink-0 flex-col">
              <button type="button" onClick={() => move(index, -1)} disabled={busy || index === 0} className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30" aria-label={`Move ${category.name} up`}><ArrowUp className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={() => move(index, 1)} disabled={busy || index === categories.length - 1} className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30" aria-label={`Move ${category.name} down`}><ArrowDown className="h-3.5 w-3.5" /></button>
            </span>
            {renaming?.id === category.id ? (
              <form onSubmit={(event) => { event.preventDefault(); void rename(); }} className="flex min-w-0 flex-1 items-center gap-1">
                <input autoFocus value={renaming.value} maxLength={100} onChange={(event) => setRenaming({ id: category.id, value: event.target.value })} className={`${inputClass} py-1`} aria-label={`New name for ${category.name}`} />
                <button type="submit" disabled={busy} className={smallButton} aria-label="Save"><Check className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => setRenaming(null)} className={smallButton} aria-label="Cancel"><X className="h-3.5 w-3.5" /></button>
              </form>
            ) : (
              <span className={`min-w-0 flex-1 truncate text-sm ${category.isActive ? 'text-gray-900' : 'text-gray-400 line-through'}`}>{category.name}</span>
            )}
            <span className="shrink-0 text-xs text-gray-400" title="Entries that use it">{category.uses}×</span>
            {renaming?.id !== category.id && (
              <span className="flex shrink-0 gap-1">
                <button type="button" onClick={() => setRenaming({ id: category.id, value: category.name })} disabled={busy} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-green-700" aria-label={`Rename ${category.name}`}><Pencil className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => void run(() => updateCategory(category.id, { isActive: !category.isActive }), 'Unable to change the category.')} disabled={busy} className="rounded px-1.5 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100">{category.isActive ? 'Deactivate' : 'Activate'}</button>
                {category.uses === 0 && <button type="button" onClick={() => void remove(category)} disabled={busy} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${category.name}`}><Trash2 className="h-3.5 w-3.5" /></button>}
              </span>
            )}
          </li>
        ))}
      </ol>
      <form onSubmit={(event) => void add(event)} className="mt-3 flex gap-2">
        <input value={name} maxLength={100} onChange={(event) => setName(event.target.value)} placeholder={`New ${type} category`} className={inputClass} aria-label={`New ${type} category`} />
        <button type="submit" disabled={busy || !name.trim()} className={smallButton}><Plus className="h-3.5 w-3.5" />Add</button>
      </form>
    </div>
  );
}
