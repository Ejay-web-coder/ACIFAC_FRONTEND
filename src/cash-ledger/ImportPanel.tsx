// Import from Excel: reads the workbook in the browser, finds the ledger sheet by
// its headers (or lets the person set the columns), shows what would be imported
// and what to decide first, then sends it all to be saved in one transaction. An
// import can be undone as a whole, and deleted from the list.
import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Info, RotateCcw, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '../app/components/common/ConfirmDialog';
import { errorMessage } from '../lib/api';
import { formatDate, formatDateTime } from '../utils/dateTime';
import { addCategory, deleteImport, fetchImports, importEntries, undoImport, type LedgerCategory, type LedgerImport } from './api';
import { useLiveRefresh } from '../lib/liveUpdates';
import { useCashLedger } from './CashLedgerContext';
import { orderedCategories } from './calc';
import {
  buildImport, describeColumns, FIELD_LABELS, findLedgerMatches, findLedgerSheet, guessHeader, headerProblem, HEADER_SEARCH_ROWS, LEDGER_FIELDS, planImport, readWorkbookFile,
  type ColumnRole, type ImportChoices, type LedgerField, type SheetColumn, type WorkbookData,
} from './excelImport';
import { centsOf, centsToText, formatAmount } from './money';
import { num, primaryButton, secondaryButton, smallButton } from './ui';

const card = 'rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]';
const selectBox = 'rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm font-normal text-gray-900';
interface SheetLayout { sheet: string; headerRow: number; roles: Map<number, ColumnRole> }
const layoutOf = ({ sheetName, headerRow }: { sheetName: string; headerRow: number }): SheetLayout => ({ sheet: sheetName, headerRow, roles: new Map() });
const emptyChoices = (): ImportChoices => ({ addFromReceipts: new Set(), useReceiptsVersion: new Set(), columnMap: new Map() });

