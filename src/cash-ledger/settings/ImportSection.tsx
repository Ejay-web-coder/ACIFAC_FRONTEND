// Cash Ledger settings > Import from Excel: choose the file, and the files already
// imported into the year. The workbook is read in the browser; once it is read,
// ImportReview takes the place of this screen until it is imported or cancelled.
import { useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { FileUp, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '../../app/components/common/ConfirmDialog';
import { errorMessage } from '../../lib/api';
import { formatDateTime } from '../../utils/dateTime';
import { deleteImport, undoImport, type LedgerImport, type LedgerYear } from '../api';
import { monthSpan } from '../calc';
import { useCashLedger } from '../CashLedgerContext';
import { findLedgerMatches, findLedgerSheet, guessHeader, readWorkbookFile, type WorkbookData } from '../excelImport';
import { centsOf, formatAmount } from '../money';
import { ImportReview, layoutOf, type SheetLayout } from './ImportReview';
import { card, cardPadding, entriesText, greenButton, heading, LoadError, Loading, muted, Notice, outlineButton, redButton, title, useSaving } from './parts';
import type { ImportedNotice } from './YearSection';

interface OpenedFile { id: number; book: WorkbookData; layout: SheetLayout; showColumns: boolean }

export function ImportSection({ imports, importsError, reloadImports, onImported }: {
  imports: LedgerImport[] | null; importsError: string | null; reloadImports: () => Promise<void>; onImported: (notice: ImportedNotice) => void;
}) {
  const { year, entries, categories, loading, error, refresh } = useCashLedger();
  const [opened, setOpened] = useState<OpenedFile | null>(null);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  if (!year) {
    if (loading) return <Loading rows={3} />;
    return error
      ? <LoadError message="The year could not be loaded." onRetry={() => { refresh().catch(() => undefined); }} />
      : <Notice tone="info" action={<Link to="/cash-ledger/settings/year" className={outlineButton}>Add a year</Link>}>There is no year to import into yet. Add the year first.</Notice>;
  }
  const locked = year.isClosed || loading || reading;

  const openFile = async (file: File) => {
    setReading(true);
    setFileError(null);
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error('This is not an Excel file. Choose an .xlsx or .xls file.');
      const book = await readWorkbookFile(file);
      if (!book.sheetNames.some((name) => book.sheets[name]?.length)) throw new Error('The file has no cells to read.');
      const found = findLedgerMatches(book, categories);
      const preferred = findLedgerSheet(found.map((match) => match.sheetName));
      setOpened({ id: Date.now(), book, layout: layoutOf(found.find((match) => match.sheetName === preferred) ?? found[0] ?? guessHeader(book, categories)), showColumns: !found.length });
    } catch (reason) {
      setFileError(`${file.name}: ${errorMessage(reason, 'Unable to read the file.')}`);
    } finally {
      // Emptied, so choosing the same file again counts as a change.
      if (input.current) input.current.value = '';
      setReading(false);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (locked) return;
    const files = event.dataTransfer.files;
    if (files.length > 1) { setFileError('Drop one file at a time.'); return; }
    if (files[0]) void openFile(files[0]);
  };

  if (opened) {
    return (
      <ImportReview
        key={opened.id} book={opened.book} initialLayout={opened.layout} initialShowColumns={opened.showColumns} year={year} ready={!loading}
        onCancel={() => setOpened(null)} onImported={(notice) => { setOpened(null); onImported(notice); }} reloadImports={reloadImports}
      />
    );
  }

  return (
    <div className="space-y-4">
      <section className={`${card} ${cardPadding} space-y-4`} aria-labelledby="ledger-import-title">
        <div>
          <h2 id="ledger-import-title" className={title}>Import from Excel</h2>
          <p className={`${muted} mt-1`}>Choose a file, check what it contains, then import it into {year.year}.</p>
        </div>
        {year.isClosed && <Notice tone="warning" action={<Link to="/cash-ledger/settings/year" className={outlineButton}>Year and balance</Link>}>{year.year} is closed. Reopen it under Year and balance to import.</Notice>}

        {!loading && !year.isClosed && entries.length > 0 && (
          <div className="rounded-xl border border-[#b9d6b1] bg-[#dfedda] px-4 py-3 text-sm text-[#1b211a]">
            <p className="font-semibold">Add new entries to {year.year}</p>
            <p className="mt-1">In the ledger now: {monthSpan(entries.map((entry) => entry.entryDate))} {year.year}, {entriesText(entries.length)}. Choose an Excel file with the new months and its entries are added to these.</p>
            <p className="mt-1">What is already in the ledger stays as it is. If the file also has earlier entries, those already here are not added again.</p>
          </div>
        )}

        <div
          onDragOver={(event) => { event.preventDefault(); if (!locked) setDragging(true); }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={onDrop}
          className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-10 text-center transition-colors ${dragging ? 'border-[#33742a] bg-[#dfedda]' : 'border-gray-300 bg-[#f7f8f6]'}`}
        >
          <FileUp className="h-8 w-8 text-[#33742a]" />
          <p className="text-sm font-semibold text-[#1b211a]">{dragging ? 'Drop the file here' : 'Drag the Excel file here, or'}</p>
          <button type="button" onClick={() => input.current?.click()} disabled={locked} className={greenButton}>{reading ? 'Reading the file…' : 'Choose Excel file'}</button>
          <input ref={input} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" onChange={(event) => { const file = event.target.files?.[0]; if (file) void openFile(file); }} className="hidden" tabIndex={-1} aria-label="Excel file" />
          <p className={muted}>.xlsx or .xls, with any file name</p>
          <p className={muted}>You review everything first. Nothing is saved until you press Import.</p>
        </div>
        {fileError && <Notice tone="error">{fileError}</Notice>}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold text-[#1b211a]">What comes in from the file</h3>
            <p className={`${muted} mt-1`}>Dates, particulars, OR and CV numbers, and the amount under each category.</p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#1b211a]">What the system works out itself</h3>
            <p className={`${muted} mt-1`}>Debit, Credit, Balance and totals. These cells in the file are skipped.</p>
          </div>
        </div>
      </section>

      {importsError ? <LoadError message={importsError} onRetry={() => void reloadImports()} />
        : imports === null ? <Loading rows={1} />
          : <ImportedFiles year={year} imports={imports} reloadImports={reloadImports} />}
    </div>
  );
}

function ImportedFiles({ year, imports, reloadImports }: { year: LedgerYear; imports: LedgerImport[]; reloadImports: () => Promise<void> }) {
  const { refresh } = useCashLedger();
  const { saving, save } = useSaving(async () => { await Promise.all([refresh(), reloadImports()]); });

  const editedNote = (item: LedgerImport) => (item.editedCount ? ` ${item.editedCount} of them ${item.editedCount === 1 ? 'was' : 'were'} changed since; those changes go too.` : '');
  // The server puts back the beginning balance the import replaced, unless it was changed again since.
  const beginningNote = (item: LedgerImport) => {
    const set = item.summary?.beginningBalanceSet;
    const previous = item.summary?.previousBeginningBalance;
    if (typeof set !== 'string' || typeof previous !== 'string' || centsOf(set) !== centsOf(year.beginningBalance)) return '';
    return ` The beginning balance goes back from ${formatAmount(centsOf(set))} to ${formatAmount(centsOf(previous))}.`;
  };

  const undo = async (item: LedgerImport) => {
    const message = `Undo the import of ${item.fileName ?? 'the Excel file'} (${formatDateTime(item.importedAt)})? Its ${entriesText(item.remainingCount)} ${item.remainingCount === 1 ? 'is' : 'are'} removed from ${year.year} and the balances are added up again.`
      + `${editedNote(item)}${beginningNote(item)} Entries typed in by hand stay. The file stays in the list, marked undone.`;
    if (!(await confirmAction(message, { confirmLabel: 'Undo import', danger: true }))) return;
    const failed = await save(`undo-${item.id}`, async () => { toast.success((await undoImport(item.id)).message ?? 'Import undone.'); }, 'Unable to undo the import.');
    if (failed) toast.error(failed);
  };

  const remove = async (item: LedgerImport) => {
    const name = `${item.fileName ?? 'the Excel file'} (${formatDateTime(item.importedAt)})`;
    const message = item.undoneAt
      ? `Delete ${name} from the list? It was already undone, so no entries are removed. The Excel file itself is not touched.`
      : `Delete the import of ${name}? Its ${entriesText(item.remainingCount)} ${item.remainingCount === 1 ? 'is' : 'are'} removed from ${year.year}, the balances are added up again, and the file is taken off this list.${editedNote(item)}${beginningNote(item)} Entries typed in by hand stay, and the Excel file itself is not touched. This cannot be reversed.`;
    if (!(await confirmAction(message, { confirmLabel: 'Delete', danger: true }))) return;
    const failed = await save(`delete-${item.id}`, async () => { toast.success((await deleteImport(item.id)).message ?? 'Import deleted.'); }, 'Unable to delete the import.');
    if (failed) toast.error(failed);
  };

  return (
    <section className={card} aria-labelledby="ledger-imported-title">
      <h3 id="ledger-imported-title" className={`${heading} ${cardPadding} !pb-3`}>Files imported into {year.year}</h3>
      {!imports.length && <p className={`${muted} px-4 pb-5 sm:px-5`}>No files imported into {year.year} yet.</p>}
      <ul className="divide-y divide-gray-200">
        {imports.map((item) => {
          const what = `the import of ${item.fileName ?? 'the Excel file'}, ${formatDateTime(item.importedAt)}`;
          const left = entriesText(item.remainingCount);
          return (
            <li key={item.id} className="space-y-3 px-4 py-4 sm:px-5">
              <div>
                <p className="break-words text-sm font-semibold text-[#1b211a]">{item.fileName ?? 'Excel file'}{item.undoneAt && <span className="ml-2 inline-block rounded-full bg-gray-100 px-2.5 py-0.5 text-[13px] font-semibold text-[#51594f]">Undone</span>}</p>
                <p className={`${muted} mt-0.5`}>{entriesText(item.entryCount)}. Imported {formatDateTime(item.importedAt)} by {item.importedBy ?? 'unknown'}.</p>
                {item.undoneAt && <p className={muted}>Undone {formatDateTime(item.undoneAt)} by {item.undoneBy ?? 'unknown'}.</p>}
                {!item.undoneAt && item.editedCount > 0 && <p className="text-sm text-amber-800">{entriesText(item.editedCount)} changed since the import.</p>}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {!item.undoneAt && (
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={() => void undo(item)} disabled={year.isClosed || saving !== null} aria-label={`Undo ${what}`} aria-describedby={`ledger-undo-${item.id}`} className={`${outlineButton} shrink-0`}><RotateCcw className="h-4 w-4" />{saving === `undo-${item.id}` ? 'Undoing…' : 'Undo import'}</button>
                    <span id={`ledger-undo-${item.id}`} className="text-[13px] text-[#51594f]">Removes its {left}. The file stays in this list, marked undone.</span>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => void remove(item)} disabled={year.isClosed || saving !== null} aria-label={`Delete ${what}`} aria-describedby={`ledger-delete-${item.id}`} className={`${redButton} shrink-0`}><Trash2 className="h-4 w-4" />{saving === `delete-${item.id}` ? 'Deleting…' : 'Delete'}</button>
                  <span id={`ledger-delete-${item.id}`} className="text-[13px] text-[#51594f]">{item.undoneAt ? 'Takes the file off this list. Its entries were already removed.' : `Removes its ${left} and takes the file off this list.`}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
