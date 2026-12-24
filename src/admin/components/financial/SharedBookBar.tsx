// The Save button and the saved / unsaved line of a saved book (Operation Record or Trucking) (useSharedBook).
import { CheckCircle2, CircleDot, CloudOff, FolderOpen, Loader2, Save, TriangleAlert } from 'lucide-react';
import { primaryButton } from '../machinery/shared';
import { savedByLine, type SharedBookSync } from './useSharedBook';

export function SaveButton({ sync }: { sync: SharedBookSync }) {
  const nothingToSave = !sync.dirty && sync.saved.version > 0;
  return (
    <button
      type="button"
      onClick={() => void sync.save()}
      disabled={sync.saving || nothingToSave}
      className={`${primaryButton} relative`}
      title={nothingToSave ? 'Saved: nothing new to save' : 'Save for every admin (Ctrl+S)'}
    >
      {sync.saving ? <Loader2 className="h-4 w-4 animate-spin" /> : nothingToSave ? <CheckCircle2 className="h-4 w-4" /> : <Save className="h-4 w-4" />}
      {sync.saving ? 'Saving…' : nothingToSave ? 'Saved' : 'Save'}
      {sync.dirty && !sync.saving && <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-amber-500" aria-hidden="true" />}
    </button>
  );
}

/** One line under the card's heading: who saved last, or that there are unsaved changes; plus the notices. */
export function SyncNotice({ sync, label, download }: { sync: SharedBookSync; label: string; download: string }) {
  const { status, saved, dirty, newer, keptLocally } = sync;
  let line: { tone: string; icon: typeof CircleDot; text: string };
  if (status === 'loading') line = { tone: 'text-gray-500', icon: Loader2, text: `Opening the saved ${label}…` };
  else if (dirty) line = { tone: 'text-amber-800', icon: CircleDot, text: 'Unsaved changes. They are kept in this browser only; press Save (Ctrl+S) so every admin sees them.' };
  else if (saved.version > 0) line = { tone: 'text-green-800', icon: CheckCircle2, text: `Saved by ${savedByLine(saved)}. Every admin opens this copy.` };
  else line = { tone: 'text-gray-500', icon: CircleDot, text: `Nothing saved yet. Press Save to keep the ${label} for every admin.` };
  const Icon = line.icon;

  return (
    <>
      <p className={`flex items-start gap-2 border-b border-gray-100 px-4 py-2.5 text-sm sm:px-5 ${line.tone}`} role="status">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${status === 'loading' ? 'animate-spin' : ''}`} />{line.text}
      </p>
      {status === 'offline' && (
        <p className="flex items-start gap-2 border-b border-amber-100 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 sm:px-5" role="alert">
          <CloudOff className="mt-0.5 h-4 w-4 shrink-0" />
          The saved copy could not be opened (no connection?). This is the copy kept in this browser; press Save once you are back online.
        </p>
      )}
      {newer && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:px-5" role="alert">
          <p className="flex min-w-0 flex-1 items-start gap-2">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{savedByLine(newer)} saved the {label} after these changes were started, so this copy does not have theirs. Open their copy, or Save to put yours over it.</span>
          </p>
          <button type="button" onClick={() => void sync.openSaved()} className="inline-flex items-center gap-1.5 font-semibold text-amber-900 underline-offset-2 hover:underline">
            <FolderOpen className="h-4 w-4" />Open their copy
          </button>
        </div>
      )}
      {!keptLocally && (
        <p className="flex items-start gap-2 border-b border-red-100 bg-red-50 px-4 py-2.5 text-sm text-red-800 sm:px-5" role="alert">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          This browser is not keeping your entries (a private window, or storage is full or blocked). Save, or download the {download}, before you close this page.
        </p>
      )}
    </>
  );
}
