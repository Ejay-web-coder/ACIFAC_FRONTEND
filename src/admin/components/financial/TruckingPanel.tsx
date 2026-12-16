// The trucking record on the Financial Record page: one sheet per truck, as the
// office keeps it in Excel ("TRUCKING RECORD"), with the shares computed as on
// the sheet. An Excel file in that layout can be imported (shown first, then
// added), and every sheet can be downloaded as Excel or PDF. Kept in this browser.
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Calculator, Download, FileSpreadsheet, FileUp, Files, HandCoins, Plus, Receipt, RotateCcw, Trash2, TriangleAlert, Truck, TrendingUp, UserRound, Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { SectionCard, StatCard } from '../../../app/components/common/UiKit';
import { confirmAction } from '../../../app/components/common/ConfirmDialog';
import { fetchMachineryCatalog } from '../../../app/services/authApi';
import { formatPeso } from '../../../utils/money';
import { Modal, inputClass, labelClass, primaryButton, secondaryButton } from '../machinery/shared';
import { formatCell, sheetDate } from './financialRecord';
import { PAPER_SIZES, loadPaper, savePaper, type PaperSize } from './financialRecordPdf';
import { TruckingGrid, type TruckCellField } from './TruckingGrid';
import { downloadTruckingWorkbook, planTruckingImport, readTruckingWorkbook, type TruckingImportPlan } from './truckingExcel';
import { downloadTruckingPdf } from './truckingPdf';
import {
  DEFAULT_TRUCK_RATES, filledTruckRows, isTruckRowEmpty, loadTruckingBook, newTruckRow, newTruckSheet, nextMark, saveTruckingBook, truckCells, truckSheetTitle,
  truckTotals, type TruckAutoField, type TruckRateKey, type TruckRow, type TruckSheet, type TruckingBook,
} from './truckingRecord';

const TRUCKS_LIST_ID = 'trucking-record-trucks';
const CARGOES = ['CORN', 'PALAY', 'ONION'];

