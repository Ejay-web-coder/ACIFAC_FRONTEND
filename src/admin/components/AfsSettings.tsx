import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ExternalLink, FileText, Loader2, Pencil, Trash2, Upload, X, Check } from 'lucide-react';
import { errorMessage, openProtectedFile } from '../../lib/api';
import { formatDateTime } from '../../utils/dateTime';
import { confirmAction } from '../../app/components/common/ConfirmDialog';
import {
  AFS_ACCEPT, AFS_FIRST_YEAR, AFS_MAX_BYTES, afsFilePath, deleteAfsFile, fetchAfsFiles, updateAfsFile, uploadAfsFile, type AfsFile,
} from '../../app/services/afsApi';

// Settings → AFS: the cooperative's Audited Financial Statement of each year.
// Administrators upload its files (a year may have several: the statement, the
// auditor's report, the notes), open them, change their title or year, and
// delete them. Members do not see them.

const thisYear = () => new Date().getFullYear();
const yearOptions = () => Array.from({ length: thisYear() - AFS_FIRST_YEAR + 1 }, (_, index) => thisYear() - index);
const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const field = 'mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-blue-500';

export function AfsSettings() {
  const [files, setFiles] = useState<AfsFile[] | null>(null);
  const load = useCallback(() => {
    fetchAfsFiles().then((response) => setFiles(response.data)).catch((error) => toast.error(errorMessage(error, 'Unable to load the AFS files.')));
  }, []);
  useEffect(() => { load(); }, [load]);

  const byYear = useMemo(() => {
    const groups = new Map<number, AfsFile[]>();
    for (const file of files ?? []) groups.set(file.year, [...(groups.get(file.year) ?? []), file]);
    return [...groups.entries()].sort(([a], [b]) => b - a);
  }, [files]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-gray-900">Audited Financial Statements (AFS)</h2>
        <p className="mt-1 text-sm text-gray-600">
          Upload the cooperative&apos;s AFS of each year: the signed statement, the auditor&apos;s report, the notes or any other part.
          Only administrators can see these files.
        </p>
      </div>

      <UploadForm onUploaded={load} />

      {!files ? (
        <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading the AFS files…</div>
      ) : !byYear.length ? (
        <div className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">No AFS has been uploaded yet.</div>
      ) : (
        <div className="space-y-4">
          {byYear.map(([year, rows]) => (
            <section key={year} className="rounded-xl border border-gray-200">
              <header className="flex items-center justify-between border-b border-gray-200 bg-gray-50 px-4 py-2">
                <h3 className="font-semibold text-gray-900">AFS {year}</h3>
                <span className="text-xs text-gray-500">{rows.length} {rows.length === 1 ? 'file' : 'files'}</span>
              </header>
              <ul className="divide-y divide-gray-100">
                {rows.map((file) => <FileRow key={file.id} file={file} onChanged={load} />)}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function UploadForm({ onUploaded }: { onUploaded: () => void }) {
  // An AFS is made after its year ends, so the form starts on last year.
  const [year, setYear] = useState(thisYear() - 1);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const choose = (chosen: File | null) => {
    if (chosen && chosen.size > AFS_MAX_BYTES) {
      toast.error(`${chosen.name} is ${sizeText(chosen.size)}. A file can be at most 4 MB: save the scan smaller, or upload it in parts (each part its own file of the same year).`);
      if (input.current) input.current.value = '';
      setFile(null);
      return;
    }
    setFile(chosen);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file) { toast.error('Choose the file to upload.'); return; }
    setBusy(true);
    try {
      const response = await uploadAfsFile(file, year, title.trim() || undefined);
      toast.success(`${response.data.title} uploaded to AFS ${response.data.year}.`);
      setTitle('');
      setFile(null);
      if (input.current) input.current.value = '';
      onUploaded();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to upload the file.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-xl border border-gray-200 p-4 md:grid-cols-[8rem_1fr_1fr_auto] md:items-end">
      <label className="block text-sm font-medium text-gray-700">Year
        <select value={year} onChange={(event) => setYear(Number(event.target.value))} className={field} disabled={busy}>
          {yearOptions().map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium text-gray-700">Title <span className="font-normal text-gray-500">(optional)</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={255} placeholder="e.g. Audited Financial Statement" className={field} disabled={busy} />
      </label>
      <label className="block text-sm font-medium text-gray-700">File
        <input
          ref={input} type="file" accept={AFS_ACCEPT} disabled={busy}
          onChange={(event) => choose(event.target.files?.[0] ?? null)}
          className="mt-1 block w-full text-sm text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:font-semibold hover:file:bg-gray-200"
        />
        <span className="mt-1 block text-xs font-normal text-gray-500">PDF, JPG, PNG, WEBP or Word (.docx), at most 4 MB.</span>
      </label>
      <button type="submit" disabled={busy || !file} className="inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-2 font-medium text-white hover:bg-green-700 disabled:opacity-50 md:mb-5">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Upload
      </button>
    </form>
  );
}

function FileRow({ file, onChanged }: { file: AfsFile; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(file.title);
  const [year, setYear] = useState(file.year);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setTitle(file.title); setYear(file.year); }, [file]);

  const open = () => openProtectedFile(afsFilePath(file.id)).catch((error: Error) => toast.error(error.message));

  const save = async () => {
    if (!title.trim()) { toast.error('Enter the title of the file.'); return; }
    setBusy(true);
    try {
      await updateAfsFile(file.id, { title: title.trim(), year });
      toast.success('File updated.');
      setEditing(false);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to update the file.'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await confirmAction(`Delete "${file.title}" from AFS ${file.year}? The file is removed for good.`, { confirmLabel: 'Delete', danger: true }))) return;
    setBusy(true);
    try {
      await deleteAfsFile(file.id);
      toast.success('File deleted.');
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to delete the file.'));
    } finally {
      setBusy(false);
    }
  };

  const button = 'inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50';
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
      <FileText className="hidden h-5 w-5 shrink-0 text-gray-400 sm:block" aria-hidden="true" />
      {editing ? (
        <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_7rem]">
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={255} aria-label="Title" className="w-full rounded-lg border border-gray-300 px-3 py-1.5" disabled={busy} />
          <select value={year} onChange={(event) => setYear(Number(event.target.value))} aria-label="Year" className="w-full rounded-lg border border-gray-300 px-2 py-1.5" disabled={busy}>
            {yearOptions().map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </div>
      ) : (
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-gray-900">{file.title}</p>
          <p className="truncate text-xs text-gray-500">
            {file.fileName} · {sizeText(file.fileSize)} · uploaded {formatDateTime(file.uploadedAt)}{file.uploadedBy ? ` by ${file.uploadedBy}` : ''}
          </p>
        </div>
      )}
      <div className="flex shrink-0 flex-wrap gap-2">
        {editing ? (
          <>
            <button type="button" onClick={save} disabled={busy} className={button}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Save</button>
            <button type="button" onClick={() => { setEditing(false); setTitle(file.title); setYear(file.year); }} disabled={busy} className={button}><X className="h-4 w-4" />Cancel</button>
          </>
        ) : (
          <>
            <button type="button" onClick={open} className={button}><ExternalLink className="h-4 w-4" />Open</button>
            <button type="button" onClick={() => setEditing(true)} disabled={busy} className={button}><Pencil className="h-4 w-4" />Edit</button>
            <button type="button" onClick={remove} disabled={busy} className={`${button} text-red-700 hover:bg-red-50`}><Trash2 className="h-4 w-4" />Delete</button>
          </>
        )}
      </div>
    </li>
  );
}
