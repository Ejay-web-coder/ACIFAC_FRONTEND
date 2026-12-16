// Financial Record: the harvesters' ledgers (one sheet per machine, e.g. YANMAR,
// KUBOTA) entered as on the paper ledger, then downloaded as a PDF laid out the
// same way. The sheets are kept in this browser as they are typed.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp, Calculator, Download, Files, LandPlot, Plus, Receipt, RotateCcw, Trash2, TrendingDown, TrendingUp, TriangleAlert, Truck, Wheat,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { SectionCard, StatCard } from '../../app/components/common/UiKit';
import { confirmAction } from '../../app/components/common/ConfirmDialog';
import { fetchMachineryCatalog } from '../../app/services/authApi';
import { formatPeso } from '../../utils/money';
import { inputClass, labelClass, primaryButton, secondaryButton } from '../components/machinery/shared';
import { LedgerGrid, type CellField } from '../components/financial/LedgerGrid';
import {
  DEFAULT_RATES, RATE_FIELDS, areaLabel, filledRows, formatCell, isAutoField, isRowEmpty, isTractorSheet, loadBook, newBook, newRow, newSheet, saveBook, sheetTitle,
  sheetTotals, sortRowsByDate, type AutoField, type FinancialRecordBook, type LedgerRow, type LedgerSheet, type RateKey,
} from '../components/financial/financialRecord';
import { PAPER_SIZES, downloadFinancialRecordPdf, loadPaper, savePaper, type PaperSize } from '../components/financial/financialRecordPdf';
import { TruckingRecord } from '../components/financial/TruckingPanel';

const MACHINES_LIST_ID = 'financial-record-machines';

const RECORDS = [
  { value: 'harvesters', label: 'Harvesters', icon: Wheat },
  { value: 'trucking', label: 'Trucking', icon: Truck },
] as const;

