// Cash Ledger data shared by its tabs: the years, the categories and the
// selected year's entries, with the ledger rows (debit, credit, running balance)
// worked out from them. Saving anything reloads the year, so every tab shows
// the new figures at once; so does a change saved by someone else (live updates).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { errorMessage } from '../lib/api';
import { useLiveRefresh } from '../lib/liveUpdates';
import { currentYear, getOperationYear, isPastYear } from '../lib/operationYear';
import { fetchBook, fetchCategories, fetchParticulars, fetchYears, type LedgerCategory, type LedgerEntry, type LedgerYear } from './api';
import { buildRows, type LedgerRow } from './calc';
import { centsOf } from './money';

const YEAR_KEY = 'acifac.cashLedger.yearId';

interface CashLedgerState {
  years: LedgerYear[];
  /** The selected year, with its totals as of the last load. */
  year: LedgerYear | null;
  selectYear: (id: number) => void;
  categories: LedgerCategory[];
  categoryById: Map<number, LedgerCategory>;
  entries: LedgerEntry[];
  /** Ledger order with debit, credit and running balance. */
  rows: LedgerRow[];
  /** The selected year's beginning balance in centavos. */
  beginning: number;
  /** Names already used as particulars, most used first. */
  particulars: string[];
  loading: boolean;
  error: string | null;
  /** Reloads the selected year's entries, the years and the names. */
  refresh: () => Promise<void>;
  refreshCategories: () => Promise<void>;
}

const CashLedgerContext = createContext<CashLedgerState | null>(null);

export function useCashLedger() {
  const value = useContext(CashLedgerContext);
  if (!value) throw new Error('useCashLedger must be used inside CashLedgerProvider');
  return value;
}

function storedYearId() {
  try { return Number(window.localStorage.getItem(YEAR_KEY)) || null; } catch { return null; }
}

export function CashLedgerProvider({ children }: { children: ReactNode }) {
  const [years, setYears] = useState<LedgerYear[]>([]);
  const [yearId, setYearId] = useState<number | null>(storedYearId);
  const [year, setYear] = useState<LedgerYear | null>(null);
  const [categories, setCategories] = useState<LedgerCategory[]>([]);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [particulars, setParticulars] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshCategories = useCallback(async () => {
    setCategories(await fetchCategories());
  }, []);

  const loadYears = useCallback(async () => {
    const list = await fetchYears();
    setYears(list);
    return list;
  }, []);

  // First load: the years and categories; the year shown is the earlier operation year picked under
  // Settings > Annual Book, else the one used last, else this year, else the newest.
  useEffect(() => {
    let active = true;
    Promise.all([loadYears(), refreshCategories(), fetchParticulars().then((rows) => rows.map((row) => row.name))])
      .then(([list, , names]) => {
        if (!active) return;
        setParticulars(names);
        const thisYear = currentYear();
        const operationYear = getOperationYear();
        const looked = isPastYear(operationYear) ? list.find((item) => item.year === operationYear)?.id : undefined;
        setYearId((current) => looked ?? (current && list.some((item) => item.id === current) ? current
          : list.find((item) => item.year === thisYear)?.id ?? list[0]?.id ?? null));
        if (!list.length) setLoading(false);
      })
      .catch((reason) => { if (active) { setError(errorMessage(reason, 'Unable to load the Cash Ledger.')); setLoading(false); } });
    return () => { active = false; };
  }, [loadYears, refreshCategories]);

  // The year on screen: a reload that finishes after another year was picked is dropped.
  const shownYearId = useRef(yearId);
  shownYearId.current = yearId;
  const loadBook = useCallback(async (id: number) => {
    const book = await fetchBook(id);
    if (shownYearId.current !== id) return;
    setYear(book.year);
    setEntries(book.entries);
  }, []);

  useEffect(() => {
    if (!yearId) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchBook(yearId)
      .then((book) => { if (active) { setYear(book.year); setEntries(book.entries); } })
      .catch((reason) => { if (active) setError(errorMessage(reason, 'Unable to load the ledger.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [yearId]);

  const selectYear = useCallback((id: number) => {
    setYearId(id);
    try { window.localStorage.setItem(YEAR_KEY, String(id)); } catch { /* only a convenience */ }
  }, []);

  const refresh = useCallback(async () => {
    // The selected year may have just been deleted: its book then fails to load, and another year is shown.
    const [list, bookError] = await Promise.all([
      loadYears(),
      yearId ? loadBook(yearId).then(() => null, (reason: unknown) => reason) : Promise.resolve(null),
      fetchParticulars().then((rows) => setParticulars(rows.map((row) => row.name))).catch(() => undefined),
      refreshCategories().catch(() => undefined),
    ]);
    if (bookError && list.some((item) => item.id === yearId)) throw bookError;
    setError(null);
    if (yearId && !list.some((item) => item.id === yearId)) {
      setYearId(list[0]?.id ?? null);
      if (!list.length) { setYear(null); setEntries([]); }
    } else if (!yearId && list.length) {
      selectYear(list[0].id);
    }
  }, [loadYears, loadBook, refreshCategories, yearId, selectYear]);

  // A failed reload keeps the figures shown; the next change loads them again.
  useLiveRefresh(['cash_ledger'], () => { refresh().catch(() => undefined); });

  const beginning = year ? centsOf(year.beginningBalance) : 0;
  const rows = useMemo(() => buildRows(beginning, entries), [beginning, entries]);
  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);

  const value = useMemo<CashLedgerState>(() => ({
    years, year, selectYear, categories, categoryById, entries, rows, beginning, particulars, loading, error, refresh, refreshCategories,
  }), [years, year, selectYear, categories, categoryById, entries, rows, beginning, particulars, loading, error, refresh, refreshCategories]);

  return <CashLedgerContext.Provider value={value}>{children}</CashLedgerContext.Provider>;
}
