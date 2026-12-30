// Cash Ledger settings > Import from Excel, once a file is chosen: what would be
// imported, what to decide first, and the balance after it. Nothing is saved until
// Import is pressed; then everything is saved in one transaction.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, ChevronDown, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '../../app/components/common/ConfirmDialog';
import { errorMessage } from '../../lib/api';
import { formatDate } from '../../utils/dateTime';
import { addCategory, importEntries, type ImportEntryInput, type LedgerCategory, type LedgerYear } from '../api';
import { monthSpan, orderedCategories } from '../calc';
import { useCashLedger } from '../CashLedgerContext';
import {
  buildImport, describeColumns, FIELD_LABELS, fileStart, findLedgerMatches, guessHeader, headerProblem, HEADER_SEARCH_ROWS, leaveOutExisting, LEDGER_FIELDS, planImport,
  type ColumnRole, type ExistingEntry, type ImportChoices, type LedgerField, type SheetColumn, type WorkbookData,
} from '../excelImport';
import { centsOf, centsToText, formatAmount } from '../money';
import { num } from '../ui';
import { BalanceSum, card, cardPadding, cell, cellHead, countOf, entriesText, greenButton, heading, muted, Notice, outlineButton, textButton, title } from './parts';
import type { ImportedNotice } from './YearSection';

const FIRST_ENTRIES = 8;
const FIRST_CATEGORIES = 3;
const selectBox = 'min-h-11 max-w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-normal text-[#1b211a] focus:outline-none focus:ring-2 focus:ring-[#33742a]';
const checkbox = 'h-5 w-5 shrink-0 accent-[#33742a]';
const checkLabel = 'inline-flex min-h-11 items-center gap-2 text-sm text-[#1b211a]';

export interface SheetLayout { sheet: string; headerRow: number; roles: Map<number, ColumnRole> }
export const layoutOf = ({ sheetName, headerRow }: { sheetName: string; headerRow: number }): SheetLayout => ({ sheet: sheetName, headerRow, roles: new Map() });
const emptyChoices = (): ImportChoices => ({ addFromReceipts: new Set(), useReceiptsVersion: new Set(), columnMap: new Map() });
const cleanHeader = (header: string) => header.replace(/\s+/g, ' ').trim();

