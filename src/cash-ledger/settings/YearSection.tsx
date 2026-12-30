// Cash Ledger settings > Year and balance: the selected year's beginning balance and
// totals, the year after it, and closing or deleting the year.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Lock, LockOpen, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '../../app/components/common/ConfirmDialog';
import { currentYear } from '../../lib/operationYear';
import { addYear, removeYear, updateYear, type LedgerImport, type LedgerYear } from '../api';
import { useCashLedger } from '../CashLedgerContext';
import { centsOf, centsToText, formatAmount, parseCents } from '../money';
import { AmountInput } from '../ui';
import { BalanceSum, card, cardPadding, countOf, entriesText, field, fieldLabel, greenButton, heading, iconButton, LoadError, Loading, muted, Notice, outlineButton, redButton, textButton, title, useSaving } from './parts';

/** The last year before `year` in the ledger, whose ending balance a carried beginning balance follows. */
const yearBefore = (years: LedgerYear[], year: number) => years.filter((item) => item.year < year).sort((a, b) => b.year - a.year)[0] ?? null;
const yearAfter = (years: LedgerYear[], year: number) => years.filter((item) => item.year > year).sort((a, b) => a.year - b.year)[0] ?? null;

export interface ImportedNotice { yearId: number; year: number; count: number; fileName: string }

export function YearSection({ imports, imported, onDismissImported }: { imports: LedgerImport[] | null; imported: ImportedNotice | null; onDismissImported: () => void }) {
  const { years, year, loading, error, refresh } = useCashLedger();
  return (
    <div className="space-y-4">
      {imported && imported.yearId === year?.id && (
        <Notice tone="success" action={<button type="button" onClick={onDismissImported} aria-label="Close this message" className={iconButton}><X className="h-4 w-4" /></button>}>
          <strong>{entriesText(imported.count)} imported into {imported.year}</strong> from {imported.fileName}.
        </Notice>
      )}
      {loading ? <><Loading rows={2} /><Loading rows={1} /></>
        : year ? (
          <>
            <BalanceCard key={`balance-${year.id}`} year={year} />
            <NextYearCard key={`next-${year.id}`} year={year} />
            <CloseDeleteCard key={`close-${year.id}`} year={year} imports={imports} />
          </>
        ) : error ? <LoadError message="The years could not be loaded." onRetry={() => { refresh().catch(() => undefined); }} />
          : !years.length && (
            <section className={`${card} ${cardPadding} space-y-4`}>
              <div>
                <h2 className={title}>Add the first year</h2>
                <p className={muted}>The cash book has no year yet. Enter the year and the balance it begins with.</p>
              </div>
              <AddYearForm suggested={currentYear()} />
            </section>
          )}
    </div>
  );
}

