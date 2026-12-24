// The saved copies (Operation Record and Trucking) on the server: one for the harvester
// ledgers, one for the trucking record, opened by every administrator.
import { apiGet, apiPut } from '../../../lib/api';

export type RecordKind = 'harvesters' | 'trucking';

export interface SavedInfo {
  /** 0 when nobody has saved it yet. */
  version: number;
  savedBy: string | null;
  savedAt: string | null;
}

export interface SavedRecord extends SavedInfo {
  book: unknown;
}

const BASE = '/api/financial-records';

export const fetchSavedRecord = async (kind: RecordKind) => (await apiGet<{ data: SavedRecord }>(`${BASE}/${kind}`)).data;

/** Refused with 409 (code STALE_COPY, and the saved copy's version, savedBy and savedAt) when someone saved after baseVersion, unless replace. */
export const saveRecord = async (kind: RecordKind, book: unknown, baseVersion: number, replace = false) =>
  (await apiPut<{ data: SavedInfo }>(`${BASE}/${kind}`, { book, baseVersion, replace })).data;