export function TruckingRecord() {
  const [book, setBook] = useState<TruckingBook>(() => loadTruckingBook());
  const [saved, setSaved] = useState(true);
  const [paper, setPaper] = useState<PaperSize>(loadPaper);
  const [showRates, setShowRates] = useState(false);
  const [busy, setBusy] = useState<'pdf' | 'pdfAll' | 'excel' | 'read' | null>(null);
  const [plan, setPlan] = useState<TruckingImportPlan | null>(null);
  const [truckNames, setTruckNames] = useState<string[]>([]);
  const bookRef = useRef(book);
  const focusRow = useRef<string | null>(null);
  const focusTruck = useRef(false);
  const truckInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bookRef.current = book;
    setSaved(saveTruckingBook(book));
    if (focusRow.current) {
      const id = focusRow.current;
      focusRow.current = null;
      document.querySelector<HTMLInputElement>(`tr[data-row-id="${CSS.escape(id)}"] input:not([type="date"])`)?.focus();
    }
    if (focusTruck.current) {
      focusTruck.current = false;
      truckInput.current?.focus();
    }
  }, [book]);

  useEffect(() => { savePaper(paper); }, [paper]);

  // The cooperative's trucks, suggested as sheet names.
  useEffect(() => {
    let active = true;
    fetchMachineryCatalog()
      .then((machines) => {
        if (!active) return;
        const trucks = machines.filter((machine) => !machine.parentMachineryId && /truck/i.test(`${machine.type ?? ''} ${machine.name}`));
        setTruckNames([...new Set(trucks.map((machine) => machine.name.trim()).filter(Boolean))]);
      })
      .catch(() => { /* suggestions only */ });
    return () => { active = false; };
  }, []);

  const sheet = book.sheets.find((item) => item.id === book.activeSheetId) ?? book.sheets[0];
  const cells = useMemo(() => truckCells(sheet), [sheet]);
  const totals = useMemo(() => truckTotals(sheet, cells), [sheet, cells]);
  const title = truckSheetTitle(sheet);
  const particulars = useMemo(
    () => [...new Set(book.sheets.flatMap((item) => item.rows.map((row) => row.particulars.trim())).filter((name) => name && !/^back[\s-]*load/i.test(name)))].sort((a, b) => a.localeCompare(b)),
    [book.sheets],
  );
  const cargoes = useMemo(
    () => [...new Set([...CARGOES, ...book.sheets.flatMap((item) => item.rows.map((row) => row.cargo.trim().toUpperCase())).filter(Boolean)])],
    [book.sheets],
  );

  const changeSheet = useCallback((change: (current: TruckSheet) => TruckSheet) => {
    setBook((current) => ({ ...current, sheets: current.sheets.map((item) => (item.id === current.activeSheetId ? change(item) : item)) }));
  }, []);

  const changeRow = useCallback((rowId: string, change: (row: TruckRow) => TruckRow) => {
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

  const onCell = useCallback((rowId: string, field: TruckCellField, value: string) => {
    changeRow(rowId, (row) => {
      if (field === 'date' || field === 'particulars' || field === 'cargo') return { ...row, [field]: value };
      const values = { ...row.values, [field]: value };
      const auto = field === 'pamasahe' || field === 'maintenance' || field === 'driver' || field === 'coop' || field === 'netIncome';
      return auto ? { ...row, values, manual: { ...row.manual, [field]: true } } : { ...row, values };
    });
  }, [changeRow]);

  const onAutoBlur = useCallback((rowId: string, field: TruckAutoField) => {
    changeRow(rowId, (row) => {
      if (!row.manual[field] || (row.values[field] ?? '').trim()) return row;
      const manual = { ...row.manual };
      const values = { ...row.values };
      delete manual[field];
      delete values[field];
      return { ...row, manual, values };
    });
  }, [changeRow]);

  const onMark = useCallback((rowId: string) => changeRow(rowId, (row) => {
    const mark = nextMark(row.mark);
    const next = { ...row };
    if (mark) next.mark = mark; else delete next.mark;
    return next;
  }), [changeRow]);

  const onBackload = useCallback((rowId: string) => {
    const added = newTruckRow('BACKLOAD');
    focusRow.current = added.id;
    setBook((current) => ({
      ...current,
      sheets: current.sheets.map((item) => {
        const index = item.rows.findIndex((row) => row.id === rowId);
        if (index < 0) return item;
        // Under the row and the backloads already under it.
        let at = index + 1;
        while (at < item.rows.length && /^back[\s-]*load/i.test(item.rows[at].particulars.trim())) at += 1;
        const rows = [...item.rows];
        rows.splice(at, 0, added);
        return { ...item, rows };
      }),
    }));
  }, []);

  const onRemove = useCallback((rowId: string) => {
    const owner = bookRef.current.sheets.find((item) => item.rows.some((row) => row.id === rowId));
    if (!owner) return;
    const index = owner.rows.findIndex((row) => row.id === rowId);
    const removed = owner.rows[index];
    setBook((current) => ({
      ...current,
      sheets: current.sheets.map((item) => (item.id === owner.id ? { ...item, rows: item.rows.filter((row) => row.id !== rowId) } : item)),
    }));
    if (isTruckRowEmpty(removed)) return;
    toast(`Row ${index + 1}${removed.particulars.trim() ? ` (${removed.particulars.trim()})` : ''} deleted`, {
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
    const row = newTruckRow();
    focusRow.current = row.id;
    changeSheet((item) => ({ ...item, rows: [...item.rows, row] }));
  }, [changeSheet]);

  const addTruck = () => {
    const added = newTruckSheet('', sheet.rates);
    focusTruck.current = true;
    setBook((current) => ({ ...current, sheets: [...current.sheets, added], activeSheetId: added.id }));
  };

  const deleteTruck = async () => {
    const count = filledTruckRows(sheet).length;
    const message = count
      ? `Delete the ${title} sheet and its ${count} ${count === 1 ? 'row' : 'rows'}? This cannot be undone.`
      : `Delete the ${title} sheet?`;
    if (!(await confirmAction(message, { confirmLabel: 'Delete', danger: true }))) return;
    setBook((current) => {
      const index = current.sheets.findIndex((item) => item.id === sheet.id);
      const sheets = current.sheets.filter((item) => item.id !== sheet.id);
      if (!sheets.length) {
        const fresh = newTruckSheet();
        return { version: 1, activeSheetId: fresh.id, sheets: [fresh] };
      }
      return { ...current, sheets, activeSheetId: sheets[Math.min(index, sheets.length - 1)].id };
    });
    toast.success(`${title} sheet deleted`);
  };

  const setRate = (key: TruckRateKey, value: string) => changeSheet((item) => ({ ...item, rates: { ...item.rates, [key]: value } }));

  const download = async (kind: 'pdf' | 'pdfAll' | 'excel') => {
    const sheets = (kind === 'pdfAll' || (kind === 'excel' && book.sheets.length > 1) ? book.sheets : [sheet]).filter((item) => filledTruckRows(item).length > 0);
    if (!sheets.length) {
      toast.error(kind === 'pdf' ? `Enter at least one trip for ${title} first.` : 'Enter at least one trip first.');
      return;
    }
    setBusy(kind);
    try {
      if (kind === 'excel') await downloadTruckingWorkbook(sheets);
      else await downloadTruckingPdf(sheets, paper);
      const what = sheets.length === 1 ? truckSheetTitle(sheets[0]) : `${sheets.length} trucks`;
      toast.success(`${what} ${kind === 'excel' ? 'Excel file' : 'PDF'} downloaded`);
    } catch (error) {
      console.error('Trucking record download failed:', error);
      toast.error(`Unable to make the ${kind === 'excel' ? 'Excel file' : 'PDF'}. Please try again.`);
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy('read');
    try {
      const next = planTruckingImport(await readTruckingWorkbook(file));
      if (!next.sheets.length) {
        toast.error(`No trucking record found in ${file.name}. It needs a heading row with FARE and NET KG or PAMASAHE.`);
        return;
      }
      setPlan(next);
    } catch (error) {
      console.error('Trucking record import failed:', error);
      toast.error('Unable to read the file. Save it as .xlsx and try again.');
    } finally {
      setBusy(null);
    }
  };

  // The imported sheets are added; an untouched sheet (no trips yet) is replaced by the first one.
  const confirmImport = () => {
    if (!plan) return;
    const before = bookRef.current;
    const imported = plan.sheets.map((item) => ({ ...item.sheet, rows: [...item.sheet.rows, newTruckRow()] }));
    setBook((current) => {
      const active = current.sheets.find((item) => item.id === current.activeSheetId) ?? current.sheets[0];
      const replace = filledTruckRows(active).length === 0;
      const sheets = replace
        ? current.sheets.flatMap((item) => (item.id === active.id
          ? imported.map((added, index) => (index === 0 && active.truck.trim() ? { ...added, truck: active.truck, period: active.period } : added))
          : [item]))
        : [...current.sheets, ...imported];
      return { ...current, sheets, activeSheetId: imported[0].id };
    });
    const trips = plan.sheets.reduce((count, item) => count + item.sheet.rows.length, 0);
    toast.success(`${trips} ${trips === 1 ? 'row' : 'rows'} imported from ${plan.fileName}`, {
      action: { label: 'Undo', onClick: () => setBook(before) },
    });
    setPlan(null);
  };

  const sharePercent = 100 - (Number(sheet.rates.driverPercent) || 0);

  return (
    <div className="space-y-4 sm:space-y-5">
      <datalist id={TRUCKS_LIST_ID}>{truckNames.map((name) => <option key={name} value={name} />)}</datalist>
      <input ref={fileInput} type="file" accept=".xlsx,.xls,.xlsm,.csv" className="hidden" onChange={(event) => void onFile(event)} />

      <SectionCard
        title="Trucking record"
        description="One sheet per truck, as on the Excel trucking record. Import that file, or type the trips in."
        bodyClassName="p-0"
        actions={(
          <>
            <button type="button" onClick={() => fileInput.current?.click()} disabled={busy !== null} className={secondaryButton}>
              <FileUp className="h-4 w-4" />{busy === 'read' ? 'Reading…' : 'Import Excel'}
            </button>
            <button type="button" onClick={() => void download('excel')} disabled={busy !== null} className={secondaryButton} title={book.sheets.length > 1 ? 'Every truck, one Excel sheet each' : undefined}>
              <FileSpreadsheet className="h-4 w-4" />{busy === 'excel' ? 'Making file…' : 'Excel'}
            </button>
            <label className="sr-only" htmlFor="trucking-record-paper">Paper size</label>
            <select id="trucking-record-paper" value={paper} onChange={(event) => setPaper(event.target.value as PaperSize)} className="h-10 rounded-xl border border-gray-300 bg-white px-3 text-sm" title="Paper size (landscape)">
              {PAPER_SIZES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
            {book.sheets.length > 1 && (
              <button type="button" onClick={() => void download('pdfAll')} disabled={busy !== null} className={secondaryButton}>
                <Files className="h-4 w-4" />{busy === 'pdfAll' ? 'Making PDF…' : `All trucks (${book.sheets.length})`}
              </button>
            )}
            <button type="button" onClick={() => void download('pdf')} disabled={busy !== null} className={primaryButton}>
              <Download className="h-4 w-4" />{busy === 'pdf' ? 'Making PDF…' : 'Download PDF'}
            </button>
          </>
        )}
      >
        <div className="flex items-end gap-1 overflow-x-auto border-b border-gray-100 px-3 pt-3 sm:px-4" role="tablist" aria-label="Trucks">
          {book.sheets.map((item) => {
            const active = item.id === sheet.id;
            const rows = filledTruckRows(item).length;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setBook((current) => ({ ...current, activeSheetId: item.id }))}
                className={`-mb-px inline-flex min-h-10 shrink-0 items-center gap-2 rounded-t-xl border px-4 text-sm font-semibold ${active ? 'border-gray-200 border-b-white bg-white text-green-800' : 'border-transparent text-gray-500 hover:bg-gray-50 hover:text-gray-800'}`}
              >
                <span className="max-w-[10rem] truncate">{item.truck.trim() || 'New truck'}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>{rows}</span>
              </button>
            );
          })}
          <button type="button" onClick={addTruck} className="mb-1 ml-1 inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-green-700 hover:bg-green-50">
            <Plus className="h-4 w-4" />Add truck
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-[minmax(0,14rem)_minmax(0,20rem)_1fr] lg:items-end">
          <label className={labelClass}>Truck
            <input
              ref={truckInput}
              list={TRUCKS_LIST_ID}
              value={sheet.truck}
              onChange={(event) => changeSheet((item) => ({ ...item, truck: event.target.value }))}
              maxLength={60}
              placeholder="e.g. ISUZU FORWARD"
              className={inputClass}
            />
          </label>
          <label className={labelClass}>Period <span className="font-normal text-gray-400">(optional)</span>
            <input
              value={sheet.period}
              onChange={(event) => changeSheet((item) => ({ ...item, period: event.target.value }))}
              maxLength={80}
              placeholder="e.g. 2026"
              className={inputClass}
            />
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-1 lg:justify-end">
            <button type="button" onClick={() => setShowRates((open) => !open)} aria-expanded={showRates} className={`${secondaryButton} ${showRates ? 'border-green-600 text-green-800' : ''}`}>
              <Calculator className="h-4 w-4" />Shares
            </button>
            <button type="button" onClick={() => void deleteTruck()} className={`${secondaryButton} hover:border-red-200 hover:bg-red-50 hover:text-red-700`}>
              <Trash2 className="h-4 w-4" />Delete truck
            </button>
          </div>
        </div>

        {showRates && (
          <div className="border-t border-gray-100 bg-gray-50/70 px-4 py-4 sm:px-5">
            <p className="text-sm text-gray-600">
              What is shared is the trip&apos;s pamasahe less its expenses and food (a backload counts with the trip above it).
              Maintenance is taken first; the rest goes to the driver and the cooperative. Net income is maintenance plus the cooperative&apos;s share.
            </p>
            <div className="mt-3 grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-3">
              <label className={labelClass}>Maintenance
                <input inputMode="decimal" value={sheet.rates.maintenancePercent} onChange={(event) => setRate('maintenancePercent', event.target.value)} className={inputClass} />
                <span className="mt-1 block text-xs font-normal text-gray-500">% of what is shared</span>
              </label>
              <label className={labelClass}>Driver
                <input inputMode="decimal" value={sheet.rates.driverPercent} onChange={(event) => setRate('driverPercent', event.target.value)} className={inputClass} />
                <span className="mt-1 block text-xs font-normal text-gray-500">% of what is left</span>
              </label>
              <div className={labelClass}>Cooperative
                <p className="mt-1 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm tabular-nums text-gray-700">{formatCell(sharePercent)}%</p>
                <span className="mt-1 block text-xs font-normal text-gray-500">the rest, after the driver</span>
              </div>
            </div>
            <button type="button" onClick={() => changeSheet((item) => ({ ...item, rates: { ...DEFAULT_TRUCK_RATES } }))} className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-green-700 hover:underline">
              <RotateCcw className="h-4 w-4" />Use 20% / 40% / 60%
            </button>
          </div>
        )}

        {!saved && (
          <p className="flex items-start gap-2 border-t border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800 sm:px-5" role="alert">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            This browser is not keeping your entries (a private window, or storage is full or blocked). Download the Excel file before you close this page.
          </p>
        )}
      </SectionCard>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-6">
        <StatCard label="Trips" value={String(totals.trips)} icon={Truck} detail={`${formatCell(totals.columns.netKg) || '0'} kg carried`} />
        <StatCard label="Pamasahe" value={formatPeso(totals.columns.pamasahe)} icon={TrendingUp} />
        <StatCard label="Expenses and food" value={formatPeso(totals.columns.expenses + totals.columns.food)} icon={Receipt} tone="soft" />
        <StatCard label="Driver" value={formatPeso(totals.columns.driver)} icon={UserRound} tone="soft" />
        <StatCard label="Net income" value={formatPeso(totals.columns.netIncome)} icon={Wallet} tone="dark" detail={`Maintenance ${formatPeso(totals.columns.maintenance)}`} />
        <StatCard label="Utang" value={formatPeso(totals.columns.utang)} icon={HandCoins} tone={totals.columns.utang ? 'warning' : 'soft'} />
      </div>

      <SectionCard
        title={`${title} trips`}
        description="Green cells are computed; type in one to change it for that row. Write BACKLOAD for a return load: it counts with the trip above it."
        bodyClassName="p-0"
      >
        <TruckingGrid
          sheet={sheet}
          cells={cells}
          totals={totals}
          particulars={particulars}
          cargoes={cargoes}
          onCell={onCell}
          onAutoBlur={onAutoBlur}
          onMark={onMark}
          onBackload={onBackload}
          onRemove={onRemove}
          onAddRow={onAddRow}
        />
      </SectionCard>

      <p className="text-center text-xs text-gray-500">
        {saved ? 'Saved in this browser as you type. Use the same computer and browser to continue later, or download the Excel file.' : 'Not saved in this browser.'}
      </p>

      {plan && <ImportPreview plan={plan} onCancel={() => setPlan(null)} onConfirm={confirmImport} />}
    </div>
  );
}

function ImportPreview({ plan, onCancel, onConfirm }: { plan: TruckingImportPlan; onCancel: () => void; onConfirm: () => void }) {
  const rows = plan.sheets.reduce((count, item) => count + item.sheet.rows.length, 0);
  return (
    <Modal
      title="Import trucking record"
      description={`${plan.fileName}: ${rows} ${rows === 1 ? 'row' : 'rows'} on ${plan.sheets.length} ${plan.sheets.length === 1 ? 'sheet' : 'sheets'}. Nothing is added until you import.`}
      onClose={onCancel}
      wide
      footer={(
        <>
          <button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button>
          <button type="button" onClick={onConfirm} className={primaryButton}><FileUp className="h-4 w-4" />Import {rows} {rows === 1 ? 'row' : 'rows'}</button>
        </>
      )}
    >
      <div className="space-y-5">
        {plan.sheets.map((item) => {
          const cells = truckCells(item.sheet);
          const totals = truckTotals(item.sheet, cells);
          return (
            <section key={item.name} className="space-y-2">
              <h3 className="text-sm font-semibold text-gray-900">
                {item.name} <span className="font-normal text-gray-500">→ truck “{truckSheetTitle(item.sheet)}”, {totals.trips} {totals.trips === 1 ? 'trip' : 'trips'}, shares {item.sheet.rates.maintenancePercent}% / {item.sheet.rates.driverPercent}% / {100 - Number(item.sheet.rates.driverPercent)}%</span>
              </h3>
              <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                {[['Pamasahe', totals.columns.pamasahe], ['Expenses and food', totals.columns.expenses + totals.columns.food], ['Net income', totals.columns.netIncome], ['Utang', totals.columns.utang]].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-gray-200 px-3 py-2">
                    <dt className="text-xs text-gray-500">{label}</dt>
                    <dd className="font-semibold tabular-nums text-gray-900">{formatPeso(Number(value))}</dd>
                  </div>
                ))}
              </dl>
              <div className="max-h-56 overflow-auto rounded-xl border border-gray-200">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-gray-50 text-gray-600">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-semibold">Date</th>
                      <th className="px-2 py-1.5 text-left font-semibold">Particulars</th>
                      <th className="px-2 py-1.5 text-left font-semibold">Cargo</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Pamasahe</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Expenses</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Net income</th>
                    </tr>
                  </thead>
                  <tbody>
                    {item.sheet.rows.map((row) => {
                      const values = cells.get(row.id);
                      const tone = row.mark === 'yellow' ? 'bg-yellow-100' : row.mark === 'red' ? 'bg-red-100' : '';
                      return (
                        <tr key={row.id} className={`border-t border-gray-100 ${tone}`}>
                          <td className="px-2 py-1 tabular-nums">{sheetDate(row.date)}</td>
                          <td className="px-2 py-1">{row.particulars}</td>
                          <td className="px-2 py-1">{row.cargo}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{formatCell(values?.pamasahe ?? null)}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{formatCell(values?.expenses ?? null)}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{formatCell(values?.netIncome ?? null)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {item.typedOver > 0 && (
                <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  {item.typedOver} computed {item.typedOver === 1 ? 'cell differs' : 'cells differ'} from the formula and {item.typedOver === 1 ? 'is' : 'are'} kept as on the sheet (amber on screen). Clear one to let the system compute it.
                </p>
              )}
              {item.skipped.length > 0 && (
                <details className="text-sm text-gray-600">
                  <summary className="cursor-pointer">{item.skipped.length} {item.skipped.length === 1 ? 'row' : 'rows'} left out</summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {item.skipped.map((skip) => <li key={skip.sheetRow}>Row {skip.sheetRow} ({skip.text}): {skip.reason}</li>)}
                  </ul>
                </details>
              )}
            </section>
          );
        })}
        {plan.ignored.length > 0 && (
          <p className="text-xs text-gray-500">Sheets without the trucking headings, not imported: {plan.ignored.join(', ')}.</p>
        )}
      </div>
    </Modal>
  );
}