function BalanceCard({ year }: { year: LedgerYear }) {
  const { years, entries, refresh } = useCashLedger();
  const { saving, save } = useSaving(refresh);
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const editing = typed !== null;
  const wasEditing = useRef(false);
  const before = yearBefore(years, year.year);
  const follows = Boolean(year.beginningCarried && before);
  const receipts = entries.filter((entry) => entry.entryType === 'receipt').length;

  // Into the amount when the form opens, back to the button when it closes.
  useEffect(() => {
    if (editing) { input.current?.focus(); input.current?.select(); } else if (wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const close = () => { setTyped(null); setProblem(null); };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cents = parseCents(typed);
    if (cents === null) { setProblem('Enter an amount, such as 1,500.00.'); return; }
    const failed = await save('beginning', () => updateYear(year.id, { beginningBalance: centsToText(cents) }), 'Unable to save the beginning balance.', `Beginning balance of ${year.year} saved.`);
    if (failed) setProblem(failed); else close();
  };
  const follow = async () => {
    const failed = await save('follow', () => updateYear(year.id, { beginningCarried: true }), 'Unable to change the beginning balance.', `${year.year} now begins with the ${before?.year} ending balance.`);
    if (failed) toast.error(failed);
  };

  return (
    <section className={`${card} ${cardPadding} space-y-4`} aria-labelledby="ledger-year-title">
      <div>
        <h2 id="ledger-year-title" className="flex flex-wrap items-center gap-2 text-2xl font-bold text-[#1b211a]">
          {year.year}
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-semibold leading-5 ${year.isClosed ? 'bg-gray-100 text-[#51594f]' : 'bg-[#dfedda] text-[#33742a]'}`}>
            {year.isClosed && <Lock className="h-3.5 w-3.5" />}{year.isClosed ? 'Closed' : 'Open'}
          </span>
        </h2>
        {year.entryCount > 0
          ? <p className={`${muted} mt-1`}>{entriesText(year.entryCount)}: {countOf(receipts, 'receipt', 'receipts')} and {countOf(entries.length - receipts, 'disbursement', 'disbursements')}</p>
          : <p className={`${muted} mt-1`}>No entries yet.{!year.isClosed && <> <Link to="/cash-ledger/settings/import" className="font-semibold text-[#33742a] underline">Import them from Excel</Link> or <Link to="/cash-ledger/new" className="font-semibold text-[#33742a] underline">type a new entry</Link>.</>}</p>}
      </div>

      <BalanceSum beginning={centsOf(year.beginningBalance)} receipts={centsOf(year.receipts)} disbursements={centsOf(year.disbursements)} ending={centsOf(year.endingBalance)} />

      {editing ? (
        <form onSubmit={(event) => void submit(event)} onKeyDown={(event) => { if (event.key === 'Escape' && !saving) close(); }} className="space-y-3 rounded-xl border border-gray-200 bg-[#f7f8f6] p-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className={fieldLabel}>Beginning balance of {year.year}
              <span className="mt-1 block w-52"><AmountInput inputRef={input} value={typed} onChange={(value) => { setTyped(value); setProblem(null); }} invalid={Boolean(problem)} disabled={saving !== null} ariaLabel={`Beginning balance of ${year.year}`} className="min-h-11" /></span>
            </label>
            <button type="submit" disabled={saving !== null} className={greenButton}>{saving === 'beginning' ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={close} disabled={saving !== null} className={outlineButton}>Cancel</button>
          </div>
          {follows && <p className={muted}>This amount now follows the {before?.year} ending balance. Once you save here, it stays as typed.</p>}
          {problem && <p role="alert" className="text-sm font-semibold text-[#a32517]">{problem}</p>}
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {!year.isClosed && <button ref={editButton} type="button" disabled={saving !== null} onClick={() => setTyped(formatAmount(centsOf(year.beginningBalance)))} className={outlineButton}><Pencil className="h-4 w-4" />Edit beginning balance</button>}
          {follows && <p className={muted}>The beginning balance is the {before?.year} ending balance. It follows {before?.year} if that year changes.</p>}
          {!follows && before && !year.isClosed && <button type="button" onClick={() => void follow()} disabled={saving !== null} className={textButton}>{saving === 'follow' ? 'Saving…' : `Use the ${before.year} ending balance, ${formatAmount(centsOf(before.endingBalance))}`}</button>}
        </div>
      )}
    </section>
  );
}

function NextYearCard({ year }: { year: LedgerYear }) {
  const { years } = useCashLedger();
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const number = year.year + 1;
  const next = years.find((item) => item.year === number) ?? null;
  const suggested = next ? Math.max(...years.map((item) => item.year)) + 1 : number;
  const close = () => { setAdding(false); window.setTimeout(() => addButton.current?.focus()); };

  return (
    <section className={`${card} ${cardPadding} space-y-4`} aria-labelledby="ledger-next-year">
      <div>
        <h3 id="ledger-next-year" className={heading}>Next year: {number}</h3>
        <p className={`${muted} mt-1`}>
          {next ? <>
            {number} is already in the cash book. It begins with <Amount cents={centsOf(next.beginningBalance)} />{next.beginningCarried ? `, the ${year.year} ending balance, and follows it if ${year.year} changes.` : `. This amount was typed, so it does not follow ${year.year}.`}
          </> : number > currentYear() ? <>
            Added by itself on January 1{number > currentYear() + 1 ? `, ${number}` : ''}. It will begin with the {year.year} ending balance, <Amount cents={centsOf(year.endingBalance)} />, and follow it if {year.year} changes.
          </> : <>{number} is not in the cash book. Add it if you need it.</>}
        </p>
      </div>
      {adding
        ? <AddYearForm suggested={suggested} onCancel={close} />
        : <button ref={addButton} type="button" onClick={() => setAdding(true)} className={outlineButton}><Plus className="h-4 w-4" />Add a year now</button>}
    </section>
  );
}

const Amount = ({ cents }: { cents: number }) => <strong className="whitespace-nowrap tabular-nums text-[#1b211a]">{formatAmount(cents)}</strong>;

function AddYearForm({ suggested, onCancel }: { suggested: number; onCancel?: () => void }) {
  const { years, refresh, selectYear } = useCashLedger();
  const { saving, save } = useSaving(refresh);
  const [yearText, setYearText] = useState(String(suggested));
  // null: filled in with the ending balance of the year before.
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const previous = yearBefore(years, Number(yearText));
  const filledIn = formatAmount(previous ? centsOf(previous.endingBalance) : 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const year = Number(yearText);
    const cents = parseCents(typed ?? filledIn);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) { setProblem('Enter a year from 2000 to 2100.'); return; }
    if (cents === null) { setProblem('Enter the beginning balance as an amount, such as 1,500.00.'); return; }
    // Left as filled in: carried, so it follows the ending balance of the year before.
    const carried = typed === null && previous !== null;
    const failed = await save('add', async () => { selectYear((await addYear(year, carried ? '' : centsToText(cents))).data.id); }, 'Unable to add the year.', `${year} added. It is now the year shown.`);
    if (failed) setProblem(failed); else onCancel?.();
  };

  return (
    <form onSubmit={(event) => void submit(event)} onKeyDown={(event) => { if (event.key === 'Escape' && !saving) onCancel?.(); }} className="space-y-3 rounded-xl border border-gray-200 bg-[#f7f8f6] p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className={fieldLabel}>Year
          <input autoFocus type="number" min={2000} max={2100} value={yearText} disabled={saving !== null} onChange={(event) => { setYearText(event.target.value); setTyped(null); setProblem(null); }} className={`${field} mt-1 block w-28`} />
        </label>
        <label className={fieldLabel}>Beginning balance
          {/* Leaving the box without changing the amount does not count as typing it. */}
          <span className="mt-1 block w-52"><AmountInput value={typed ?? filledIn} onChange={(value) => { setTyped(value === filledIn ? null : value); setProblem(null); }} disabled={saving !== null} ariaLabel="Beginning balance of the new year" className="min-h-11" /></span>
        </label>
        <button type="submit" disabled={saving !== null} className={greenButton}>{saving ? 'Adding…' : 'Add year'}</button>
        {onCancel && <button type="button" onClick={onCancel} disabled={saving !== null} className={outlineButton}>Cancel</button>}
      </div>
      <p className={muted}>{previous ? `If you type a different balance, it stays as typed and no longer follows ${previous.year}.` : 'There is no earlier year to follow, so type the balance this year begins with.'}</p>
      {problem && <p role="alert" className="text-sm font-semibold text-[#a32517]">{problem}</p>}
    </form>
  );
}

function CloseDeleteCard({ year, imports }: { year: LedgerYear; imports: LedgerImport[] | null }) {
  const { years, refresh } = useCashLedger();
  const { saving, save } = useSaving(refresh);
  const cannotDelete = year.entryCount > 0 ? `${year.year} has ${entriesText(year.entryCount)}, so it cannot be deleted.`
    : imports?.length ? `${year.year} still has a file in its import list. Delete that file from the list first.` : null;

  const toggleClosed = async () => {
    const closing = !year.isClosed;
    const message = closing
      ? `Close ${year.year}? Its ${entriesText(year.entryCount)}, its beginning balance and its imports are locked: nothing in ${year.year} can be added, changed or deleted until you reopen it.`
      : `Reopen ${year.year}? Its entries, beginning balance and imports can be changed again.`;
    if (!(await confirmAction(message, { confirmLabel: closing ? 'Close year' : 'Reopen' }))) return;
    const failed = await save('close', () => updateYear(year.id, { isClosed: closing }), 'Unable to change the year.', closing ? `${year.year} is closed.` : `${year.year} is open again.`);
    if (failed) toast.error(failed);
  };

  const remove = async () => {
    const before = yearBefore(years, year.year);
    const after = yearAfter(years, year.year);
    const message = `Delete ${year.year}? It has no entries. Its beginning balance of ${formatAmount(centsOf(year.beginningBalance))}`
      + `${year.cashInBank !== null ? ` and its cash in bank of ${formatAmount(centsOf(year.cashInBank))} are` : ' is'} deleted with it.`
      + `${before && after?.beginningCarried && !after.isClosed ? ` ${after.year} will then begin with the ${before.year} ending balance.` : ''}`;
    if (!(await confirmAction(message, { confirmLabel: `Delete ${year.year}`, danger: true }))) return;
    const failed = await save('delete', () => removeYear(year.id), 'Unable to delete the year.', `${year.year} deleted.`);
    if (failed) toast.error(failed);
  };

  const row = `${cardPadding} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`;
  return (
    <section className={`${card} divide-y divide-gray-200`} aria-label={`Close or delete ${year.year}`}>
      <div className={row}>
        <div>
          <h3 className={heading}>{year.isClosed ? `Reopen ${year.year}` : `Close ${year.year}`}</h3>
          <p className={`${muted} mt-1`}>{year.isClosed ? `Every ${year.year} entry is locked. Reopen the year to change them.` : `Locks every ${year.year} entry. Do this when the year is final.`}</p>
        </div>
        <button type="button" onClick={() => void toggleClosed()} disabled={saving !== null} className={`${outlineButton} shrink-0`}>
          {year.isClosed ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}{saving === 'close' ? 'Saving…' : year.isClosed ? `Reopen ${year.year}` : `Close ${year.year}`}
        </button>
      </div>
      <div className={row}>
        <div>
          <h3 className={heading}>Delete {year.year}</h3>
          <p id="ledger-delete-note" className={`${muted} mt-1`}>Only for a year that was added by mistake.{cannotDelete && ` ${cannotDelete}`}</p>
        </div>
        <button type="button" onClick={() => void remove()} disabled={saving !== null || cannotDelete !== null} aria-describedby="ledger-delete-note" className={`${redButton} shrink-0`}>
          <Trash2 className="h-4 w-4" />{saving === 'delete' ? 'Deleting…' : `Delete ${year.year}`}
        </button>
      </div>
    </section>
  );
}
