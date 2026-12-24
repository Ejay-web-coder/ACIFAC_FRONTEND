import { apiGet, apiPost } from '../../lib/api';

// Annual Book (Settings): each year of operations, saved. A year that has
// ended is saved by the system the first time the app is used after it; an
// administrator can save it again to take in entries typed late. The current
// year is shown live and is never saved.

export interface YearFigures {
  year: number;
  netIncome: { total: number; parts: { kadiwa: number; machinery: number; trucking: number; loans: number; others: number }; others: { membershipFees: number; duesFines: number; recorded: number } };
  overallIncome: { exists: boolean; receipts: number; disbursements: number; net: number };
  kadiwa: { sales: number; gross: number; costOfGoods: number; expenses: number; netSales: number };
  machinery: { bookings: number; bookingFees: number; services: number; serviceFeesCharged: number; serviceFeesCollected: number; bagSales: number; expenses: number };
  loans: { released: number; amountReleased: number; payments: number; collected: number; principal: number; interest: number; penalties: number };
  savings: { deposits: number; withdrawals: number; net: number };
  shareCapital: { contributions: number; paid: number };
  dues: { collected: number };
  attendance: { activities: number };
  members: { joined: number };
  /** Into the next year: members, share capital and savings as at December 31; the rest when it was saved. */
  carriedOver: { activeMembers: number; shareCapital: number; savings: number; unpaidLoans: number; kadiwaCapital: number; kadiwaStock: number };
}

export interface AnnualBookSummary {
  year: number;
  autoSaved: boolean;
  savedBy: string | null;
  savedAt: string | null;
  netIncome: number;
  /** null when the Cash Ledger has no such year. */
  overallIncome: number | null;
  kadiwaNetSales: number;
  loanCollected: number;
}

export interface SavedBook {
  year: number;
  figures: YearFigures;
  autoSaved: boolean;
  savedBy: string | null;
  savedAt: string;
}

export const fetchAnnualBooks = async () =>
  (await apiGet<{ success: boolean; data: { currentYear: number; current: AnnualBookSummary; years: AnnualBookSummary[] } }>('/api/annual-book')).data;

export const fetchAnnualBook = async (year: number) =>
  (await apiGet<{ success: boolean; data: { year: number; isCurrent: boolean; saved: SavedBook | null; live: YearFigures } }>(`/api/annual-book/${year}`)).data;

export const saveAnnualBook = async (year: number) =>
  (await apiPost<{ success: boolean; message: string; data: SavedBook }>(`/api/annual-book/${year}`)).data;
