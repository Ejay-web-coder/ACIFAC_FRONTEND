// An Operation Record or Trucking book (harvester ledgers or trucking record) that every
// administrator shares. Save sends it to the server; opening the page shows the
// saved copy. What is typed is also kept in this browser as it is typed, so
// changes not saved yet survive a reload; they are marked unsaved until Save.
//
// Someone else may save while you edit. Your changes are never replaced without
// asking: a newer saved copy is shown as a notice (open theirs, or save yours over
// it), and with no unsaved changes here the newer copy is simply shown.
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { toast } from 'sonner';
import { confirmAction } from '../../../app/components/common/ConfirmDialog';
import { ApiError, errorMessage } from '../../../lib/api';
import { useLiveRefresh } from '../../../lib/liveUpdates';
import { formatDateTime } from '../../../utils/dateTime';
import { fetchSavedRecord, saveRecord, type RecordKind, type SavedInfo, type SavedRecord } from './financialRecordApi';

interface Book { activeSheetId: string; sheets: Array<{ id: string }> }

export interface SharedBookOptions<B extends Book> {
  kind: RecordKind;
  /** e.g. "harvester ledgers", in messages. */
  label: string;
  /** The book's localStorage key; the sync state is kept beside it. */
  storageKey: string;
  loadLocal: () => B;
  saveLocal: (book: B) => boolean;
  clean: (value: unknown) => B | null;
  hasRows: (book: B) => boolean;
}

export type SyncStatus = 'loading' | 'ready' | 'offline';

export interface SharedBookSync {
  status: SyncStatus;
  saved: SavedInfo;
  /** Changes here that are not on the server yet. */
  dirty: boolean;
  saving: boolean;
  /** A copy saved by someone else after the one these changes started from. */
  newer: SavedInfo | null;
  /** false when this browser would not keep the draft (private window, storage full). */
  keptLocally: boolean;
  save: () => Promise<void>;
  openSaved: () => Promise<void>;
}

interface SyncMeta { version: number; dirty: boolean }

const NOT_SAVED: SavedInfo = { version: 0, savedBy: null, savedAt: null };

function readMeta(key: string): SyncMeta | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? 'null') as Partial<SyncMeta> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return { version: Number.isInteger(parsed.version) ? Number(parsed.version) : 0, dirty: parsed.dirty === true };
  } catch {
    return null;
  }
}

