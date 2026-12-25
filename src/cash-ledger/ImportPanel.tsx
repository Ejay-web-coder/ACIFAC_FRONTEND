// Import from Excel (one time): reads "LEDGER 2026 - Ms.A.xlsx" in the browser,
// shows what would be imported and what to decide first, then sends it all to be
// saved in one transaction. An import can be undone as a whole.
import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Info, RotateCcw, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '../app/components/common/ConfirmDialog';
import { errorMessage } from '../lib/api';
import { formatDate, formatDateTime } from '../utils/dateTime';
import { addCategory, fetchImports, importEntries, undoImport, type LedgerImport } from './api';
import { useLiveRefresh } from '../lib/liveUpdates';
import { useCashLedger } from './CashLedgerContext';
import { orderedCategories } from './calc';
import { buildImport, planImport, readWorkbookFile, type ImportChoices, type ImportPlan } from './excelImport';
import { centsOf, centsToText, formatAmount } from './money';
import { num, primaryButton, secondaryButton, smallButton } from './ui';

const card = 'rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]';
const emptyChoices = (): ImportChoices => ({ addFromReceipts: new Set(), useReceiptsVersion: new Set(), columnMap: new Map() });

export function ImportPanel() {
  const { year, categories, refresh, refreshCategories } = useCashLedger();
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [choices, setChoices] = useState<ImportChoices>(emptyChoices);
  const [setBeginning, setSetBeginning] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imports, setImports] = useState<LedgerImport[]>([]);
  const [fileKey, setFileKey] = useState(0);

  const loadImports = async () => {
    if (!year) return;
    try { setImports(await fetchImports(year.id)); } catch { setImports([]); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void loadImports(); }, [year?.id]);
  useLiveRefresh(['cash_ledger'], () => { void loadImports(); });

  const result = useMemo(() => (plan ? buildImport(plan, categories, choices) : null), [plan, categories, choices]);
  if (!year) return null;
  const yearBeginning = centsOf(year.beginningBalance);
  const beginning = plan && setBeginning && plan.beginningCents !== null ? plan.beginningCents : yearBeginning;
  const ending = result ? beginning + result.debit - result.credit : 0;
  const blocked = !plan || !result || plan.errors.length > 0 || result.unresolved.length > 0 || result.entries.length === 0 || year.isClosed;

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setReading(true);
    setPlan(null);
    try {
      const next = planImport(await readWorkbookFile(file), year.year);
      setPlan(next);
      setChoices(emptyChoices());
      setSetBeginning(next.beginningCents !== null && next.beginningCents !== yearBeginning && year.entryCount === 0);
    } catch (reason) {
      toast.error(errorMessage(reason, 'Unable to read the file.'));
    } finally {
      setReading(false);
    }
  };

  const toggle = (set: 'addFromReceipts' | 'useReceiptsVersion', key: string, on: boolean) => setChoices((current) => {
    const next = new Set(current[set]);
    if (on) next.add(key); else next.delete(key);
    return { ...current, [set]: next };
  });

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
          ledgerSheet: plan.ledgerSheet.trim(), receiptsSheet: plan.receiptsSheet?.trim() ?? null,
          addedFromCashReceipts: [...choices.addFromReceipts], cashReceiptsVersion: [...choices.useReceiptsVersion],
          sheetEndingBalance: plan.sheetEnding ? centsToText(plan.sheetEnding.cents) : null, systemEndingBalance: centsToText(ending),
        },
      });
      toast.success(saved.message ?? 'Imported.');
      setPlan(null);
      setFileKey((key) => key + 1);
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
          The cash book file (sheet &ldquo;LEDGER {year.year}&rdquo;, and &ldquo;Cash receipts {year.year}&rdquo; to compare). Its Debit, Credit, Balance and total cells are not imported:
          the system adds everything up from the category amounts. Nothing is saved until you press Import.
        </p>
      </header>

      <div className="space-y-4 p-4 sm:p-5">
        {year.isClosed && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{year.year} is closed. Reopen it to import.</p>}
        <label className={`${secondaryButton} cursor-pointer`}>
          <FileUp className="h-4 w-4" />{reading ? 'Reading…' : 'Choose the Excel file'}
          <input key={fileKey} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" onChange={(event) => void onFile(event)} className="sr-only" disabled={reading || year.isClosed} />
        </label>

        {plan && result && (
          <div className="space-y-4">
            {plan.sheetYear !== null && plan.sheetYear !== year.year && (
              <Notice tone="warning">The sheet is &ldquo;{plan.ledgerSheet.trim()}&rdquo; but the year selected is {year.year}. Every date is put into {year.year}. Choose the right year at the top if this is not what you want.</Notice>
            )}
            {year.entryCount > 0 && <Notice tone="warning">{year.year} already has {year.entryCount} entries. The imported ones are added to them; an OR# or CV# may not be used twice.</Notice>}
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
                <input type="checkbox" checked={setBeginning} onChange={(event) => setSetBeginning(event.target.checked)} className="mt-0.5 h-4 w-4 accent-green-600" />
                Set the {year.year} beginning balance to {formatAmount(plan.beginningCents)} (cell G3 of the sheet; now {formatAmount(yearBeginning)}).
              </label>
            )}
            {plan.beginningCents !== null && plan.beginningCents === yearBeginning && (
              <p className="flex items-center gap-2 text-sm text-green-800"><CheckCircle2 className="h-4 w-4" />Beginning balance {formatAmount(yearBeginning)} is the same as cell G3.</p>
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
                        defaultValue=""
                        onChange={(event) => setChoices((current) => ({ ...current, columnMap: new Map(current.columnMap).set(column.key, Number(event.target.value)) }))}
                        className="rounded-lg border border-gray-300 px-2 py-1 text-sm"
                        aria-label={`Category for ${column.header}`}
                      >
                        <option value="" disabled>Choose a category…</option>
                        {orderedCategories(categories, column.type).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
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
                    The sheet&apos;s last balance (G{plan.sheetEnding.sheetRow}) is <strong className="tabular-nums">{formatAmount(plan.sheetEnding.cents)}</strong>; added up from the category amounts it is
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
              <button type="button" onClick={() => { setPlan(null); setFileKey((key) => key + 1); }} disabled={saving} className={secondaryButton}>Cancel</button>
              {blocked && !year.isClosed && <span className="text-sm text-red-700">{plan.errors.length ? 'Fix the problems above in the Excel file first.' : result.unresolved.length ? 'Choose a category for every column first.' : ''}</span>}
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
                  {!item.undoneAt && <button type="button" onClick={() => void undo(item)} disabled={year.isClosed} className={`${smallButton} text-red-700`}><RotateCcw className="h-3.5 w-3.5" />Undo import</button>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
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