export function ImportReview({ book, initialLayout, initialShowColumns, year, ready, onCancel, onImported, reloadImports }: {
  book: WorkbookData; initialLayout: SheetLayout; initialShowColumns: boolean; year: LedgerYear;
  /** False while another year is loading. */
  ready: boolean;
  onCancel: () => void; onImported: (notice: ImportedNotice) => void; reloadImports: () => Promise<void>;
}) {
  const { categories, entries: ledger, refresh, refreshCategories } = useCashLedger();
  const [layout, setLayout] = useState(initialLayout);
  const [choices, setChoices] = useState<ImportChoices>(emptyChoices);
  // null until ticked or unticked: then it is on while the year has no entries.
  const [beginningChoice, setBeginningChoice] = useState<boolean | null>(null);
  // Entries like one already in the ledger, ticked to be added all the same (by their row).
  const [addAnyway, setAddAnyway] = useState<Set<string>>(new Set());
  const [showColumns, setShowColumns] = useState(initialShowColumns);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const top = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    top.current?.focus();
    top.current?.scrollIntoView({ block: 'nearest' });
    return () => { mounted.current = false; };
  }, []);

  const matches = useMemo(() => findLedgerMatches(book, categories), [book, categories]);
  const { plan, problem } = useMemo(() => {
    try {
      return { plan: planImport(book, year.year, { ...layout, categories }), problem: null };
    } catch (reason) {
      return { plan: null, problem: errorMessage(reason, 'Unable to read the sheet.') };
    }
  }, [book, layout, categories, year.year]);
  // Everything in the file, then only what the ledger does not have yet.
  const whole = useMemo(() => (plan ? buildImport(plan, categories, choices) : null), [plan, categories, choices]);
  const { result, existing } = useMemo(() => (whole ? leaveOutExisting(whole, ledger, addAnyway) : { result: null, existing: [] as ExistingEntry[] }), [whole, ledger, addAnyway]);

  const yearBeginning = centsOf(year.beginningBalance);
  const start = useMemo(() => (plan && whole ? fileStart(plan, whole.entries, ledger, yearBeginning) : null), [plan, whole, ledger, yearBeginning]);
  // A file that goes on from earlier entries begins with their balance: never the year's beginning balance.
  const continues = start?.continues ?? false;
  const setBeginning = !continues && (beginningChoice ?? (plan !== null && plan.beginningCents !== null && plan.beginningCents !== yearBeginning && year.entryCount === 0));
  const beginning = plan && setBeginning && plan.beginningCents !== null ? plan.beginningCents : yearBeginning;
  // The whole file by itself, to compare with the sheet's last balance; the year's card below counts the ledger's entries and the new ones.
  const fileBeginning = continues ? plan?.beginningCents ?? start?.ledgerCents ?? beginning : beginning;
  const fileEnding = whole ? fileBeginning + whole.debit - whole.credit : 0;
  const yearReceipts = centsOf(year.receipts) + (result?.debit ?? 0);
  const yearDisbursements = centsOf(year.disbursements) + (result?.credit ?? 0);
  // Nothing to preview until some amounts are read.
  const hasPreview = result !== null && plan !== null && (result.entries.length > 0 || existing.length > 0 || result.unresolved.length > 0 || plan.errors.length > 0);
  const blocked = !plan || !result || plan.errors.length > 0 || result.unresolved.length > 0 || result.entries.length === 0 || year.isClosed;
  const blockedReason = !blocked ? null : year.isClosed ? `${year.year} is closed. Reopen it to import.`
    : plan?.errors.length ? 'Fix the problems below in the Excel file, or change its columns, first.'
      : result?.unresolved.length ? 'Choose a category for every column first.'
        : existing.length ? `Everything in this file is already in ${year.year}.` : 'Set the columns below first.';
  const count = result?.entries.length ?? 0;
  const sheetGap = plan?.sheetEnding ? plan.sheetEnding.cents - fileEnding : 0;
  const differences = plan ? plan.onlyInReceipts.length + plan.amountDiffers.length + plan.noAmount.length : 0;

  const chooseSheet = (sheet: string) => {
    const match = matches.find((item) => item.sheetName === sheet);
    setLayout(layoutOf(match ?? guessHeader(book, categories, sheet)));
    setChoices(emptyChoices());
    setBeginningChoice(null);
    setAddAnyway(new Set());
    setShowColumns(!match);
  };
  const setRole = (col: number, role: ColumnRole) => setLayout((current) => {
    const roles = new Map(current.roles);
    // Date, Particulars... are one column each: the column that had it by hand gives it up.
    if (typeof role === 'string' && role !== 'skip') for (const [other, held] of roles) if (held === role) roles.set(other, 'skip');
    return { ...current, roles: roles.set(col, role) };
  });
  const toggle = (set: 'addFromReceipts' | 'useReceiptsVersion', key: string, on: boolean) => setChoices((current) => {
    const next = new Set(current[set]);
    if (on) next.add(key); else next.delete(key);
    return { ...current, [set]: next };
  });

  const createMissingCategory = async (header: string, type: 'income' | 'expense') => {
    try {
      await addCategory(type, cleanHeader(header));
      await refreshCategories();
      toast.success(`${cleanHeader(header)} added as a category.`);
    } catch (reason) {
      toast.error(errorMessage(reason, 'Unable to add the category.'));
    }
  };

  const save = async () => {
    if (!plan || !result || blocked) return;
    const message = `Import ${entriesText(count)} into ${year.year}${year.entryCount ? `, next to its ${entriesText(year.entryCount)}? Those stay as they are.` : '?'} `
      + `They are saved all together, and the whole import can be undone afterwards.`;
    if (!(await confirmAction(message, { confirmLabel: 'Import' }))) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await importEntries(year.id, {
        fileName: plan.fileName,
        beginningBalance: setBeginning && plan.beginningCents !== null ? centsToText(plan.beginningCents) : undefined,
        entries: result.entries,
        summary: {
          ledgerSheet: plan.ledgerSheet.trim(), headerRow: plan.headerRow, receiptsSheet: plan.receiptsSheet?.trim() ?? null,
          addedFromCashReceipts: [...choices.addFromReceipts], cashReceiptsVersion: [...choices.useReceiptsVersion],
          sheetEndingBalance: plan.sheetEnding ? centsToText(plan.sheetEnding.cents) : null, systemEndingBalance: centsToText(beginning + yearReceipts - yearDisbursements),
          leftOutAlreadyInLedger: whole ? whole.entries.length - result.entries.length : 0,
        },
      });
      // It is saved: a failed reload must not look like a failed import.
      await Promise.all([refresh(), reloadImports()]).catch(() => { toast.error('It was imported, but the page could not refresh. Reload the page to see it.'); });
      if (mounted.current) onImported({ yearId: year.id, year: year.year, count: saved.data.entryCount, fileName: plan.fileName });
      else toast.success(saved.message ?? 'Imported.');
    } catch (reason) {
      const failed = errorMessage(reason, 'Unable to import.');
      setSaveError(failed);
      if (!mounted.current) toast.error(failed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 ref={top} tabIndex={-1} className={`${title} focus:outline-none`}>Check before you import</h2>
          <p className="break-words text-sm font-semibold text-[#1b211a]">{book.fileName}</p>
          <p className={muted}>Nothing is saved yet.</p>
        </div>
        <div className="flex shrink-0 flex-col gap-1 sm:items-end">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onCancel} disabled={saving} className={outlineButton}>Cancel</button>
            <button type="button" onClick={() => void save()} disabled={blocked || saving || !ready} aria-describedby={blockedReason ? 'ledger-import-blocked' : undefined} className={`${greenButton} flex-1 sm:flex-none`}><Upload className="h-4 w-4" />{saving ? 'Importing…' : `Import ${entriesText(count)}`}</button>
          </div>
          {blockedReason && <p id="ledger-import-blocked" className="max-w-xs text-sm text-[#a32517] sm:text-right">{blockedReason}</p>}
        </div>
      </div>
      {saveError && <Notice tone="error">Nothing was imported. {saveError}</Notice>}

      {hasPreview && plan && (
        <section className={`${card} ${cardPadding} space-y-4`} aria-label={`${year.year} after this import`}>
          <div>
            <h3 className={heading}>{year.year} after this import</h3>
            {year.entryCount > 0 && <p className={`${muted} mt-1`}>Counts the {entriesText(year.entryCount)} already in {year.year} too.</p>}
          </div>
          <BalanceSum beginning={beginning} receipts={yearReceipts} disbursements={yearDisbursements} ending={beginning + yearReceipts - yearDisbursements} />
          {continues && start && plan.beginningCents !== null && (start.agrees
            ? <p className="flex items-start gap-2 text-sm text-[#33742a]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />The file goes on from the ledger: it begins with {formatAmount(plan.beginningCents)} (cell {plan.beginningCell}), the ledger&apos;s balance before the file&apos;s first entry on {formatDate(start.date!, true)}.</p>
            : <Notice tone="warning">The file begins with {formatAmount(plan.beginningCents)} (cell {plan.beginningCell}), but the ledger&apos;s balance before the file&apos;s first entry on {formatDate(start.date!, true)} is {formatAmount(start.ledgerCents)}, a difference of {formatAmount(Math.abs(plan.beginningCents - start.ledgerCents))}. The ledger goes on from its own balance. Check that no entry is missing before that date.</Notice>)}
          {!continues && plan.beginningCents !== null && plan.beginningCents !== yearBeginning && (
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input type="checkbox" checked={setBeginning} disabled={saving} onChange={(event) => setBeginningChoice(event.target.checked)} className={`${checkbox} mt-0.5`} />
              <span>
                <span className="block font-semibold text-[#1b211a]">Set the beginning balance to {formatAmount(plan.beginningCents)}</span>
                <span className="block font-normal text-[#51594f]">Taken from cell {plan.beginningCell} of the sheet. It is {formatAmount(yearBeginning)} now.</span>
              </span>
            </label>
          )}
          {!continues && plan.beginningCents !== null && plan.beginningCents === yearBeginning && (
            <p className="flex items-start gap-2 text-sm text-[#33742a]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />The beginning balance, {formatAmount(yearBeginning)}, is the same as cell {plan.beginningCell} of the sheet.</p>
          )}
        </section>
      )}

      <section className={`${card} ${cardPadding} space-y-4`} aria-label="What the file contains">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className={heading}>{plan ? `${entriesText(count)} from ${countOf(plan.rows.length, 'row', 'rows')}` : 'The columns are not set yet'}</h3>
            {result && count > 0 && <p className={`${muted} mt-1`}>{countOf(result.receipts, 'receipt', 'receipts')} and {countOf(result.disbursements, 'disbursement', 'disbursements')}</p>}
          </div>
          <div className="flex min-w-0 flex-wrap items-end gap-3">
            {book.sheetNames.length > 1 && (
              <label className="block min-w-0 text-sm font-semibold text-[#1b211a]">Sheet
                <select value={layout.sheet} onChange={(event) => chooseSheet(event.target.value)} className={`${selectBox} mt-1 block`}>
                  {book.sheetNames.map((name) => <option key={name} value={name}>{name.trim()}{matches.some((match) => match.sheetName === name) ? '' : ' (no ledger headers)'}</option>)}
                </select>
              </label>
            )}
            <button type="button" onClick={() => setShowColumns((shown) => !shown)} aria-expanded={showColumns} className={outlineButton}>{showColumns ? 'Hide the columns' : 'Check the columns'}</button>
          </div>
        </div>
        {hasPreview && plan && (plan.receiptsSheet
          ? differences > 0
            ? <p className="text-sm text-amber-900">Compared with the &ldquo;{plan.receiptsSheet.trim()}&rdquo; sheet ({countOf(plan.receipts.length, 'receipt', 'receipts')}): {countOf(differences, 'difference', 'differences')} to check below.</p>
            : <p className="flex items-start gap-2 text-sm text-[#33742a]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />Compared with the &ldquo;{plan.receiptsSheet.trim()}&rdquo; sheet ({countOf(plan.receipts.length, 'receipt', 'receipts')}): every OR# agrees.</p>
          : <p className={muted}>There is no &ldquo;Cash receipts&rdquo; sheet in this file, so there is nothing to compare.</p>)}
        {matches.length > 1 && <Notice tone="warning">{matches.length} sheets have the ledger headers: {matches.map((match) => `"${match.sheetName.trim()}"`).join(', ')}. Make sure the right one is chosen.</Notice>}
        {!matches.some((match) => match.sheetName === layout.sheet) && <HeaderProblem book={book} categories={categories} />}
        {problem && <Notice tone="warning">{problem} Set it in the columns below.</Notice>}
        {plan && !hasPreview && <Notice tone="info">No amounts to import yet. Under &ldquo;Holds&rdquo;, give each column of amounts its category.</Notice>}
        {showColumns && (
          <ColumnTable
            columns={describeColumns(book, layout.sheet, layout.headerRow, layout.roles, categories)}
            rowCount={book.sheets[layout.sheet]?.length ?? 0} headerRow={layout.headerRow} categories={categories}
            onHeaderRow={(headerRow) => setLayout((current) => ({ ...current, headerRow, roles: new Map() }))} onRole={setRole}
          />
        )}
      </section>

      {hasPreview && plan && result && (
        <>
          {plan.errors.map((error) => <Notice key={error} tone="error">{error}</Notice>)}
          {plan.sheetYear !== null && plan.sheetYear !== year.year && (
            <Notice tone="warning">The sheet &ldquo;{plan.ledgerSheet.trim()}&rdquo; is for {plan.sheetYear} but the year selected is {year.year}. Every date is put into {year.year}. Choose the right year at the top if this is not what you want.</Notice>
          )}
          {ledger.length > 0 && (
            <Notice tone="info">
              {year.year} has {entriesText(ledger.length)} now ({monthSpan(ledger.map((entry) => entry.entryDate))}), and they stay as they are.
              {' '}{count > 0 ? <>This import adds {entriesText(count)} to them ({monthSpan(result.entries.map((entry) => entry.entryDate))}).</> : <>This file has nothing new to add.</>}
            </Notice>
          )}
          {plan.unnamed.length > 0 && <Notice tone="warning">Column {plan.unnamed.join(', ')} {plan.unnamed.length === 1 ? 'has' : 'have'} numbers but no header, so {plan.unnamed.length === 1 ? 'it is' : 'they are'} not imported. Give {plan.unnamed.length === 1 ? 'it' : 'them'} a category under &ldquo;Check the columns&rdquo; if needed.</Notice>}

          {/* Headers that match no category */}
          {result.unresolved.length > 0 && (
            <Block title="Columns that match no category" tone="error">
              <p className={`${muted} mb-3`}>Choose the category for each, or add it as a new category. The import waits until every column with amounts has one.</p>
              <ul className="space-y-3">
                {result.unresolved.map((column) => (
                  <li key={column.key} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold">&ldquo;{column.header}&rdquo;</span><span className="text-[13px] text-[#51594f]">({column.type}, {column.where.join(', ')})</span>
                    <select
                      value=""
                      onChange={(event) => {
                        const role = readRole(event.target.value);
                        if (column.col !== null) setRole(column.col, role);
                        else setChoices((current) => ({ ...current, columnMap: new Map(current.columnMap).set(column.key, Number(role)) }));
                      }}
                      className={selectBox}
                      aria-label={`Category for ${column.header}`}
                    >
                      <option value="" disabled>Choose a category…</option>
                      {column.col !== null && <option value="skip">Leave this column out</option>}
                      <CategoryOptions categories={categories} types={column.col !== null ? ['income', 'expense'] : ['income']} />
                    </select>
                    <button type="button" onClick={() => void createMissingCategory(column.header, column.type)} className={outlineButton}>Add &ldquo;{cleanHeader(column.header)}&rdquo; as a category</button>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {existing.length > 0 && <AlreadyThere existing={existing} yearNumber={year.year} addAnyway={addAnyway} onAddAnyway={(source, on) => setAddAnyway((current) => { const next = new Set(current); if (on) next.add(source); else next.delete(source); return next; })} />}

          {/* Cash receipts comparison: what differs, and which version to keep */}
          {plan.receiptsSheet && differences > 0 && (
            <Block title={`Differences with "${plan.receiptsSheet.trim()}" (${differences})`} tone="warning">
              <p className={`${muted} mb-3`}>The ledger sheet&apos;s version is imported unless you tick the Cash receipts version.</p>

              {plan.onlyInReceipts.length > 0 && (
                <SubBlock title={`OR#s on Cash receipts but not on the ledger sheet (${plan.onlyInReceipts.length})`}>
                  <label className={checkLabel}>
                    <input type="checkbox" className={checkbox}
                      checked={plan.onlyInReceipts.every((receipt) => choices.addFromReceipts.has(receipt.orNo.toUpperCase()))}
                      onChange={(event) => setChoices((current) => ({ ...current, addFromReceipts: event.target.checked ? new Set(plan.onlyInReceipts.map((receipt) => receipt.orNo.toUpperCase())) : new Set() }))} />
                    Add them all
                  </label>
                  <SimpleTable head={['Add', 'OR#', 'Date', 'Particulars', 'Amount']} rows={plan.onlyInReceipts.map((receipt) => [
                    <label key="c" className="inline-flex min-h-11 min-w-11 items-center"><input type="checkbox" className={checkbox} checked={choices.addFromReceipts.has(receipt.orNo.toUpperCase())} onChange={(event) => toggle('addFromReceipts', receipt.orNo.toUpperCase(), event.target.checked)} aria-label={`Add OR# ${receipt.orNo}`} /></label>,
                    receipt.orNo, formatDate(receipt.date, true), receipt.particulars, formatAmount(receipt.total),
                  ])} amountColumn={4} />
                </SubBlock>
              )}

              {plan.amountDiffers.length > 0 && (
                <SubBlock title={`OR#s whose amount differs (${plan.amountDiffers.length})`}>
                  <SimpleTable head={['OR#', 'Ledger sheet', 'Cash receipts', 'Keep']} rows={plan.amountDiffers.map(({ row, receipt, ledgerCents }) => {
                    const key = receipt.orNo.toUpperCase();
                    const useReceipt = choices.useReceiptsVersion.has(key);
                    return [
                      row.orNo ?? '',
                      `${formatAmount(ledgerCents)} · ${row.particulars}, ${formatDate(row.date, true)} (row ${row.sheetRow})`,
                      `${formatAmount(receipt.total)} · ${receipt.particulars}, ${formatDate(receipt.date, true)} (row ${receipt.sheetRow})`,
                      <span key="k" role="radiogroup" aria-label={`Version of OR# ${row.orNo} to keep`} className="flex flex-wrap gap-x-4">
                        <label className={checkLabel}><input type="radio" name={`keep-${key}`} checked={!useReceipt} onChange={() => toggle('useReceiptsVersion', key, false)} className={checkbox} />Ledger</label>
                        <label className={checkLabel}><input type="radio" name={`keep-${key}`} checked={useReceipt} onChange={() => toggle('useReceiptsVersion', key, true)} className={checkbox} />Cash receipts</label>
                      </span>,
                    ];
                  })} />
                </SubBlock>
              )}

              {plan.noAmount.length > 0 && (
                <SubBlock title={`Ledger rows with an OR# but no amount (${plan.noAmount.length})`}>
                  <SimpleTable head={['Row', 'OR#', 'Particulars', 'Cash receipts', '']} rows={plan.noAmount.map(({ row, receipt }) => [
                    String(row.sheetRow), row.orNo ?? '', `${row.particulars}, ${formatDate(row.date, true)}`,
                    receipt ? `${formatAmount(receipt.total)} (row ${receipt.sheetRow})` : row.cancelled ? 'Cancelled' : 'Not there either',
                    receipt
                      ? <label key="u" className={checkLabel}><input type="checkbox" className={checkbox} checked={choices.useReceiptsVersion.has(receipt.orNo.toUpperCase())} onChange={(event) => toggle('useReceiptsVersion', receipt.orNo.toUpperCase(), event.target.checked)} />Import the Cash receipts amount</label>
                      : <span key="n" className="text-[13px] text-[#51594f]">Not imported (no amount){row.cancelled ? '; it shows under Missing OR#' : ''}</span>,
                  ])} />
                </SubBlock>
              )}
            </Block>
          )}

          {/* Where the sheet's own figures went wrong */}
          {(plan.typedMismatch.length > 0 || plan.balanceBreaks.length > 0 || plan.rows.some((row) => row.dateNote) || sheetGap !== 0) && (
            <Block title="Where the Excel sheet's own figures differ" tone="info">
              {plan.sheetEnding && (
                <p className="mb-2 text-sm text-[#1b211a]">
                  The sheet&apos;s last balance ({plan.sheetEnding.cell}) is <strong className="tabular-nums">{formatAmount(plan.sheetEnding.cents)}</strong>; added up from the category amounts it is
                  {' '}<strong className="tabular-nums">{formatAmount(fileEnding)}</strong>{sheetGap !== 0 ? <> (difference <strong className="tabular-nums">{formatAmount(sheetGap)}</strong>)</> : ' (the same)'}. The system uses the category amounts.
                </p>
              )}
              <ul className="max-h-72 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-[#1b211a]">
                {plan.balanceBreaks.map((item) => (
                  <li key={`b${item.sheetRow}`}>Row {item.sheetRow}: the sheet&apos;s Balance moves {item.jump > 0 ? 'up' : 'down'} by {formatAmount(Math.abs(item.jump))} more than the amounts of the row (its formula or Debit/Credit cell).</li>
                ))}
                {plan.typedMismatch.map((item) => (
                  <li key={`t${item.sheetRow}${item.column}`}>Row {item.sheetRow}: {item.column} is {formatAmount(item.typed)} but its category columns add up to {formatAmount(item.categories)}.</li>
                ))}
                {plan.rows.filter((row) => row.dateNote).map((row) => <li key={`d${row.sheetRow}`}>Row {row.sheetRow} ({row.particulars}): {row.dateNote}</li>)}
              </ul>
            </Block>
          )}

          {plan.skipped.length > 0 && (
            <Block title={`Rows left out (${plan.skipped.length})`} tone="info">
              <ul className="max-h-72 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-[#51594f]">{plan.skipped.map((item) => <li key={item.sheetRow}>Row {item.sheetRow}: {item.text} ({item.reason})</li>)}</ul>
            </Block>
          )}

          {count > 0 && <EntriesCard entries={result.entries} categories={categories} />}
          {count > 0 && <CategoryTotals byCategory={result.byCategory} categories={categories} />}
        </>
      )}
    </div>
  );
}

/** The file's entries that are in the ledger already: left out, so nothing is counted twice. */
function AlreadyThere({ existing, yearNumber, addAnyway, onAddAnyway }: { existing: ExistingEntry[]; yearNumber: number; addAnyway: Set<string>; onAddAnyway: (source: string, on: boolean) => void }) {
  const of = (match: ExistingEntry['match']) => existing.filter((item) => item.match === match);
  const [same, differs, alike] = [of('same'), of('differs'), of('alike')];
  const total = (entry: Pick<ImportEntryInput, 'lines'>) => formatAmount(entry.lines.reduce((sum, line) => sum + centsOf(line.amount), 0));
  const number = (entry: Pick<ImportEntryInput, 'orNo' | 'cvNo'>) => (entry.orNo ? `OR# ${entry.orNo}` : entry.cvNo ? `CV# ${entry.cvNo}` : '-');
  const leftOut = existing.filter((item) => !(item.match === 'alike' && addAnyway.has(item.entry.source))).length;
  return (
    <Block title={`Already in ${yearNumber}, not added again (${leftOut})`} tone={differs.length ? 'warning' : 'info'}>
      {same.length > 0 && <p className={`${muted} mb-3`}>{entriesText(same.length)} {same.length === 1 ? 'has' : 'have'} an OR# or CV# that is in the ledger with the same date and amount.</p>}
      {differs.length > 0 && (
        <SubBlock title={`Same OR# or CV#, but another date or amount (${differs.length})`}>
          <p className={`${muted} mb-2`}>The ledger&apos;s entry is kept. If the file has a different entry here, correct its number in the Excel file and choose the file again.</p>
          <div className="max-h-72 overflow-auto">
            <SimpleTable head={['Number', 'In the file', 'In the ledger']} rows={differs.map(({ entry, ledger }) => [
              number(entry), `${total(entry)} · ${entry.particulars}, ${formatDate(entry.entryDate, true)} (${entry.source})`, `${total(ledger)} · ${ledger.particulars}, ${formatDate(ledger.entryDate, true)}`,
            ])} />
          </div>
        </SubBlock>
      )}
      {alike.length > 0 && (
        <SubBlock title={`Same date, particulars, categories and amounts (${alike.length})`}>
          <p className={`${muted} mb-2`}>Tick one only if it really happened twice.</p>
          <div className="max-h-72 overflow-auto">
            <SimpleTable head={['Add anyway', 'Date', 'Particulars', 'Number', 'Amount']} rows={alike.map(({ entry }) => [
              <label key="c" className="inline-flex min-h-11 min-w-11 items-center"><input type="checkbox" className={checkbox} checked={addAnyway.has(entry.source)} onChange={(event) => onAddAnyway(entry.source, event.target.checked)} aria-label={`Add ${entry.particulars}, ${entry.source}, anyway`} /></label>,
              formatDate(entry.entryDate, true), entry.particulars, number(entry), total(entry),
            ])} amountColumn={4} />
          </div>
        </SubBlock>
      )}
    </Block>
  );
}

function EntriesCard({ entries, categories }: { entries: ImportEntryInput[]; categories: LedgerCategory[] }) {
  const [showAll, setShowAll] = useState(false);
  const names = useMemo(() => new Map(categories.map((category) => [category.id, category.name])), [categories]);
  const shown = showAll ? entries : entries.slice(0, FIRST_ENTRIES);
  return (
    <section className={card} aria-labelledby="ledger-import-entries">
      <h3 id="ledger-import-entries" className={`${heading} ${cardPadding} !pb-3`}>Entries to import</h3>
      <div className="max-h-[70vh] overflow-auto border-t border-gray-200" tabIndex={0} role="region" aria-labelledby="ledger-import-entries">
        <table className="w-full min-w-[41rem] border-separate border-spacing-0 [&_td]:px-2 [&_th]:px-2 [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4">
          <thead className="sticky top-0 z-10">
            <tr>{['Date', 'Particulars', 'OR#', 'CV#', 'Categories', 'Debit', 'Credit'].map((label) => <th key={label} scope="col" className={`${cellHead} ${label === 'Debit' || label === 'Credit' ? '!text-right' : ''}`}>{label}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map((entry, index) => {
              const total = formatAmount(entry.lines.reduce((sum, line) => sum + centsOf(line.amount), 0));
              return (
                <tr key={index} className="align-top">
                  <td className={`${cell} whitespace-nowrap`}>{formatDate(entry.entryDate, true)}</td>
                  <td className={cell}>{entry.particulars}</td>
                  <td className={cell}>{entry.orNo ?? ''}</td>
                  <td className={cell}>{entry.cvNo ?? ''}</td>
                  <td className={cell}><CategoryNames names={entry.lines.map((line) => names.get(line.categoryId) ?? `#${line.categoryId}`)} of={entry.particulars} /></td>
                  <td className={`${cell} ${num}`}>{entry.entryType === 'receipt' ? total : ''}</td>
                  <td className={`${cell} ${num}`}>{entry.entryType === 'disbursement' ? total : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {entries.length > FIRST_ENTRIES && (
        <div className="px-2 py-2 sm:px-3">
          <button type="button" onClick={() => setShowAll((all) => !all)} aria-expanded={showAll} className={textButton}>{showAll ? `Show the first ${FIRST_ENTRIES} only` : `Show all ${entriesText(entries.length)}`}</button>
        </div>
      )}
    </section>
  );
}

/** Semicolons between them: some category names have a comma. The first three, then the rest on request. */
function CategoryNames({ names, of }: { names: string[]; of: string }) {
  const [all, setAll] = useState(false);
  const more = names.length - FIRST_CATEGORIES;
  if (more <= 0) return <>{names.join('; ')}</>;
  return (
    <>
      {(all ? names : names.slice(0, FIRST_CATEGORIES)).join('; ')}{' '}
      <button type="button" onClick={() => setAll((shown) => !shown)} aria-expanded={all} aria-label={all ? `Show fewer categories of ${of}` : `and ${more} more categories of ${of}`} className="inline-flex min-h-11 items-center whitespace-nowrap rounded font-semibold text-[#33742a] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#33742a]">{all ? 'Show fewer' : `and ${more} more`}</button>
    </>
  );
}

function CategoryTotals({ byCategory, categories }: { byCategory: Map<number, number>; categories: LedgerCategory[] }) {
  return (
    <details className={`${card} group`}>
      <summary className={`${heading} flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#33742a] sm:px-5 [&::-webkit-details-marker]:hidden`}>Totals per category<ChevronDown className="h-5 w-5 text-[#51594f] transition-transform group-open:rotate-180" /></summary>
      <div className="grid gap-x-8 gap-y-4 px-4 pb-5 sm:px-5 md:grid-cols-2">
        {(['income', 'expense'] as const).map((type) => {
          const list = orderedCategories(categories, type).filter((category) => byCategory.get(category.id));
          const total = list.reduce((sum, category) => sum + (byCategory.get(category.id) ?? 0), 0);
          return (
            <table key={type} className="w-full self-start text-sm">
              <thead><tr><th scope="col" className="py-1.5 text-left text-[13px] font-semibold text-[#51594f]">{type === 'income' ? 'Income' : 'Expense'}</th><th scope="col" className="py-1.5 text-right text-[13px] font-semibold text-[#51594f]">Amount</th></tr></thead>
              <tbody>
                {list.map((category) => <tr key={category.id} className="border-t border-gray-100"><td className="py-1.5">{category.name}</td><td className={`py-1.5 ${num}`}>{formatAmount(byCategory.get(category.id) ?? 0)}</td></tr>)}
                <tr className="border-t border-gray-300 font-semibold"><td className="py-1.5">Total</td><td className={`py-1.5 ${num}`}>{formatAmount(total)}</td></tr>
              </tbody>
            </table>
          );
        })}
      </div>
    </details>
  );
}

/** A select's value as a role: a category's id, a field or "skip". */
const readRole = (value: string): ColumnRole => (/^\d+$/.test(value) ? Number(value) : value as LedgerField | 'skip');

function CategoryOptions({ categories, types }: { categories: LedgerCategory[]; types: Array<'income' | 'expense'> }) {
  return <>{types.map((type) => (
    <optgroup key={type} label={type === 'income' ? 'Income (receipts)' : 'Expense (disbursements)'}>
      {orderedCategories(categories, type).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
    </optgroup>
  ))}</>;
}

function HeaderProblem({ book, categories }: { book: WorkbookData; categories: LedgerCategory[] }) {
  const { expected, found } = headerProblem(book, categories);
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-[#a32517]">
      <p className="font-semibold">The ledger headers were not found{book.sheetNames.length > 1 ? ' on this sheet' : ''}. Set the header row and what each column holds below, or choose another file.</p>
      <p className="mt-1"><strong>Expected:</strong> {expected}</p>
      <p className="mt-1 font-semibold">Found:</p>
      <ul className="list-disc pl-5">{found.map((line) => <li key={line} className="break-words">{line}</li>)}</ul>
    </div>
  );
}

/** The sheet's columns with what each holds; everything recognized is filled in and can be changed. */
function ColumnTable({ columns, rowCount, headerRow, categories, onHeaderRow, onRole }: {
  columns: SheetColumn[]; rowCount: number; headerRow: number; categories: LedgerCategory[]; onHeaderRow: (row: number) => void; onRole: (col: number, role: ColumnRole) => void;
}) {
  return (
    <div className="space-y-2">
      <label className={checkLabel}>The headers are on row
        <select value={headerRow} onChange={(event) => onHeaderRow(Number(event.target.value))} className={selectBox}>
          {Array.from({ length: Math.max(1, headerRow, Math.min(HEADER_SEARCH_ROWS, rowCount)) }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
        </select>
      </label>
      <div className="max-h-96 overflow-auto rounded-xl border border-gray-200" tabIndex={0} role="region" aria-label="Columns of the sheet">
        <SimpleTable head={['Column', 'Header', 'First values', 'Holds']} rows={columns.map((column) => [
          column.letter, column.header || '(no header)', <span key="s" className="text-[13px] text-[#51594f]">{column.samples.join(' · ')}</span>,
          <select key="r" value={column.role ?? ''} onChange={(event) => onRole(column.col, readRole(event.target.value))} aria-label={`What column ${column.letter} holds`} className={`${selectBox} ${column.role === null ? '!border-[#a32517]' : ''}`}>
            <option value="" disabled>Choose…</option>
            <option value="skip">Not imported</option>
            {LEDGER_FIELDS.map((field) => <option key={field} value={field}>{FIELD_LABELS[field]}</option>)}
            <CategoryOptions categories={categories} types={['income', 'expense']} />
          </select>,
        ])} />
      </div>
    </div>
  );
}

function Block({ title: text, tone, children }: { title: string; tone: 'warning' | 'error' | 'info'; children: ReactNode }) {
  const border = { warning: '!border-amber-300', error: '!border-red-300', info: '' }[tone];
  return (
    <section className={`${card} ${border} ${cardPadding}`}>
      <h3 className={`${heading} mb-2`}>{text}</h3>
      {children}
    </section>
  );
}

function SubBlock({ title: text, children }: { title: string; children: ReactNode }) {
  return <div className="mb-5 last:mb-0"><h4 className="mb-1 text-sm font-semibold text-[#1b211a]">{text}</h4>{children}</div>;
}

function SimpleTable({ head, rows, amountColumn }: { head: string[]; rows: ReactNode[][]; amountColumn?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] text-sm">
        <thead><tr>{head.map((label, index) => <th key={index} scope="col" className={`${cellHead} ${index === amountColumn ? '!text-right' : ''}`}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{row.map((item, c) => <td key={c} className={`${cell} ${c === amountColumn ? num : ''}`}>{item}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