// The page: the harvester ledgers or the trucking record (?record=trucking).
export function FinancialRecord() {
  const [searchParams, setSearchParams] = useSearchParams();
  const record = searchParams.get('record') === 'trucking' ? 'trucking' : 'harvesters';
  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="inline-flex rounded-2xl border border-gray-200 bg-white p-1 shadow-[var(--shadow-card)]" role="tablist" aria-label="Record">
        {RECORDS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={record === value}
            onClick={() => setSearchParams(value === 'trucking' ? { record: value } : {}, { replace: true })}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold ${record === value ? 'bg-green-600 text-white' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'}`}
          >
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </div>
      {record === 'trucking' ? <TruckingRecord /> : <HarvesterLedgers />}
    </div>
  );
}

function HarvesterLedgers() {
  const [book, setBook] = useState<FinancialRecordBook>(() => loadBook());
  const [saved, setSaved] = useState(true);
  const [paper, setPaper] = useState<PaperSize>(loadPaper);
  const [showRates, setShowRates] = useState(false);
  const [exporting, setExporting] = useState<'sheet' | 'all' | null>(null);
  const [machineNames, setMachineNames] = useState<string[]>([]);
  // The cooperative's tractors (by type), in lower case: their sheets show the area operated.
  const [tractorNames, setTractorNames] = useState<ReadonlySet<string>>(() => new Set());
  const bookRef = useRef(book);
  // Focus to move after the next render: a new row's first cell, or a new machine's name.
  const focusRow = useRef<string | null>(null);
  const focusMachine = useRef(false);
  const machineInput = useRef<HTMLInputElement>(null);

  // Kept in this browser on every change.
  useEffect(() => {
    bookRef.current = book;
    setSaved(saveBook(book));
    if (focusRow.current) {
      const id = focusRow.current;
      focusRow.current = null;
      document.querySelector<HTMLInputElement>(`tr[data-row-id="${CSS.escape(id)}"] input`)?.focus();
    }
    if (focusMachine.current) {
      focusMachine.current = false;
      machineInput.current?.focus();
    }
  }, [book]);

  useEffect(() => { savePaper(paper); }, [paper]);

  // The cooperative's machines, suggested as sheet names (implements left out).
  useEffect(() => {
    let active = true;
    fetchMachineryCatalog()
      .then((machines) => {
        if (!active) return;
        const listed = machines.filter((machine) => !machine.parentMachineryId);
        setMachineNames([...new Set(listed.map((machine) => machine.name.trim()).filter(Boolean))]);
        setTractorNames(new Set(listed.filter((machine) => /tractor/i.test(machine.type ?? '')).map((machine) => machine.name.trim().toLowerCase()).filter(Boolean)));
      })
      .catch(() => { /* suggestions only */ });
    return () => { active = false; };
  }, []);

  const sheet = book.sheets.find((item) => item.id === book.activeSheetId) ?? book.sheets[0];
  const totals = useMemo(() => sheetTotals(sheet), [sheet]);
  const clients = useMemo(
    () => [...new Set(book.sheets.flatMap((item) => item.rows.map((row) => row.client.trim())).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [book.sheets],
  );
  const title = sheetTitle(sheet);
  const tractor = isTractorSheet(sheet, tractorNames);

  const changeSheet = useCallback((change: (current: LedgerSheet) => LedgerSheet) => {
    setBook((current) => ({ ...current, sheets: current.sheets.map((item) => (item.id === current.activeSheetId ? change(item) : item)) }));
  }, []);

  // Changes one row, wherever it is; nothing is re-rendered when the row stays the same.
  const changeRow = useCallback((rowId: string, change: (row: LedgerRow) => LedgerRow) => {
    setBook((current) => {
      let changed = false;
      const sheets = current.sheets.map((item) => {
        if (!item.rows.some((row) => row.id === rowId)) return item;
        const rows = item.rows.map((row) => {
          if (row.id !== rowId) return row;
          const next = change(row);
          if (next !== row) changed = true;
          return next;
        });
        return changed ? { ...item, rows } : item;
      });
      return changed ? { ...current, sheets } : current;
    });
  }, []);

  const onCell = useCallback((rowId: string, field: CellField, value: string) => {
    changeRow(rowId, (row) => {
      if (field === 'date' || field === 'client') return { ...row, [field]: value };
      const values = { ...row.values, [field]: value };
      // Typing in an automatic cell keeps what is typed, even while it is being cleared to type anew.
      return isAutoField(field) ? { ...row, values, manual: { ...row.manual, [field]: true } } : { ...row, values };
    });
  }, [changeRow]);

  // An automatic cell left empty is automatic again.
  const onAutoBlur = useCallback((rowId: string, field: AutoField) => {
    changeRow(rowId, (row) => {
      if (!row.manual[field] || (row.values[field] ?? '').trim()) return row;
      const manual = { ...row.manual };
      const values = { ...row.values };
      delete manual[field];
      delete values[field];
      return { ...row, manual, values };
    });
  }, [changeRow]);

  const onHighlight = useCallback((rowId: string) => changeRow(rowId, (row) => ({ ...row, highlight: !row.highlight })), [changeRow]);

  const onRemove = useCallback((rowId: string) => {
    const owner = bookRef.current.sheets.find((item) => item.rows.some((row) => row.id === rowId));
    if (!owner) return;
    const index = owner.rows.findIndex((row) => row.id === rowId);
    const removed = owner.rows[index];
    setBook((current) => ({
      ...current,
      sheets: current.sheets.map((item) => (item.id === owner.id ? { ...item, rows: item.rows.filter((row) => row.id !== rowId) } : item)),
    }));
    if (isRowEmpty(removed)) return;
    toast(`Row ${index + 1}${removed.client.trim() ? ` (${removed.client.trim()})` : ''} deleted`, {
      action: {
        label: 'Undo',
        onClick: () => setBook((current) => ({
          ...current,
          sheets: current.sheets.map((item) => {
            if (item.id !== owner.id || item.rows.some((row) => row.id === removed.id)) return item;
            const rows = [...item.rows];
            rows.splice(Math.min(index, rows.length), 0, removed);
            return { ...item, rows };
          }),
        })),
      },
    });
  }, []);

  const onAddRow = useCallback(() => {
    const current = bookRef.current;
    const active = current.sheets.find((item) => item.id === current.activeSheetId) ?? current.sheets[0];
    const row = newRow(active.rates);
    focusRow.current = row.id;
    changeSheet((item) => ({ ...item, rows: [...item.rows, row] }));
  }, [changeSheet]);

  const addMachine = () => {
    const added = newSheet('', sheet.rates);
    focusMachine.current = true;
    setBook((current) => ({ ...current, sheets: [...current.sheets, added], activeSheetId: added.id }));
  };

  const deleteMachine = async () => {
    const count = filledRows(sheet).length;
    const message = count
      ? `Delete the ${title} sheet and its ${count} ${count === 1 ? 'row' : 'rows'}? This cannot be undone.`
      : `Delete the ${title} sheet?`;
    if (!(await confirmAction(message, { confirmLabel: 'Delete', danger: true }))) return;
    setBook((current) => {
      const index = current.sheets.findIndex((item) => item.id === sheet.id);
      const sheets = current.sheets.filter((item) => item.id !== sheet.id);
      if (!sheets.length) return newBook();
      return { ...current, sheets, activeSheetId: sheets[Math.min(index, sheets.length - 1)].id };
    });
    toast.success(`${title} sheet deleted`);
  };

  const setRate = (key: RateKey, value: string) => changeSheet((item) => ({ ...item, rates: { ...item.rates, [key]: value } }));

  const sortByDate = () => {
    changeSheet((item) => ({ ...item, rows: sortRowsByDate(item.rows) }));
    toast.success('Rows sorted by date');
  };

  const exportPdf = async (which: 'sheet' | 'all') => {
    const sheets = (which === 'sheet' ? [sheet] : book.sheets).filter((item) => filledRows(item).length > 0);
    if (!sheets.length) {
      toast.error(which === 'sheet' ? `Enter at least one row for ${title} first.` : 'Enter at least one row first.');
      return;
    }
    setExporting(which);
    try {
      await downloadFinancialRecordPdf(sheets, paper);
      toast.success(sheets.length === 1 ? `${sheetTitle(sheets[0])} PDF downloaded` : `PDF of ${sheets.length} machines downloaded`);
    } catch (error) {
      console.error('Financial record PDF failed:', error);
      toast.error('Unable to make the PDF. Please try again.');
    } finally {
      setExporting(null);
    }
  };

  const net = totals.net;

  return (
    <div className="space-y-4 sm:space-y-5">
      <datalist id={MACHINES_LIST_ID}>{machineNames.map((name) => <option key={name} value={name} />)}</datalist>

      <SectionCard
        title="Harvester ledgers"
        description="One sheet per machine, as on the paper ledger. Download it as a PDF to print or file."
        bodyClassName="p-0"
        actions={(
          <>
            <label className="sr-only" htmlFor="financial-record-paper">Paper size</label>
            <select id="financial-record-paper" value={paper} onChange={(event) => setPaper(event.target.value as PaperSize)} className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm" title="Paper size (landscape)">
              {PAPER_SIZES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
            {book.sheets.length > 1 && (
              <button type="button" onClick={() => void exportPdf('all')} disabled={exporting !== null} className={secondaryButton}>
                <Files className="h-4 w-4" />{exporting === 'all' ? 'Making PDF…' : `All machines (${book.sheets.length})`}
              </button>
            )}
            <button type="button" onClick={() => void exportPdf('sheet')} disabled={exporting !== null} className={primaryButton}>
              <Download className="h-4 w-4" />{exporting === 'sheet' ? 'Making PDF…' : 'Download PDF'}
            </button>
          </>
        )}
      >
        {/* One tab per machine */}
        <div className="flex items-end gap-1 overflow-x-auto border-b border-gray-100 px-3 pt-3 sm:px-4" role="tablist" aria-label="Machines">
          {book.sheets.map((item) => {
            const active = item.id === sheet.id;
            const rows = filledRows(item).length;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setBook((current) => ({ ...current, activeSheetId: item.id }))}
                className={`-mb-px inline-flex min-h-10 shrink-0 items-center gap-2 rounded-t-xl border px-4 text-sm font-semibold ${active ? 'border-gray-200 border-b-white bg-white text-green-800' : 'border-transparent text-gray-500 hover:bg-gray-50 hover:text-gray-800'}`}
              >
                <span className="max-w-[10rem] truncate">{item.machine.trim() || 'New machine'}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>{rows}</span>
              </button>
            );
          })}
          <button type="button" onClick={addMachine} className="mb-1 ml-1 inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-green-700 hover:bg-green-50">
            <Plus className="h-4 w-4" />Add machine
          </button>
        </div>

        {/* The machine's name, period and tools */}
        <div className="grid grid-cols-1 gap-3 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-[minmax(0,14rem)_minmax(0,20rem)_1fr] lg:items-end">
          <label className={labelClass}>Machine
            <input
              ref={machineInput}
              list={MACHINES_LIST_ID}
              value={sheet.machine}
              onChange={(event) => changeSheet((item) => ({ ...item, machine: event.target.value }))}
              maxLength={60}
              placeholder="e.g. YANMAR"
              className={inputClass}
            />
          </label>
          <label className={labelClass}>Period <span className="font-normal text-gray-400">(optional)</span>
            <input
              value={sheet.period}
              onChange={(event) => changeSheet((item) => ({ ...item, period: event.target.value }))}
              maxLength={80}
              placeholder="e.g. Wet season 2026"
              className={inputClass}
            />
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-1 lg:justify-end">
            <button type="button" onClick={() => setShowRates((open) => !open)} aria-expanded={showRates} className={`${secondaryButton} ${showRates ? 'border-green-600 text-green-800' : ''}`}>
              <Calculator className="h-4 w-4" />Rates
            </button>
            <button type="button" onClick={sortByDate} className={secondaryButton}><ArrowDownUp className="h-4 w-4" />Sort by date</button>
            <button type="button" onClick={() => void deleteMachine()} className={`${secondaryButton} hover:border-red-200 hover:bg-red-50 hover:text-red-700`}>
              <Trash2 className="h-4 w-4" />Delete machine
            </button>
          </div>
        </div>

        {showRates && (
          <div className="border-t border-gray-100 bg-gray-50/70 px-4 py-4 sm:px-5">
            <p className="text-sm text-gray-600">
              The green cells of {title} are computed with these rates. Cells you typed over keep what you typed. A machine you add starts with these rates.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {RATE_FIELDS.map(({ key, label, unit }) => (
                <label key={key} className={labelClass}>{label}
                  <input inputMode="decimal" value={sheet.rates[key]} onChange={(event) => setRate(key, event.target.value)} className={inputClass} />
                  <span className="mt-1 block text-xs font-normal text-gray-500">{unit}</span>
                </label>
              ))}
            </div>
            <button type="button" onClick={() => changeSheet((item) => ({ ...item, rates: { ...DEFAULT_RATES } }))} className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-green-700 hover:underline">
              <RotateCcw className="h-4 w-4" />Use the usual rates
            </button>
          </div>
        )}

        {!saved && (
          <p className="flex items-start gap-2 border-t border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800 sm:px-5" role="alert">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            This browser is not keeping your entries (a private window, or storage is full or blocked). Download the PDF before you close this page.
          </p>
        )}
      </SectionCard>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <StatCard label={areaLabel(tractor)} value={`${formatCell(totals.columns.area) || '0'} ha`} icon={LandPlot} />
        <StatCard label="Ani (harvest)" value={`${formatCell(totals.columns.ani) || '0'} sacks`} icon={Wheat} detail={`Hunos: ${formatCell(totals.columns.hunos) || '0'} sacks`} />
        <StatCard label="Total expenses" value={formatPeso(totals.expenses)} icon={Receipt} tone="soft" detail="Diesel through direct labor" />
        <StatCard label="Total sales" value={formatPeso(totals.sales)} icon={TrendingUp} detail={totals.columns.kilos ? `${formatCell(totals.columns.kilos)} kg sold` : undefined} />
        <div className="col-span-2 lg:col-span-1">
          <StatCard label={net < 0 ? 'Net loss' : 'Net income'} value={formatPeso(Math.abs(net))} icon={net < 0 ? TrendingDown : TrendingUp} tone={net < 0 ? 'warning' : 'dark'} detail="Sales less expenses" />
        </div>
      </div>

      <SectionCard
        title={`${title} rows`}
        description="Green cells are computed from the row; type in one to change it for that row. Rows left empty are not counted or printed."
        bodyClassName="p-0"
      >
        <LedgerGrid
          sheet={sheet}
          tractor={tractor}
          totals={totals}
          clients={clients}
          onCell={onCell}
          onAutoBlur={onAutoBlur}
          onHighlight={onHighlight}
          onRemove={onRemove}
          onAddRow={onAddRow}
        />
      </SectionCard>

      <p className="text-center text-xs text-gray-500">
        {saved ? 'Saved in this browser as you type. Use the same computer and browser to continue later.' : 'Not saved in this browser.'}
      </p>
    </div>
  );
}
