import { apiDelete, apiGet, apiPut } from '../../lib/api';

// Patronage & Dividends entered per member. For each kind and year:
//   pool             from the Cash Ledger: 35% of the year's overall income
//                    (receipts minus disbursements)
//   rate             = pool / total of all members (typed in by the office)
//   member's amount  = rate x the member's total (typed in by the office)
// The server works out the amounts; the page shows the same sum as the admin types.

export type DistributionKind = 'patronage' | 'dividends';
export const DISTRIBUTION_KINDS: DistributionKind[] = ['patronage', 'dividends'];
export const DISTRIBUTION_LABELS: Record<DistributionKind, string> = { patronage: 'Patronage refund', dividends: 'Dividends' };

export interface DistributionYearFigures {
  /** The pool as the Cash Ledger gave it at the last save. */
  pool: number;
  allMembersTotal: number;
  rate: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface MemberDistributionFigures {
  memberTotal: number;
  rate: number;
  amount: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface DistributionKindSummary {
  label: string;
  /** Percent of the overall income that makes the pool (35). */
  percent: number;
  /** The pool as the Cash Ledger gives it now. */
  systemPool: number;
  saved: DistributionYearFigures | null;
  members: number;
  totalAmount: number;
}

export interface DistributionMemberRow {
  memberId: number;
  memberNumber: string | null;
  name: string;
  status: string;
  patronage: MemberDistributionFigures | null;
  dividends: MemberDistributionFigures | null;
}

export interface DistributionYear {
  year: number;
  from: string;
  asOf: string;
  yearComplete: boolean;
  /** The year's overall income from the Cash Ledger: receipts minus disbursements. */
  netIncome: number;
  /** The Cash Ledger year it comes from (exists false when the ledger has no such year). */
  ledger?: { exists: boolean; receipts: number; disbursements: number };
  kinds: Record<DistributionKind, DistributionKindSummary>;
  members: DistributionMemberRow[];
}

export interface MyDistribution {
  kind: DistributionKind;
  label: string;
  year: number;
  memberTotal: number;
  rate: number;
  amount: number;
  updatedAt: string;
}

export async function fetchDistributions(year: number) {
  return (await apiGet<{ data: DistributionYear }>(`/api/distributions?year=${year}`)).data;
}

export async function saveMemberDistribution(kind: DistributionKind, year: number, memberId: number, figures: { allMembersTotal: string; memberTotal: string }) {
  return (await apiPut<{ data: MemberDistributionFigures; message: string }>(`/api/distributions/${kind}/${year}/members/${memberId}`, figures));
}

export async function saveDistributionYear(kind: DistributionKind, year: number, allMembersTotal: string) {
  return (await apiPut<{ data: DistributionYearFigures; message: string }>(`/api/distributions/${kind}/${year}`, { allMembersTotal }));
}

export async function deleteMemberDistribution(kind: DistributionKind, year: number, memberId: number) {
  return apiDelete<{ message: string }>(`/api/distributions/${kind}/${year}/members/${memberId}`);
}

export async function fetchMyDistributions() {
  return (await apiGet<{ data: MyDistribution[] }>('/api/distributions/me')).data;
}

/** The member's amount as the server works it out: pool x member / all, rounded half up to the centavo. */
export function previewAmount(pool: number, allMembersTotal: number, memberTotal: number) {
  if (!(allMembersTotal > 0) || !(pool > 0) || !(memberTotal >= 0)) return { rate: 0, amount: 0 };
  const cents = (value: number) => BigInt(Math.round(value * 100));
  const [p, a, m] = [cents(pool), cents(allMembersTotal), cents(memberTotal)];
  return { rate: pool / allMembersTotal, amount: Number((p * m * 2n + a) / (a * 2n)) / 100 };
}

/** 0.035 -> "3.5000%" */
export const ratePercent = (rate: number) => `${(rate * 100).toLocaleString('en-PH', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}%`;

export interface DistributionMemberMatch {
  id: number;
  member_number: string | null;
  full_name: string;
  status: string;
}

/** Members by name or member ID for the quick search: every member not archived (inactive ones too). */
export async function searchDistributionMembers(search: string) {
  const params = new URLSearchParams({ search: search.trim(), status: 'all', limit: '8', page: '1' });
  return (await apiGet<{ data: DistributionMemberMatch[] }>(`/api/members?${params}`)).data;
}
