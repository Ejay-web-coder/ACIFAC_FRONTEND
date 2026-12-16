import { apiDelete, apiGet, apiPost } from '../../lib/api';

// Other income of the cooperative: money from outside its modules (donations,
// grants, bank interest, rent of the hall, ...), recorded by the office. Part
// of "Others" in the Dashboard's Net Income and Capital. Administrators only.

export interface OtherIncomeEntry {
  id: number;
  receivedOn: string;
  source: string;
  amount: number;
  reference: string | null;
  notes: string;
  recordedBy: string | null;
  createdAt: string;
}

/** The first choices for the source, shown while the office's own list cannot be loaded. Anything else may be typed. */
export const OTHER_INCOME_SOURCES = ['Donation', 'Grant / subsidy', 'Bank interest', 'Rent of hall or equipment', 'Sale of old assets', 'Refund'];

/** A choice the office keeps for the source (Other Income > Source). */
export interface OtherIncomeSource {
  id: number;
  name: string;
}

const mapEntry = (row: Record<string, unknown>): OtherIncomeEntry => ({ ...(row as unknown as OtherIncomeEntry), amount: Number(row.amount ?? 0) });

export async function fetchOtherIncome() {
  const data = await apiGet<{ data: Record<string, unknown>[]; total: string }>('/api/other-income');
  return { entries: data.data.map(mapEntry), total: Number(data.total) };
}

export async function recordOtherIncome(payload: { receivedOn: string; source: string; amount: string; reference?: string; notes?: string }) {
  const data = await apiPost<{ data: Record<string, unknown> }>('/api/other-income', payload);
  return mapEntry(data.data);
}

export const deleteOtherIncome = (id: number) => apiDelete<{ success: boolean }>(`/api/other-income/${id}`);

export async function fetchOtherIncomeSources() {
  const data = await apiGet<{ data: OtherIncomeSource[] }>('/api/other-income/sources');
  return data.data;
}

export async function addOtherIncomeSource(name: string) {
  const data = await apiPost<{ data: OtherIncomeSource }>('/api/other-income/sources', { name });
  return data.data;
}

/** Entries already recorded with the choice keep their source. */
export const removeOtherIncomeSource = (id: number) => apiDelete<{ success: boolean }>(`/api/other-income/sources/${id}`);
