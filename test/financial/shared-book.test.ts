// @vitest-environment happy-dom
// Financial Record Save (useSharedBook): opening shows the copy every admin
// saved, changes are unsaved until Save, and a copy saved by someone else in the
// meantime is never overwritten without asking. The server is a stand-in.
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/lib/api';
import {
  STORAGE_KEY, bookHasRows, cleanBook, loadBook, newBook, newRow, newSheet, saveBook, type FinancialRecordBook,
} from '../../src/admin/components/financial/financialRecord';
import { useSharedBook, type SharedBookSync } from '../../src/admin/components/financial/useSharedBook';

const api = vi.hoisted(() => ({ fetchSavedRecord: vi.fn(), saveRecord: vi.fn() }));
const confirm = vi.hoisted(() => ({ confirmAction: vi.fn() }));
vi.mock('../../src/admin/components/financial/financialRecordApi', () => api);
vi.mock('../../src/app/components/common/ConfirmDialog', () => confirm);
// Live updates: calling this is another admin's change arriving.
const live = vi.hoisted(() => ({ change: () => {} }));
vi.mock('../../src/lib/liveUpdates', () => ({ useLiveRefresh: (_tables: string[], onChange: () => void) => { live.change = onChange; } }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let current: { book: FinancialRecordBook; setBook: (change: (book: FinancialRecordBook) => FinancialRecordBook) => void; sync: SharedBookSync };

function Harness() {
  const [book, setBook, sync] = useSharedBook({
    kind: 'harvesters', label: 'harvester ledgers', storageKey: STORAGE_KEY,
    loadLocal: loadBook, saveLocal: saveBook, clean: cleanBook, hasRows: bookHasRows,
  });
  current = { book, setBook, sync };
  return null;
}

async function open() {
  root = createRoot(document.createElement('div'));
  await act(async () => { root.render(createElement(Harness)); });
  await act(async () => { await Promise.resolve(); });
}

const withMachine = (machine: string, client = 'Juan'): FinancialRecordBook => {
  const sheet = newSheet(machine);
  sheet.rows = [{ ...newRow(sheet.rates, '2026-12-01'), client, values: { ani: '100' } }];
  return { version: 1, activeSheetId: sheet.id, sheets: [sheet] };
};

const edit = (client: string) => act(async () => {
  current.setBook((book) => ({ ...book, sheets: book.sheets.map((sheet) => ({ ...sheet, rows: [{ ...sheet.rows[0], client }] })) }));
});

beforeEach(() => {
  window.localStorage.clear();
  api.fetchSavedRecord.mockReset();
  api.saveRecord.mockReset();
  confirm.confirmAction.mockReset();
});

afterEach(() => { act(() => root.unmount()); });

describe('Financial Record: Save for every admin', () => {
  it('nothing saved yet: a change is unsaved until Save, which sends it from version 0', async () => {
    api.fetchSavedRecord.mockResolvedValue({ book: null, version: 0, savedBy: null, savedAt: null });
    await open();
    expect(current.sync.status).toBe('ready');
    expect(current.sync.dirty).toBe(false);

    await edit('Pedro');
    expect(current.sync.dirty).toBe(true);

    api.saveRecord.mockResolvedValue({ version: 1, savedBy: 'Ms. A', savedAt: '2026-12-16T08:00:00Z' });
    await act(async () => { await current.sync.save(); });
    expect(api.saveRecord).toHaveBeenCalledWith('harvesters', current.book, 0, false);
    expect(current.sync.dirty).toBe(false);
    expect(current.sync.saved).toEqual({ version: 1, savedBy: 'Ms. A', savedAt: '2026-12-16T08:00:00Z' });
    expect(JSON.parse(window.localStorage.getItem(`${STORAGE_KEY}.sync`) ?? '{}')).toEqual({ version: 1, dirty: false });
  });

  it('opening shows the copy another admin saved; changing tabs is not a change', async () => {
    const saved = withMachine('KUBOTA');
    saved.sheets.push(newSheet('YANMAR'));
    api.fetchSavedRecord.mockResolvedValue({ book: saved, version: 4, savedBy: 'Mr. B', savedAt: '2026-12-16T09:00:00Z' });
    await open();
    expect(current.book.sheets.map((sheet) => sheet.machine)).toEqual(['KUBOTA', 'YANMAR']);
    expect(current.sync.saved.version).toBe(4);

    await act(async () => { current.setBook((book) => ({ ...book, activeSheetId: book.sheets[1].id })); });
    expect(current.sync.dirty).toBe(false);
  });

  it('sheets typed before Save existed count as unsaved, and are not replaced by a saved copy', async () => {
    saveBook(withMachine('MINE'));
    api.fetchSavedRecord.mockResolvedValue({ book: withMachine('THEIRS'), version: 2, savedBy: 'Mr. B', savedAt: '2026-12-16T09:00:00Z' });
    await open();
    expect(current.book.sheets[0].machine).toBe('MINE');
    expect(current.sync.dirty).toBe(true);
    expect(current.sync.newer).toEqual({ version: 2, savedBy: 'Mr. B', savedAt: '2026-12-16T09:00:00Z' });
  });

  it('someone saved after you opened it: Save asks, and Cancel keeps both', async () => {
    api.fetchSavedRecord.mockResolvedValue({ book: withMachine('KUBOTA'), version: 1, savedBy: 'Ms. A', savedAt: '2026-12-16T08:00:00Z' });
    await open();
    await edit('Pedro');

    api.saveRecord.mockRejectedValue(new ApiError('Mr. B saved it.', 409, 'STALE_COPY', undefined, { version: 2, savedBy: 'Mr. B', savedAt: '2026-12-16T09:00:00Z' }));
    confirm.confirmAction.mockResolvedValue(false);
    await act(async () => { await current.sync.save(); });
    expect(api.saveRecord).toHaveBeenCalledTimes(1);
    expect(current.sync.dirty).toBe(true);
    expect(current.sync.newer?.savedBy).toBe('Mr. B');
    expect(current.book.sheets[0].rows[0].client).toBe('Pedro');
  });

  it('someone saved after you opened it: Save over theirs sends replace', async () => {
    api.fetchSavedRecord.mockResolvedValue({ book: withMachine('KUBOTA'), version: 1, savedBy: 'Ms. A', savedAt: '2026-12-16T08:00:00Z' });
    await open();
    await edit('Pedro');

    api.saveRecord
      .mockRejectedValueOnce(new ApiError('Mr. B saved it.', 409, 'STALE_COPY', undefined, { version: 2, savedBy: 'Mr. B', savedAt: null }))
      .mockResolvedValueOnce({ version: 3, savedBy: 'Ms. A', savedAt: '2026-12-16T10:00:00Z' });
    confirm.confirmAction.mockResolvedValue(true);
    await act(async () => { await current.sync.save(); });
    expect(api.saveRecord).toHaveBeenLastCalledWith('harvesters', current.book, 1, true);
    expect(current.sync.saved.version).toBe(3);
    expect(current.sync.dirty).toBe(false);
    expect(current.sync.newer).toBeNull();
  });

  it('Open their copy drops the unsaved changes after asking', async () => {
    api.fetchSavedRecord.mockResolvedValue({ book: withMachine('KUBOTA'), version: 1, savedBy: 'Ms. A', savedAt: null });
    await open();
    await edit('Pedro');
    api.fetchSavedRecord.mockResolvedValue({ book: withMachine('KUBOTA', 'Maria'), version: 2, savedBy: 'Mr. B', savedAt: null });
    confirm.confirmAction.mockResolvedValue(true);
    await act(async () => { await current.sync.openSaved(); });
    expect(current.book.sheets[0].rows[0].client).toBe('Maria');
    expect(current.sync.dirty).toBe(false);
    expect(current.sync.saved.version).toBe(2);
  });

  it('another admin saves while it is open: shown at once, but never over unsaved changes', async () => {
    api.fetchSavedRecord.mockResolvedValue({ book: withMachine('KUBOTA'), version: 1, savedBy: 'Ms. A', savedAt: null });
    await open();
    api.fetchSavedRecord.mockResolvedValue({ book: withMachine('KUBOTA', 'Maria'), version: 2, savedBy: 'Mr. B', savedAt: null });
    await act(async () => { live.change(); });
    expect(current.book.sheets[0].rows[0].client).toBe('Maria');
    expect(current.sync.dirty).toBe(false);

    await edit('Pedro');
    api.fetchSavedRecord.mockResolvedValue({ book: withMachine('KUBOTA', 'Jose'), version: 3, savedBy: 'Mr. B', savedAt: null });
    await act(async () => { live.change(); });
    expect(current.book.sheets[0].rows[0].client).toBe('Pedro');
    expect(current.sync.newer?.version).toBe(3);
  });

  it('no connection: the copy in this browser stays, marked offline', async () => {
    saveBook(newBook());
    api.fetchSavedRecord.mockRejectedValue(new Error('Failed to fetch'));
    await open();
    expect(current.sync.status).toBe('offline');
  });
});
