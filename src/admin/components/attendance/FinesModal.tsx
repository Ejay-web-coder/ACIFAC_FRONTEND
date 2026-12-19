import { useEffect, useState, type FormEvent } from 'react';
import { Save, X } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '../../../lib/api';
import { formatDateTime } from '../../../utils/dateTime';
import { FIELD } from '../../../app/components/attendance/shared';
import { fetchAbsenceFines, saveAbsenceFines, type AbsenceFines } from '../../../app/services/attendanceApi';

const MONEY = /^\d+(\.\d{1,2})?$/;
type Form = { absenceFine: string; assemblyFine: string };

/** Attendance > Fines: the fine for missing a meeting, and a General Assembly, without a valid reason. */
export function FinesModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState<AbsenceFines | null>(null);
  const [form, setForm] = useState<Form>({ absenceFine: '', assemblyFine: '' });
  const [errors, setErrors] = useState<Partial<Form>>({});
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchAbsenceFines()
      .then((response) => { setCurrent(response.data); setForm({ absenceFine: String(response.data.absenceFine), assemblyFine: String(response.data.assemblyFine) }); })
      .catch((error) => setLoadError(errorMessage(error, 'Unable to load the fines.')));
  }, []);

  const max = current?.max ?? 100000;
  const check = (value: string) => (!MONEY.test(value.trim()) ? 'Enter an amount in pesos, like 400 or 400.50.' : Number(value) > max ? `At most ${max.toLocaleString('en-PH')}.` : undefined);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = { absenceFine: check(form.absenceFine), assemblyFine: check(form.assemblyFine) };
    setErrors(found);
    if (found.absenceFine || found.assemblyFine || saving) return;
    setSaving(true);
    try {
      const response = await saveAbsenceFines({ absenceFine: form.absenceFine.trim(), assemblyFine: form.assemblyFine.trim() });
      toast.success('Fines saved', { description: response.message });
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to save the fines.'));
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof Form, label: string, hint: string) => (
    <label className="block text-sm font-medium text-gray-700">
      <span>{label}<span className="text-red-600" aria-hidden="true"> *</span></span>
      <span className="relative mt-1 block">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₱</span>
        <input inputMode="decimal" value={form[key]} disabled={!current} onChange={(event) => { setForm((value) => ({ ...value, [key]: event.target.value })); setErrors((value) => ({ ...value, [key]: undefined })); }} className={`${FIELD} pl-7`} aria-invalid={Boolean(errors[key])} />
      </span>
      {errors[key] ? <span className="mt-1 block text-xs font-medium text-red-600" role="alert">{errors[key]}</span> : <span className="mt-1 block text-xs font-normal text-gray-500">{hint}</span>}
    </label>
  );

  return (
    <div className="acf-modal fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="fines-title" onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
      <form onSubmit={submit} noValidate className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
          <div>
            <h2 id="fines-title" className="text-xl font-bold text-gray-900">Absence Fines</h2>
            <p className="mt-0.5 text-sm text-gray-600">Charged under Dues to members absent without a valid reason when a meeting's attendance is finalized.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close the fines"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {loadError ? <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{loadError}</p> : (
            <>
              {field('absenceFine', 'Meeting', 'Every meeting that is not a General Assembly. 0 for no fine.')}
              {field('assemblyFine', 'General Assembly', 'Meetings ticked as General Assembly in the activity form. 0 for no fine.')}
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                New amounts apply to meetings finalized from now on. Fines already charged keep their amount; a correction at a meeting already finalized charges what that meeting charged. Excused members are never fined.
              </p>
              {current?.updatedAt && <p className="text-xs text-gray-500">Last changed {formatDateTime(current.updatedAt)}{current.updatedBy ? ` by ${current.updatedBy}` : ''}.</p>}
            </>
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-gray-200 px-5 py-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-gray-100 px-4 text-sm font-semibold text-gray-700 hover:bg-gray-200">Cancel</button>
          <button type="submit" disabled={saving || !current} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60">
            <Save className="h-4 w-4" />{saving ? 'Saving…' : 'Save Fines'}
          </button>
        </div>
      </form>
    </div>
  );
}