function writeMeta(key: string, meta: SyncMeta) {
  try { window.localStorage.setItem(key, JSON.stringify(meta)); } catch { /* the book itself reports storage trouble */ }
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const savedByLine = (info: SavedInfo) => [info.savedBy || 'An administrator', info.savedAt ? formatDateTime(info.savedAt) : ''].filter(Boolean).join(', ');

export function useSharedBook<B extends Book>(options: SharedBookOptions<B>): [B, Dispatch<SetStateAction<B>>, SharedBookSync] {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const metaKey = `${options.storageKey}.sync`;

  const [initial] = useState(() => {
    const book = options.loadLocal();
    const meta = readMeta(metaKey);
    // Sheets typed before Save existed have no sync state: they are unsaved changes.
    return { book, meta: meta ?? { version: 0, dirty: options.hasRows(book) } };
  });
  const [book, setBook] = useState<B>(initial.book);
  const [status, setStatus] = useState<SyncStatus>('loading');
  const [saved, setSavedState] = useState<SavedInfo>({ ...NOT_SAVED, version: initial.meta.version });
  const [dirty, setDirtyState] = useState(initial.meta.dirty);
  const [saving, setSaving] = useState(false);
  const [newer, setNewer] = useState<SavedInfo | null>(null);
  const [keptLocally, setKeptLocally] = useState(true);

  const bookRef = useRef(book);
  const savedRef = useRef(saved);
  const dirtyRef = useRef(dirty);
  const savingRef = useRef(false);
  const editCount = useRef(0);
  const lastSheets = useRef(book.sheets);
  // The sheets put in from the server: not a change made here.
  const adoptedSheets = useRef<B['sheets'] | null>(null);

  const setSaved = useCallback((info: SavedInfo) => { savedRef.current = info; setSavedState(info); }, []);
  const setDirty = useCallback((value: boolean) => { dirtyRef.current = value; setDirtyState(value); }, []);

  // Kept in this browser on every change, the tab being looked at included.
  useEffect(() => {
    bookRef.current = book;
    setKeptLocally(optionsRef.current.saveLocal(book));
  }, [book]);

  // A change to the sheets (not just another tab) is unsaved until Save.
  useEffect(() => {
    if (book.sheets === lastSheets.current) return;
    lastSheets.current = book.sheets;
    if (book.sheets === adoptedSheets.current) return;
    editCount.current += 1;
    setDirty(true);
  }, [book.sheets, setDirty]);

  useEffect(() => { writeMeta(metaKey, { version: saved.version, dirty }); }, [metaKey, saved.version, dirty]);

  /** Shows the saved copy, staying on the same sheet when it is in it. */
  const adopt = useCallback((remote: SavedRecord) => {
    const next = optionsRef.current.clean(remote.book);
    if (!next) return false;
    const current = bookRef.current;
    const activeSheetId = next.sheets.some((sheet) => sheet.id === current.activeSheetId) ? current.activeSheetId : next.activeSheetId;
    const adopted = { ...next, activeSheetId };
    adoptedSheets.current = adopted.sheets;
    setBook(adopted);
    setSaved({ version: remote.version, savedBy: remote.savedBy, savedAt: remote.savedAt });
    setDirty(false);
    setNewer(null);
    return true;
  }, [setDirty, setSaved]);

  // What the server has: shown when nothing here is unsaved; otherwise a newer copy is a notice.
  const take = useCallback((remote: SavedRecord, opening: boolean) => {
    const info = { version: remote.version, savedBy: remote.savedBy, savedAt: remote.savedAt };
    if (remote.version === savedRef.current.version) {
      if (remote.version) setSaved(info);
      return;
    }
    if (!remote.book) return;
    if (!dirtyRef.current) {
      if (adopt(remote) && !opening) toast(`${capitalized(optionsRef.current.label)} updated: ${savedByLine(info)} saved changes.`);
      return;
    }
    setNewer(info);
  }, [adopt, setSaved]);

  useEffect(() => {
    let active = true;
    fetchSavedRecord(optionsRef.current.kind)
      .then((remote) => {
        if (!active) return;
        setStatus('ready');
        take(remote, true);
      })
      .catch(() => { if (active) setStatus('offline'); });
    return () => { active = false; };
  }, [take]);

  // Shows what others saved in the meantime. An answer that a save here overtook is dropped.
  const checkSaved = useCallback(() => {
    if (savingRef.current) return;
    const version = savedRef.current.version;
    fetchSavedRecord(optionsRef.current.kind)
      .then((remote) => {
        if (savingRef.current || savedRef.current.version !== version) return;
        setStatus('ready');
        take(remote, false);
      })
      .catch(() => { /* tried again on the next change or visit */ });
  }, [take]);

  // Within seconds of another admin's Save (live updates), and on coming back to the page.
  useLiveRefresh(['financial_record_books'], checkSaved);
  useEffect(() => {
    let last = Date.now();
    const check = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 5000) return;
      last = Date.now();
      checkSaved();
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [checkSaved]);

  const save = useCallback(async () => {
    if (savingRef.current) return;
    const { kind, label } = optionsRef.current;
    savingRef.current = true;
    setSaving(true);
    try {
      let replace = false;
      for (;;) {
        const edits = editCount.current;
        try {
          const info = await saveRecord(kind, bookRef.current, savedRef.current.version, replace);
          setSaved(info);
          setNewer(null);
          setStatus('ready');
          if (editCount.current === edits) setDirty(false);
          toast.success(`${capitalized(label)} saved. Every admin opens this copy now.`);
          return;
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 409 && error.code === 'STALE_COPY') || replace) throw error;
          const info: SavedInfo = {
            version: Number(error.data.version) || 0,
            savedBy: typeof error.data.savedBy === 'string' ? error.data.savedBy : null,
            savedAt: typeof error.data.savedAt === 'string' ? error.data.savedAt : null,
          };
          setNewer(info);
          const overwrite = await confirmAction(
            `${info.savedBy || 'Another admin'} saved the ${label}${info.savedAt ? ` (${formatDateTime(info.savedAt)})` : ''} after you opened this page, so your copy does not have their changes. Save yours over theirs? Their changes will be lost. Cancel keeps your changes here; the notice on the page can open their copy.`,
            { confirmLabel: 'Save over theirs', danger: true },
          );
          if (!overwrite) return;
          replace = true;
        }
      }
    } catch (error) {
      toast.error(`${errorMessage(error, 'Unable to save.')} Your changes are still kept in this browser.`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [setDirty, setSaved]);

  const openSaved = useCallback(async () => {
    const { kind, label } = optionsRef.current;
    if (dirtyRef.current && !(await confirmAction(
      `Open the saved ${label}? The changes you have not saved here will be lost.`,
      { confirmLabel: 'Open saved copy', danger: true },
    ))) return;
    try {
      const remote = await fetchSavedRecord(kind);
      setStatus('ready');
      if (!adopt(remote)) toast.error(`Nobody has saved the ${label} yet.`);
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to open the saved copy.'));
    }
  }, [adopt]);

  // Ctrl+S (or ⌘S) saves.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  return [book, setBook, { status, saved, dirty, saving, newer, keptLocally, save, openSaved }];
}
