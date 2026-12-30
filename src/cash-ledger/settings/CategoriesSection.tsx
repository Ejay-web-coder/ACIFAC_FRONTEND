// Cash Ledger settings > Categories: the columns of the cash book. Add, rename,
// change the order, turn off for new entries, and delete the ones no entry uses.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '../../app/components/common/ConfirmDialog';
import { addCategory, deleteCategory, reorderCategories, updateCategory, type CategoryType, type LedgerCategory } from '../api';
import { orderedCategories } from '../calc';
import { useCashLedger } from '../CashLedgerContext';
import { card, cardPadding, cell, cellHead, entriesText, field, fieldLabel, greenButton, iconButton, LoadError, Loading, muted, outlineButton, textButton, title, useSaving } from './parts';

const TABS: Array<{ type: CategoryType; label: string }> = [{ type: 'income', label: 'Income (Debit)' }, { type: 'expense', label: 'Expense (Credit)' }];

export function CategoriesSection() {
  const { categories, refreshCategories, loading } = useCashLedger();
  const { saving, save } = useSaving(refreshCategories);
  const [type, setType] = useState<CategoryType>('income');
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [addProblem, setAddProblem] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: number; value: string; problem: string | null } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const box = useRef<HTMLDivElement>(null);
  // The button to go back to once saving is over (a button loses the focus while it is disabled).
  const focusNext = useRef<string[] | null>(null);

  useEffect(() => {
    if (saving !== null || !focusNext.current) return;
    for (const key of focusNext.current) {
      const button = box.current?.querySelector<HTMLButtonElement>(`[data-focus="${key}"]`);
      if (button && !button.disabled) { button.focus(); break; }
    }
    focusNext.current = null;
  }, [saving, renaming, categories]);

  const list = orderedCategories(categories, type);
  const query = search.trim().toLowerCase();
  const shown = query ? list.filter((category) => category.name.toLowerCase().includes(query)) : list;
  const typeName = type === 'income' ? 'income' : 'expense';

  const chooseTab = (next: CategoryType) => { setType(next); setRenaming(null); setAddProblem(null); };
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'income' : event.key === 'End' ? 'expense' : type === 'income' ? 'expense' : 'income';
    chooseTab(next);
    document.getElementById(`ledger-tab-${next}`)?.focus();
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const added = name.trim();
    if (!added) { setAddProblem('Enter the name of the category.'); return; }
    const failed = await save('add', () => addCategory(type, added), 'Unable to add the category.', `${added} added.`);
    if (failed) { setAddProblem(failed); return; }
    setName('');
    // The new category is last in the list: a search could hide it.
    setSearch('');
  };

  const closeRename = (id: number) => { focusNext.current = [`rename-${id}`]; setRenaming(null); };
  const rename = async (event: FormEvent) => {
    event.preventDefault();
    if (!renaming) return;
    const value = renaming.value.trim();
    if (!value) { setRenaming({ ...renaming, problem: 'Enter the name of the category.' }); return; }
    const failed = await save('rename', () => updateCategory(renaming.id, { name: value }), 'Unable to rename the category.', 'Category renamed.');
    if (failed) setRenaming({ ...renaming, problem: failed }); else closeRename(renaming.id);
  };

  const move = async (category: LedgerCategory, step: -1 | 1) => {
    const ids = list.map((item) => item.id);
    const index = ids.indexOf(category.id);
    const target = index + step;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    focusNext.current = step < 0 ? [`up-${category.id}`, `down-${category.id}`] : [`down-${category.id}`, `up-${category.id}`];
    const failed = await save('order', () => reorderCategories(type, ids), 'Unable to change the order.');
    if (failed) { toast.error(failed); refreshCategories().catch(() => undefined); } else setAnnouncement(`${category.name} is now number ${target + 1} of ${ids.length}.`);
  };

  const toggle = async (category: LedgerCategory) => {
    focusNext.current = [`switch-${category.id}`];
    const failed = await save(`switch-${category.id}`, () => updateCategory(category.id, { isActive: !category.isActive }), 'Unable to change the category.', category.isActive ? `${category.name} is hidden on new entries.` : `${category.name} is shown on new entries.`);
    if (failed) toast.error(failed);
  };

  const remove = async (category: LedgerCategory) => {
    if (!(await confirmAction(`Delete the ${typeName} category ${category.name}? No entry uses it, so no entry or total changes.`, { confirmLabel: 'Delete', danger: true }))) return;
    const failed = await save('delete', () => deleteCategory(category.id), 'Unable to delete the category.', `${category.name} deleted.`);
    if (failed) { toast.error(failed); refreshCategories().catch(() => undefined); }
  };

  if (!categories.length && loading) return <Loading rows={6} />;

  return (
    <section className={card} aria-labelledby="ledger-categories-title">
      <div className={`${cardPadding} space-y-4`}>
        <div>
          <h2 id="ledger-categories-title" className={title}>Categories</h2>
          <p className={`${muted} mt-1`}>These are the columns of the cash book, in this order. Turn one off to hide it on new entries; its past entries stay.</p>
        </div>
        {!categories.length && <LoadError message="The categories could not be loaded." onRetry={() => { refreshCategories().catch(() => toast.error('Unable to load the categories.')); }} />}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div role="tablist" aria-label="Kind of category" className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1">
            {TABS.map((tab) => (
              <button
                key={tab.type} id={`ledger-tab-${tab.type}`} type="button" role="tab" aria-selected={type === tab.type} aria-controls="ledger-category-panel" tabIndex={type === tab.type ? 0 : -1}
                onClick={() => chooseTab(tab.type)} onKeyDown={onTabKey}
                className={`min-h-11 whitespace-nowrap rounded-lg px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#33742a] ${type === tab.type ? 'bg-white text-[#33742a] shadow-sm' : 'text-[#51594f] hover:text-[#1b211a]'}`}
              >{tab.label}</button>
            ))}
          </div>
          <span className="relative block sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#51594f]" />
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a category" aria-label="Find a category" className={`${field} pl-9`} />
          </span>
        </div>
      </div>

      <div id="ledger-category-panel" role="tabpanel" aria-labelledby={`ledger-tab-${type}`} ref={box}>
        <form onSubmit={(event) => void add(event)} className="border-t border-gray-200 bg-[#f7f8f6] px-4 py-4 sm:px-5">
          <label htmlFor="ledger-new-category" className={fieldLabel}>New {typeName} category</label>
          <div className="mt-1 flex flex-wrap gap-2">
            <input id="ledger-new-category" value={name} maxLength={100} disabled={saving === 'add'} onChange={(event) => { setName(event.target.value); setAddProblem(null); }} placeholder="Name" className={`${field} min-w-0 flex-1 basis-48`} />
            <button type="submit" disabled={saving !== null} className={greenButton}><Plus className="h-4 w-4" />{saving === 'add' ? 'Adding…' : 'Add category'}</button>
          </div>
          {addProblem && <p role="alert" className="mt-2 text-sm font-semibold text-[#a32517]">{addProblem}</p>}
        </form>

        {query && shown.length > 0 && <p className={`${muted} border-t border-gray-200 px-4 py-2.5 sm:px-5`}>Clear the search to change the order.</p>}
        <div className="overflow-x-auto border-t border-gray-200">
          <table className="w-full min-w-[42rem] border-separate border-spacing-0">
            <thead><tr>{['Order', 'Category', 'Used in', 'On new entries', 'Actions'].map((label) => <th key={label} scope="col" className={cellHead}>{label}</th>)}</tr></thead>
            <tbody>
              {shown.map((category) => {
                const index = list.indexOf(category);
                const editing = renaming?.id === category.id ? renaming : null;
                const formId = `ledger-rename-${category.id}`;
                return (
                  <tr key={category.id}>
                    <td className={`${cell} whitespace-nowrap`}>
                      <button type="button" data-focus={`up-${category.id}`} onClick={() => void move(category, -1)} disabled={saving !== null || Boolean(query) || index === 0} aria-label={`Move ${category.name} up`} className={iconButton}><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" data-focus={`down-${category.id}`} onClick={() => void move(category, 1)} disabled={saving !== null || Boolean(query) || index === list.length - 1} aria-label={`Move ${category.name} down`} className={iconButton}><ArrowDown className="h-4 w-4" /></button>
                    </td>
                    <td className={`${cell} w-full ${category.isActive ? '' : 'text-[#51594f]'}`}>
                      {editing ? (
                        <form id={formId} onSubmit={(event) => void rename(event)}>
                          <input autoFocus value={editing.value} maxLength={100} disabled={saving !== null} onFocus={(event) => event.target.select()} onChange={(event) => setRenaming({ id: category.id, value: event.target.value, problem: null })} onKeyDown={(event) => { if (event.key === 'Escape') closeRename(category.id); }} aria-label={`New name for ${category.name}`} aria-invalid={editing.problem ? true : undefined} className={`${field} min-w-40`} />
                          {editing.problem && <p role="alert" className="mt-1 text-[13px] font-semibold text-[#a32517]">{editing.problem}</p>}
                        </form>
                      ) : category.name}
                    </td>
                    <td className={`${cell} whitespace-nowrap ${category.uses ? '' : 'text-[#51594f]'}`}>{category.uses ? entriesText(category.uses) : 'Not used yet'}</td>
                    <td className={cell}>
                      <button
                        type="button" role="switch" aria-checked={category.isActive} aria-label={`Show ${category.name} on new entries`} data-focus={`switch-${category.id}`} onClick={() => void toggle(category)} disabled={saving !== null}
                        className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#33742a] disabled:cursor-not-allowed"
                      >
                        <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${category.isActive ? 'bg-[#33742a]' : 'bg-gray-400'}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${category.isActive ? 'left-[1.375rem]' : 'left-0.5'}`} /></span>
                        <span className="w-14 text-left">{category.isActive ? 'Shown' : 'Hidden'}</span>
                      </button>
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {editing ? (
                        <span className="flex gap-2">
                          <button type="submit" form={formId} disabled={saving !== null} className={greenButton}>{saving === 'rename' ? 'Saving…' : 'Save'}</button>
                          <button type="button" onClick={() => closeRename(category.id)} disabled={saving !== null} className={outlineButton}>Cancel</button>
                        </span>
                      ) : (
                        <span className="flex">
                          <button type="button" data-focus={`rename-${category.id}`} onClick={() => setRenaming({ id: category.id, value: category.name, problem: null })} disabled={saving !== null} aria-label={`Rename ${category.name}`} className={textButton}><Pencil className="h-4 w-4" />Rename</button>
                          {category.uses === 0 && <button type="button" onClick={() => void remove(category)} disabled={saving !== null} aria-label={`Delete ${category.name}`} className={`${textButton} !text-[#a32517] hover:!bg-red-50`}><Trash2 className="h-4 w-4" />Delete</button>}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!shown.length && categories.length > 0 && <p className={`${muted} px-4 py-6 text-center`}>{query ? <>No {typeName} category matches &ldquo;{search.trim()}&rdquo;.</> : `No ${typeName} categories yet. Add the first one above.`}</p>}
      </div>
      <p className={`${muted} px-4 py-4 sm:px-5`}>A category can be deleted only while no entry uses it. After that, turn it off instead.</p>
      <p role="status" className="sr-only">{announcement}</p>
    </section>
  );
}
