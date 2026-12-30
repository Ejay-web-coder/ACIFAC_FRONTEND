// Cash Ledger: the calls to its own API (/api/cash-ledger). Nothing here touches
// any other part of the system; only the shared HTTP client (session cookie) is used.
// fetchLedgerIncome is also read by the admin dashboard (Overall Income).
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../lib/api';

export type EntryType = 'receipt' | 'disbursement';
export type CategoryType = 'income' | 'expense';

export interface LedgerYear {
  id: number;
  year: number;
  beginningBalance: string;
  /** The ending balance of the year before, kept in step (false: typed in, or the first year). */
  beginningCarried?: boolean;
  isClosed: boolean;
  entryCount: number;
  receipts: string;
  disbursements: string;
  endingBalance: string;
  /** Typed in on the Ledger tab's Cash in bank card; not an entry, so no balance includes it. null = not entered. */
  cashInBank: string | null;
  cashInBankAt: string | null;
  cashInBankBy: string | null;
}

export interface LedgerCategory {
  id: number;
  type: CategoryType;
  name: string;
  sortOrder: number;
  isActive: boolean;
  /** How many entries use it (most used first in the form). */
  uses: number;
}

export interface EntryLine { categoryId: number; amount: string }

export interface LedgerEntry {
  id: number;
  yearId: number;
  entryDate: string;
  entryType: EntryType;
  particulars: string;
  orNo: string | null;
  cvNo: string | null;
  remarks: string | null;
  importId: number | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  lines: EntryLine[];
}

export interface EntryInput {
  yearId: number;
  entryDate: string;
  entryType: EntryType;
  particulars: string;
  orNo?: string | null;
  cvNo?: string | null;
  remarks?: string | null;
  lines: EntryLine[];
}

export interface HistoryEvent {
  id: number;
  action: string;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  userName: string | null;
  createdAt: string;
}

export interface LedgerImport {
  id: number;
  yearId: number;
  fileName: string | null;
  entryCount: number;
  summary: Record<string, unknown> | null;
  importedBy: string | null;
  importedAt: string;
  undoneBy: string | null;
  undoneAt: string | null;
  remainingCount: number;
  editedCount: number;
}

export interface ImportEntryInput extends Omit<EntryInput, 'yearId'> { source: string }

const BASE = '/api/cash-ledger';
type Ok<T> = { success: true; data: T; message?: string };

export const fetchYears = async () => (await apiGet<Ok<LedgerYear[]>>(`${BASE}/years`)).data;

/**
 * A year's overall income (receipts minus disbursements, the beginning balance
 * left out) by category, with how the net is set aside and shared out. The
 * admin dashboard's Overall Income reads it, and the Patronage & Dividends
 * pools are taken from the same net.
 */
export interface LedgerIncome {
  year: number;
  exists: boolean;
  isClosed: boolean;
  /** The year's beginning balance; not part of the net. */
  beginning?: number;
  receipts: number;
  disbursements: number;
  net: number;
  income: Array<{ name: string; amount: number }>;
  expenses: Array<{ name: string; amount: number }>;
  statutoryFunds: Array<{ key: string; label: string; percent: number; amount: number }>;
  shares: Array<{ key: string; label: string; percent: number; amount: number }>;
  /** The years the ledger has, newest first. */
  years: number[];
}
export const fetchLedgerIncome = async (year?: number) => (await apiGet<Ok<LedgerIncome>>(`${BASE}/income${year ? `?year=${year}` : ''}`)).data;
// beginningBalance '': the ending balance of the year before, carried (kept in step).
export const addYear = (year: number, beginningBalance: string) => apiPost<Ok<LedgerYear>>(`${BASE}/years`, { year, beginningBalance });
export const updateYear = (id: number, changes: { beginningBalance?: string; beginningCarried?: boolean; isClosed?: boolean }) => apiPatch<Ok<LedgerYear>>(`${BASE}/years/${id}`, changes);
export const saveCashInBank = (id: number, cashInBank: string | null) => apiPut<Ok<LedgerYear>>(`${BASE}/years/${id}/cash-in-bank`, { cashInBank });
export const removeYear = (id: number) => apiDelete<Ok<null>>(`${BASE}/years/${id}`);

export const fetchBook = async (yearId: number) => (await apiGet<Ok<{ year: LedgerYear; entries: LedgerEntry[] }>>(`${BASE}/years/${yearId}/entries`)).data;
export const fetchEntry = async (id: number) => (await apiGet<Ok<LedgerEntry>>(`${BASE}/entries/${id}`)).data;
export const createEntry = (input: EntryInput) => apiPost<Ok<LedgerEntry>>(`${BASE}/entries`, input);
export const saveEntry = (id: number, input: EntryInput) => apiPut<Ok<LedgerEntry>>(`${BASE}/entries/${id}`, input);
export const deleteEntry = (id: number) => apiDelete<Ok<null>>(`${BASE}/entries/${id}`);
export const fetchHistory = async (id: number) =>
  (await apiGet<Ok<{ events: HistoryEvent[]; imported: { id: number; fileName: string | null; importedBy: string | null; importedAt: string } | null }>>(`${BASE}/entries/${id}/history`)).data;

export const fetchCategories = async () => (await apiGet<Ok<LedgerCategory[]>>(`${BASE}/categories`)).data;
export const addCategory = (type: CategoryType, name: string) => apiPost<Ok<LedgerCategory>>(`${BASE}/categories`, { type, name });
export const updateCategory = (id: number, changes: { name?: string; isActive?: boolean }) => apiPatch<Ok<LedgerCategory>>(`${BASE}/categories/${id}`, changes);
export const reorderCategories = (type: CategoryType, ids: number[]) => apiPut<Ok<LedgerCategory[]>>(`${BASE}/categories/order`, { type, ids });
export const deleteCategory = (id: number) => apiDelete<Ok<null>>(`${BASE}/categories/${id}`);

export const fetchParticulars = async () => (await apiGet<Ok<Array<{ name: string; uses: number }>>>(`${BASE}/particulars`)).data;
export const fetchLastEntryOf = async (particulars: string, type: EntryType, exclude?: number) =>
  (await apiGet<Ok<LedgerEntry | null>>(`${BASE}/last-entry?${new URLSearchParams({ particulars, type, ...(exclude ? { exclude: String(exclude) } : {}) })}`)).data;

export const fetchImports = async (yearId: number) => (await apiGet<Ok<LedgerImport[]>>(`${BASE}/years/${yearId}/imports`)).data;
export const importEntries = (yearId: number, body: { fileName: string; beginningBalance?: string; entries: ImportEntryInput[]; summary: Record<string, unknown> }) =>
  apiPost<Ok<LedgerImport>>(`${BASE}/years/${yearId}/imports`, body);
export const undoImport = (id: number) => apiDelete<Ok<{ removed: number }>>(`${BASE}/imports/${id}`);
/** Deletes the import from the history, with its entries when it was not undone. */
export const deleteImport = (id: number) => apiDelete<Ok<{ removed: number }>>(`${BASE}/imports/${id}/record`);