export function ImportPanel() {
  const { year, categories, refresh, refreshCategories } = useCashLedger();
  const [book, setBook] = useState<WorkbookData | null>(null);
  const [layout, setLayout] = useState<SheetLayout>({ sheet: '', headerRow: 1, roles: new Map() });
  const [choices, setChoices] = useState<ImportChoices>(emptyChoices);
  // null until ticked or unticked: then it is on while the year has no entries.
  const [beginningChoice, setBeginningChoice] = useState<boolean | null>(null);
  const [showColumns, setShowColumns] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imports, setImports] = useState<LedgerImport[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);

  const loadImports = async () => {
    if (!year) return;
    try { setImports(await fetchImports(year.id)); } catch { setImports([]); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void loadImports(); }, [year?.id]);
  useLiveRefresh(['cash_ledger'], () => { void loadImports(); });

  const matches = useMemo(() => (book ? findLedgerMatches(book, categories) : []), [book, categories]);
  const yearNumber = year?.year ?? 0;
  const { plan, problem } = useMemo(() => {
    if (!book) return { plan: null, problem: null };
    try {
      return { plan: planImport(book, yearNumber, { ...layout, categories }), problem: null };
    } catch (reason) {
      return { plan: null, problem: errorMessage(reason, 'Unable to read the sheet.') };
    }
  }, [book, layout, categories, yearNumber]);
  const result = useMemo(() => (plan ? buildImport(plan, categories, choices) : null), [plan, categories, choices]);
  if (!year) return null;
  const yearBeginning = centsOf(year.beginningBalance);
  const setBeginning = beginningChoice ?? (plan !== null && plan.beginningCents !== null && plan.beginningCents !== yearBeginning && year.entryCount === 0);
  const beginning = plan && setBeginning && plan.beginningCents !== null ? plan.beginningCents : yearBeginning;
  const ending = result ? beginning + result.debit - result.credit : 0;
  // Nothing to preview until some amounts are read.
  const hasPreview = result !== null && plan !== null && (result.entries.length > 0 || result.unresolved.length > 0 || plan.errors.length > 0);
  const blocked = !plan || !result || plan.errors.length > 0 || result.unresolved.length > 0 || result.entries.length === 0 || year.isClosed;

  const closeFile = () => {
    setBook(null);
    setFileError(null);
    setChoices(emptyChoices());
    setBeginningChoice(null);
    setShowColumns(false);
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setReading(true);
    closeFile();
    try {
      const next = await readWorkbookFile(file);
      if (!next.sheetNames.some((name) => next.sheets[name]?.length)) throw new Error(`"${file.name}" has no cells to read.`);
      const found = findLedgerMatches(next, categories);
      const preferred = findLedgerSheet(found.map((match) => match.sheetName));
      setBook(next);
      setLayout(layoutOf(found.find((match) => match.sheetName === preferred) ?? found[0] ?? guessHeader(next, categories)));
      setShowColumns(!found.length);
    } catch (reason) {
      const message = errorMessage(reason, 'Unable to read the file.');
      setFileError(`${file.name}: ${message}`);
      toast.error(message);
    } finally {
      // Emptied, so choosing the same file again counts as a change.
      input.value = '';
      setReading(false);
    }
  };

  const chooseSheet = (sheet: string) => {
    const match = matches.find((item) => item.sheetName === sheet);
    setLayout(layoutOf(match ?? guessHeader(book!, categories, sheet)));
    setChoices(emptyChoices());
    setBeginningChoice(null);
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

  const remove = async (item: LedgerImport) => {
    const name = item.fileName ?? 'the Excel file';
    const edited = item.editedCount ? ` ${item.editedCount} of them were changed since; those changes go too.` : '';
    const message = item.undoneAt
      ? `Delete the record of ${name} (${formatDateTime(item.importedAt)})? It was already undone, so no entries are removed. The Excel file itself is not touched.`
      : `Delete the import of ${name} (${formatDateTime(item.importedAt)})? Its ${item.remainingCount} entries are removed from ${year.year} and the balances are added up again.${edited} Entries typed in by hand stay, and the Excel file itself is not touched. This cannot be reversed.`;
    if (!(await confirmAction(message, { confirmLabel: 'Delete', danger: true }))) return;
    try {
      const response = await deleteImport(item.id);
      toast.success(response.message ?? 'Import deleted.');
      await Promise.all([refresh(), loadImports()]);
    } catch (reason) {
      toast.error(errorMessage(reason, 'Unable to delete the import.'));
    }
  };

  const createMissingCategory = async (header: string, type: 'income' | 'expense') => {
    try {
      await addCategory(type, header.replace(/\s+/g, ' ').trim());
      await refreshCategories();
      toast.success(`${header} added as a category.`);
    } catch (reason) {
      toast.error(errorMessage(reason, 'Unable to add the category.'));
    }
  };

  const save = async () => {
    if (!plan || !result || blocked) return;
    const message = `Import ${result.entries.length} entries into ${year.year}${year.entryCount ? `, next to its ${year.entryCount} entries` : ''}? `
      + `They are saved all together, and the whole import can be undone afterwards.`;
    if (!(await confirmAction(message, { confirmLabel: 'Import' }))) return;
    setSaving(true);
    try {
      const saved = await importEntries(year.id, {
        fileName: plan.fileName,
        beginningBalance: setBeginning && plan.beginningCents !== null ? centsToText(plan.beginningCents) : undefined,
        entries: result.entries,
        summary: {
          ledgerSheet: plan.ledgerSheet.trim(), headerRow: plan.headerRow, receiptsSheet: plan.receiptsSheet?.trim() ?? null,
          addedFromCashReceipts: [...choices.addFromReceipts], cashReceiptsVersion: [...choices.useReceiptsVersion],
          sheetEndingBalance: plan.sheetEnding ? centsToText(plan.sheetEnding.cents) : null, systemEndingBalance: centsToText(ending),
        },
      });
      toast.success(saved.message ?? 'Imported.');
      closeFile();
      await Promise.all([refresh(), loadImports()]);
    } catch (reason) {
      toast.error(errorMessage(reason, 'Unable to import.'));
    } finally {
      setSaving(false);
    }
  };

  const undo = async (item: LedgerImport) => {
    const edited = item.editedCount ? ` ${item.editedCount} of them were changed since; those changes go too.` : '';
    if (!(await confirmAction(`Undo the import of ${item.fileName ?? 'the Excel file'}? Its ${item.remainingCount} entries are removed.${edited} Entries typed in by hand stay.`, { confirmLabel: 'Undo import', danger: true }))) return;
    try {
      const response = await undoImport(item.id);
      toast.success(response.message ?? 'Import undone.');
      await Promise.all([refresh(), loadImports()]);
    } catch (reason) {
      toast.error(errorMessage(reason, 'Unable to undo the import.'));
    }
  };

  const categoryName = (id: number) => categories.find((category) => category.id === id)?.name ?? `#${id}`;
  const sheetGap = plan?.sheetEnding ? plan.sheetEnding.cents - ending : 0;

  return (
    <section id="import" className={`${card} scroll-mt-4`}>
      <header className="border-b border-gray-100 px-4 py-3 sm:px-5">
        <h2 className="text-base font-semibold text-gray-900">Import from Excel</h2>
        <p className="text-sm text-gray-500">
          Any .xlsx or .xls file with the ledger&apos;s headers, whatever its name (a &ldquo;Cash receipts&rdquo; sheet in it is compared). Its Debit, Credit, Balance and total cells are not imported:
          the system adds everything up from the category amounts. Nothing is saved until you press Import.
        </p>
      </header>

      <div className="space-y-4 p-4 sm:p-5">
        {year.isClosed && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{year.year} is closed. Reopen it to import.</p>}
        <label className={`${secondaryButton} cursor-pointer`}>
          <FileUp className="h-4 w-4" />{reading ? 'Reading…' : 'Choose the Excel file'}
          <input type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" onChange={(event) => void onFile(event)} className="sr-only" disabled={reading || year.isClosed} />
        </label>

        {fileError && <Notice tone="error">{fileError}</Notice>}

        {book && (
          <div className="space-y-3 rounded-xl border border-gray-200 p-3">
            <div className="flex flex-wrap items-end gap-3">
              <p className="mr-auto self-center text-sm font-semibold text-gray-900">{book.fileName}</p>
              {(book.sheetNames.length > 1) && (
                <label className="text-xs font-semibold text-gray-600">Sheet
                  <select value={layout.sheet} onChange={(event) => chooseSheet(event.target.value)} className={`${selectBox} mt-1 block`}>
                    {book.sheetNames.map((name) => <option key={name} value={name}>{name.trim()}{matches.some((match) => match.sheetName === name) ? '' : ' (no ledger headers)'}</option>)}
                  </select>
                </label>
              )}
              <button type="button" onClick={() => setShowColumns((shown) => !shown)} className={smallButton} aria-expanded={showColumns}>{showColumns ? 'Hide the columns' : 'Check the columns'}</button>
              {!hasPreview && <button type="button" onClick={closeFile} className={smallButton}>Cancel</button>}
            </div>
            {matches.length > 1 && <p className="text-sm text-amber-800">{matches.length} sheets have the ledger headers: {matches.map((match) => `"${match.sheetName.trim()}"`).join(', ')}. Make sure the right one is chosen.</p>}
            {!matches.some((match) => match.sheetName === layout.sheet) && <HeaderProblem book={book} categories={categories} />}
            {problem && <Notice tone="warning">{problem} Set it in the columns below; nothing is saved until you press Import.</Notice>}
            {plan && !hasPreview && <Notice tone="info">No amounts to import yet. Under &ldquo;Holds&rdquo;, give each column of amounts its category.</Notice>}
            {showColumns && (
              <ColumnTable
                columns={describeColumns(book, layout.sheet, layout.headerRow, layout.roles, categories)}
                rowCount={book.sheets[layout.sheet]?.length ?? 0} headerRow={layout.headerRow} categories={categories}
                onHeaderRow={(headerRow) => setLayout((current) => ({ ...current, headerRow, roles: new Map() }))} onRole={setRole}
              />
            )}
          </div>
        )}

        {hasPreview && plan && result && (
          <div className="space-y-4">
            {plan.sheetYear !== null && plan.sheetYear !== year.year && (
              <Notice tone="warning">The sheet &ldquo;{plan.ledgerSheet.trim()}&rdquo; is for {plan.sheetYear} but the year selected is {year.year}. Every date is put into {year.year}. Choose the right year at the top if this is not what you want.</Notice>
            )}
            {year.entryCount > 0 && <Notice tone="warning">{year.year} already has {year.entryCount} entries. The imported ones are added to them; an OR# or CV# may not be used twice.</Notice>}
            {plan.unnamed.length > 0 && <Notice tone="warning">Column {plan.unnamed.join(', ')} {plan.unnamed.length === 1 ? 'has' : 'have'} numbers but no header, so {plan.unnamed.length === 1 ? 'it is' : 'they are'} not imported. Give {plan.unnamed.length === 1 ? 'it' : 'them'} a category under &ldquo;Check the columns&rdquo; if needed.</Notice>}
            {plan.errors.map((error) => <Notice key={error} tone="error">{error}</Notice>)}

            {/* Summary */}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Figure label="Entries to import" value={String(result.entries.length)} detail={`${result.receipts} receipts · ${result.disbursements} disbursements · from ${plan.rows.length} rows`} />
              <Figure label="Total receipts (Debit)" value={formatAmount(result.debit)} />
              <Figure label="Total disbursements (Credit)" value={formatAmount(result.credit)} />
              <Figure label={`Ending balance after the import`} value={formatAmount(ending)} detail={`Beginning ${formatAmount(beginning)} + receipts − disbursements`} strong />
            </div>

            {plan.beginningCents !== null && plan.beginningCents !== yearBeginning && (
              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={setBeginning} onChange={(event) => setBeginningChoice(event.target.checked)} className="mt-0.5 h-4 w-4 accent-green-600" />
                Set the {year.year} beginning balance to {formatAmount(plan.beginningCents)} (cell {plan.beginningCell} of the sheet; now {formatAmount(yearBeginning)}).
              </label>
            )}
            {plan.beginningCents !== null && plan.beginningCents === yearBeginning && (
              <p className="flex items-center gap-2 text-sm text-green-800"><CheckCircle2 className="h-4 w-4" />Beginning balance {formatAmount(yearBeginning)} is the same as cell {plan.beginningCell}.</p>
            )}

            {/* Headers that match no category */}
            {result.unresolved.length > 0 && (
              <Block title="Columns that match no category" tone="error">
                <p className="mb-2 text-sm text-gray-600">Choose the category for each, or add it as a new category. The import waits until every column with amounts has one.</p>
                <ul className="space-y-2">
                  {result.unresolved.map((column) => (
                    <li key={column.key} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">&ldquo;{column.header}&rdquo;</span><span className="text-xs text-gray-500">({column.type}, {column.where.join(', ')})</span>
                      <select
                        value=""
                        onChange={(event) => {
                          const role = readRole(event.target.value);
                          if (column.col !== null) setRole(column.col, role);
                          else setChoices((current) => ({ ...current, columnMap: new Map(current.columnMap).set(column.key, Number(role)) }));
                        }}
                        className="rounded-lg border border-gray-300 px-2 py-1 text-sm"
                        aria-label={`Category for ${column.header}`}
                      >
                        <option value="" disabled>Choose a category…</option>
                        {column.col !== null && <option value="skip">Leave this column out</option>}
                        <CategoryOptions categories={categories} types={column.col !== null ? ['income', 'expense'] : ['income']} />
                      </select>
                      <button type="button" onClick={() => void createMissingCategory(column.header, column.type)} className={smallButton}>Add &ldquo;{column.header.replace(/\s+/g, ' ').trim()}&rdquo; as a category</button>
                    </li>
                  ))}
                </ul>
              </Block>
            )}

            {/* Cash receipts comparison */}
            {plan.receiptsSheet ? (
              <Block title={`Compared with "${plan.receiptsSheet.trim()}" (${plan.receipts.length} receipts)`} tone={plan.onlyInReceipts.length || plan.amountDiffers.length || plan.noAmount.length ? 'warning' : 'ok'}>
                <p className="mb-3 text-sm text-gray-600">The ledger sheet&apos;s version is imported unless you tick the Cash receipts version.</p>

                {plan.onlyInReceipts.length > 0 && (
                  <SubBlock title={`OR#s on Cash receipts but not on the ledger sheet (${plan.onlyInReceipts.length})`}>
                    <label className="mb-1 inline-flex items-center gap-2 text-xs font-semibold text-gray-600">
                      <input type="checkbox" className="h-3.5 w-3.5 accent-green-600"
                        checked={plan.onlyInReceipts.every((receipt) => choices.addFromReceipts.has(receipt.orNo.toUpperCase()))}
                        onChange={(event) => setChoices((current) => ({ ...current, addFromReceipts: event.target.checked ? new Set(plan.onlyInReceipts.map((receipt) => receipt.orNo.toUpperCase())) : new Set() }))} />
                      Add them all
                    </label>
                    <SimpleTable head={['Add', 'OR#', 'Date', 'Particulars', 'Amount']} rows={plan.onlyInReceipts.map((receipt) => [
                      <input key="c" type="checkbox" className="h-4 w-4 accent-green-600" checked={choices.addFromReceipts.has(receipt.orNo.toUpperCase())} onChange={(event) => toggle('addFromReceipts', receipt.orNo.toUpperCase(), event.target.checked)} aria-label={`Add OR# ${receipt.orNo}`} />,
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
                        <span key="k" className="flex flex-wrap gap-3">
                          <label className="inline-flex items-center gap-1 text-sm"><input type="radio" name={`keep-${key}`} checked={!useReceipt} onChange={() => toggle('useReceiptsVersion', key, false)} className="accent-green-600" />Ledger</label>
                          <label className="inline-flex items-center gap-1 text-sm"><input type="radio" name={`keep-${key}`} checked={useReceipt} onChange={() => toggle('useReceiptsVersion', key, true)} className="accent-green-600" />Cash receipts</label>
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
                        ? <label key="u" className="inline-flex items-center gap-1.5 text-sm"><input type="checkbox" className="h-4 w-4 accent-green-600" checked={choices.useReceiptsVersion.has(receipt.orNo.toUpperCase())} onChange={(event) => toggle('useReceiptsVersion', receipt.orNo.toUpperCase(), event.target.checked)} />Import the Cash receipts amount</label>
                        : <span key="n" className="text-xs text-gray-500">Not imported (no amount){row.cancelled ? '; it shows under Missing OR#' : ''}</span>,
                    ])} />
                  </SubBlock>
                )}
                {!plan.onlyInReceipts.length && !plan.amountDiffers.length && !plan.noAmount.length && <p className="text-sm text-green-800">Every OR# agrees between the two sheets.</p>}
              </Block>
            ) : (
              <Notice tone="info">No &ldquo;Cash receipts&rdquo; sheet in this file: nothing to compare.</Notice>
            )}

            {/* Where the sheet's own figures went wrong */}
            {(plan.typedMismatch.length > 0 || plan.balanceBreaks.length > 0 || plan.rows.some((row) => row.dateNote) || sheetGap !== 0) && (
              <Block title="Where the Excel sheet's own figures differ" tone="info">
                {plan.sheetEnding && (
                  <p className="mb-2 text-sm text-gray-700">
                    The sheet&apos;s last balance ({plan.sheetEnding.cell}) is <strong className="tabular-nums">{formatAmount(plan.sheetEnding.cents)}</strong>; added up from the category amounts it is
                    {' '}<strong className="tabular-nums">{formatAmount(ending)}</strong>{sheetGap !== 0 ? <> (difference <strong className="tabular-nums">{formatAmount(sheetGap)}</strong>)</> : ' (the same)'}. The system uses the category amounts.
                  </p>
                )}
                <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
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

            <Block title={`Entries to import (${result.entries.length})`} tone="ok">
              <div className="max-h-96 overflow-auto">
                <SimpleTable head={['Date', 'Particulars', 'OR#', 'CV#', 'Category', 'Debit', 'Credit']} rows={result.entries.map((entry) => {
                  const total = formatAmount(entry.lines.reduce((sum, line) => sum + centsOf(line.amount), 0));
                  return [
                    formatDate(entry.entryDate, true), entry.particulars, entry.orNo ?? '', entry.cvNo ?? '', entry.lines.map((line) => categoryName(line.categoryId)).join(', '),
                    <span key="d" className="tabular-nums">{entry.entryType === 'receipt' ? total : ''}</span>, <span key="c" className="tabular-nums">{entry.entryType === 'disbursement' ? total : ''}</span>,
                  ];
                })} />
              </div>
            </Block>

            {/* Totals per category */}
            <Block title="Totals per category" tone="ok">
              <div className="grid gap-x-8 gap-y-0 md:grid-cols-2">
                {(['income', 'expense'] as const).map((type) => {
                  const list = orderedCategories(categories, type).filter((category) => result.byCategory.get(category.id));
                  const total = list.reduce((sum, category) => sum + (result.byCategory.get(category.id) ?? 0), 0);
                  return (
                    <table key={type} className="w-full self-start text-sm">
                      <thead><tr><th className="py-1 text-left text-xs font-semibold uppercase text-gray-500">{type === 'income' ? 'Income' : 'Expense'}</th><th /></tr></thead>
                      <tbody>
                        {list.map((category) => <tr key={category.id} className="border-t border-gray-100"><td className="py-1">{categoryName(category.id)}</td><td className={`py-1 ${num}`}>{formatAmount(result.byCategory.get(category.id) ?? 0)}</td></tr>)}
                        <tr className="border-t border-gray-300 font-semibold"><td className="py-1">Total</td><td className={`py-1 ${num}`}>{formatAmount(total)}</td></tr>
                      </tbody>
                    </table>
                  );
                })}
              </div>
            </Block>

            {plan.skipped.length > 0 && (
              <Block title={`Rows left out (${plan.skipped.length})`} tone="info">
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-gray-600">{plan.skipped.map((item) => <li key={item.sheetRow}>Row {item.sheetRow}: {item.text} ({item.reason})</li>)}</ul>
              </Block>
            )}

            <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4">
              <button type="button" onClick={() => void save()} disabled={blocked || saving} className={primaryButton}><Upload className="h-4 w-4" />{saving ? 'Importing…' : `Import ${result.entries.length} entries`}</button>
              <button type="button" onClick={closeFile} disabled={saving} className={secondaryButton}>Cancel</button>
              {blocked && !year.isClosed && <span className="text-sm text-red-700">{plan.errors.length ? 'Fix the problems above in the Excel file, or change its columns, first.' : result.unresolved.length ? 'Choose a category for every column first.' : ''}</span>}
            </div>
          </div>
        )}

        {imports.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-semibold text-gray-900">Imports into {year.year}</h3>
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
              {imports.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span>
                    <span className="font-medium text-gray-900">{item.fileName ?? 'Excel file'}</span>
                    <span className="text-gray-500"> · {item.entryCount} entries · {formatDateTime(item.importedAt)} by {item.importedBy ?? 'unknown'}</span>
                    {item.undoneAt
                      ? <span className="text-gray-500"> · undone {formatDateTime(item.undoneAt)} by {item.undoneBy ?? 'unknown'}</span>
                      : item.editedCount > 0 && <span className="text-amber-700"> · {item.editedCount} changed since</span>}
                  </span>
                  <span className="flex gap-2">
                    {!item.undoneAt && <button type="button" onClick={() => void undo(item)} disabled={year.isClosed} className={smallButton}><RotateCcw className="h-3.5 w-3.5" />Undo import</button>}
                    <button type="button" onClick={() => void remove(item)} disabled={year.isClosed} title={year.isClosed ? `${year.year} is closed` : undefined} aria-label={`Delete the import of ${item.fileName ?? 'the Excel file'}, ${formatDateTime(item.importedAt)}`} className={`${smallButton} text-red-700`}><Trash2 className="h-3.5 w-3.5" />Delete</button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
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
    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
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
      <label className="inline-flex items-center gap-2 text-sm text-gray-700">The headers are on row
        <select value={headerRow} onChange={(event) => onHeaderRow(Number(event.target.value))} className={selectBox}>
          {Array.from({ length: Math.max(1, headerRow, Math.min(HEADER_SEARCH_ROWS, rowCount)) }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
        </select>
      </label>
      <div className="max-h-96 overflow-auto">
        <SimpleTable head={['Column', 'Header', 'First values', 'Holds']} rows={columns.map((column) => [
          column.letter, column.header || '(no header)', <span key="s" className="text-xs text-gray-500">{column.samples.join(' · ')}</span>,
          <select key="r" value={column.role ?? ''} onChange={(event) => onRole(column.col, readRole(event.target.value))} aria-label={`What column ${column.letter} holds`} className={`${selectBox} ${column.role === null ? 'border-red-400' : ''}`}>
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

function Notice({ tone, children }: { tone: 'warning' | 'error' | 'info'; children: ReactNode }) {
  const style = { warning: 'border-amber-200 bg-amber-50 text-amber-900', error: 'border-red-200 bg-red-50 text-red-800', info: 'border-gray-200 bg-gray-50 text-gray-700' }[tone];
  const Icon = tone === 'info' ? Info : AlertTriangle;
  return <p className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${style}`}><Icon className="mt-0.5 h-4 w-4 shrink-0" /><span>{children}</span></p>;
}

function Figure({ label, value, detail, strong }: { label: string; value: string; detail?: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl border px-3 py-2 ${strong ? 'border-green-200 bg-green-50' : 'border-gray-200 bg-white'}`}>
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-lg font-bold tabular-nums text-gray-900">{value}</p>
      {detail && <p className="text-xs text-gray-500">{detail}</p>}
    </div>
  );
}

function Block({ title, tone, children }: { title: string; tone: 'ok' | 'warning' | 'error' | 'info'; children: ReactNode }) {
  const border = { ok: 'border-gray-200', warning: 'border-amber-200', error: 'border-red-200', info: 'border-gray-200' }[tone];
  return (
    <div className={`rounded-xl border ${border} p-3`}>
      <h3 className="mb-2 text-sm font-semibold text-gray-900">{title}</h3>
      {children}
    </div>
  );
}

function SubBlock({ title, children }: { title: string; children: ReactNode }) {
  return <div className="mb-4 last:mb-0"><h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-600">{title}</h4>{children}</div>;
}

function SimpleTable({ head, rows, amountColumn }: { head: string[]; rows: ReactNode[][]; amountColumn?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr>{head.map((label, index) => <th key={index} className={`border-b border-gray-200 px-2 py-1 text-left text-xs font-semibold text-gray-500 ${index === amountColumn ? 'text-right' : ''}`}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index} className="border-b border-gray-50">{row.map((cell, c) => <td key={c} className={`px-2 py-1 align-top ${c === amountColumn ? num : ''}`}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
