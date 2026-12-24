// The small windows of the Attendance page: a confirmation, deleting an
// activity, and editing or deleting one member's attendance record.
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '../../../lib/api';
import { formatDate } from '../../../utils/dateTime';
import { AttendanceBadge, FIELD } from '../../../app/components/attendance/shared';
import {
  ATTENDANCE_STATUSES, deleteActivity, deleteAttendanceRecord, isAttended, saveAttendance,
  type Activity, type AttendanceRecord, type AttendanceStatus,
} from '../../../app/services/attendanceApi';

export function ConfirmDialog({ title, children, confirmLabel, busy, tone = 'primary', onCancel, onConfirm }: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busy: boolean;
  tone?: 'primary' | 'danger';
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="acf-modal fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/40 p-4" role="alertdialog" aria-modal="true" aria-labelledby="attendance-confirm-title"
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onCancel(); } }}>
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
        <div className="border-b border-gray-200 px-5 py-4"><h3 id="attendance-confirm-title" className="text-lg font-bold text-gray-900">{title}</h3></div>
        <div className="max-h-[65vh] overflow-y-auto px-5 py-4">{children}</div>
        <div className="flex flex-col-reverse gap-2 border-t border-gray-200 px-5 py-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-gray-100 px-4 text-sm font-semibold text-gray-700 hover:bg-gray-200">Go Back</button>
          <button type="button" onClick={onConfirm} disabled={busy} className={`inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${tone === 'danger' ? 'bg-red-600 hover:bg-red-700' : 'bg-green-700 hover:bg-green-800'}`}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

function ReasonField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="mt-3 block text-sm font-medium text-gray-700">
      Reason <span className="text-red-600" aria-hidden="true">*</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} maxLength={500} placeholder={placeholder} className={`${FIELD} mt-1`} />
    </label>
  );
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Deletes an activity for good, with its attendance and its meeting dues not paid. */
export function DeleteActivityDialog({ activity, today, onClose, onDeleted }: {
  activity: Pick<Activity, 'id' | 'title' | 'activityDate' | 'status' | 'final' | 'recorded' | 'category' | 'duesCharged'>;
  today: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const needsReason = activity.recorded > 0;
  const upcoming = activity.status !== 'cancelled' && !activity.final && Boolean(today) && activity.activityDate >= today;
  const cancellable = activity.status !== 'cancelled' && !activity.final;

  const confirm = async () => {
    if (busy) return;
    if (needsReason && reason.trim().length < 3) { toast.error('Give the reason the activity is deleted.'); return; }
    setBusy(true);
    try {
      const response = await deleteActivity(activity.id, reason.trim() || undefined);
      toast.success('Activity deleted', { description: response.message });
      onDeleted();
    } catch (deleteError) {
      toast.error(errorMessage(deleteError, 'Unable to delete the activity.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog title="Delete this activity?" tone="danger" confirmLabel={busy ? 'Deleting…' : 'Delete Activity'} busy={busy || (needsReason && reason.trim().length < 3)} onCancel={onClose} onConfirm={() => { void confirm(); }}>
      <p className="text-sm text-gray-700"><strong>{activity.title}</strong> on {formatDate(activity.activityDate, true)} is removed for good. This cannot be undone.</p>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-gray-700">
        {activity.recorded > 0 && <li>Its <strong>{plural(activity.recorded, 'attendance record', 'attendance records')}</strong> are deleted too, so it no longer counts in any member's attendance.</li>}
        {activity.category === 'meeting' && activity.duesCharged && <li>Its meeting dues not paid yet (waived ones too) are removed, and those members are told. If any was already paid, or is in an online payment not checked yet, the activity cannot be deleted.</li>}
        {upcoming && <li>The members who must attend are told it is cancelled.</li>}
        <li>The audit log keeps a record of what was deleted.</li>
      </ul>
      {cancellable && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">To keep it in the records without counting it, use <strong>Cancel Activity</strong> instead.</p>}
      {needsReason && <ReasonField value={reason} onChange={setReason} placeholder="e.g. Entered twice by mistake" />}
    </ConfirmDialog>
  );
}

/** Changes one member's attendance record: status, check-in time and remarks. */
export function EditRecordDialog({ record, onClose, onSaved }: { record: AttendanceRecord; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState<AttendanceStatus>(record.status);
  const [checkInTime, setCheckInTime] = useState(record.checkInTime ?? '');
  const [remarks, setRemarks] = useState(record.remarks ?? '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const changed = status !== record.status || (isAttended(status) ? checkInTime : '') !== (isAttended(record.status) ? record.checkInTime ?? '' : '') || remarks.trim() !== (record.remarks ?? '').trim();
  const needsReason = record.final;

  const save = async () => {
    if (busy) return;
    if (!changed) { onClose(); return; }
    if (needsReason && reason.trim().length < 3) { toast.error('Attendance for this activity is final. Give the reason for the correction.'); return; }
    setBusy(true);
    try {
      const response = await saveAttendance(record.activityId, [{ memberId: record.memberId, status, checkInTime: isAttended(status) && checkInTime ? checkInTime : null, remarks: remarks.trim() }], needsReason ? reason.trim() : undefined);
      toast.success('Attendance record saved', { description: response.message });
      onSaved();
    } catch (saveError) {
      toast.error(errorMessage(saveError, 'Unable to save the attendance record.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog title="Edit attendance record" confirmLabel={busy ? 'Saving…' : 'Save'} busy={busy || !changed || (needsReason && reason.trim().length < 3)} onCancel={onClose} onConfirm={() => { void save(); }}>
      <p className="text-sm text-gray-700"><strong>{record.memberName}</strong>{record.memberNumber ? ` (${record.memberNumber})` : ''} at <strong>{record.title}</strong>, {formatDate(record.activityDate, true)}</p>
      <fieldset className="mt-3">
        <legend className="text-sm font-medium text-gray-700">Attendance</legend>
        <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ATTENDANCE_STATUSES.map((option) => (
            <label key={option.value} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-3 text-sm font-semibold ${status === option.value ? 'border-green-600 bg-green-50 text-green-800' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
              <input type="radio" name="record-status" value={option.value} checked={status === option.value} onChange={() => setStatus(option.value)} className="sr-only" />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
      {isAttended(status) && (
        <label className="mt-3 block text-sm font-medium text-gray-700">Check-in time <span className="font-normal text-gray-500">(optional)</span>
          <input type="time" value={checkInTime} onChange={(event) => setCheckInTime(event.target.value)} className={`${FIELD} mt-1`} />
        </label>
      )}
      <label className="mt-3 block text-sm font-medium text-gray-700">Remarks <span className="font-normal text-gray-500">(optional)</span>
        <input value={remarks} onChange={(event) => setRemarks(event.target.value)} maxLength={500} className={`${FIELD} mt-1`} />
      </label>
      {needsReason && (
        <>
          <p className="mt-3 text-xs text-gray-600">Attendance for this activity is final, so the change is kept in its change history with the reason{record.category === 'meeting' ? ', and the absence fine is added or removed to match' : ''}.</p>
          <ReasonField value={reason} onChange={setReason} placeholder="e.g. Checked against the signed logbook" />
        </>
      )}
    </ConfirmDialog>
  );
}

/** Deletes one member's attendance record. */
export function DeleteRecordDialog({ record, onClose, onDeleted }: { record: AttendanceRecord; onClose: () => void; onDeleted: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const needsReason = record.final;

  const confirm = async () => {
    if (busy) return;
    if (needsReason && reason.trim().length < 3) { toast.error('Attendance for this activity is final. Give the reason the record is deleted.'); return; }
    setBusy(true);
    try {
      const response = await deleteAttendanceRecord(record.id, reason.trim() || undefined);
      toast.success('Attendance record deleted', { description: response.message });
      onDeleted();
    } catch (deleteError) {
      toast.error(errorMessage(deleteError, 'Unable to delete the attendance record.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog title="Delete this attendance record?" tone="danger" confirmLabel={busy ? 'Deleting…' : 'Delete Record'} busy={busy || (needsReason && reason.trim().length < 3)} onCancel={onClose} onConfirm={() => { void confirm(); }}>
      <p className="flex flex-wrap items-center gap-1.5 text-sm text-gray-700"><strong>{record.memberName}</strong> at <strong>{record.title}</strong>, {formatDate(record.activityDate, true)}: <AttendanceBadge status={record.status} /></p>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-gray-700">
        {record.final
          ? <li>The attendance is final, so {record.memberName} is no longer counted for this activity, neither attended nor absent.</li>
          : <li>{record.memberName} becomes unmarked again. If still not marked when the attendance is finalized, an active member is recorded absent then.</li>}
        {record.category === 'meeting' && record.final && <li>Their dues for this meeting not paid yet are removed, and they are told. If one was already paid, or is in an online payment not checked yet, the record cannot be deleted.</li>}
        <li>The activity's change history keeps a record of what was deleted.</li>
      </ul>
      {needsReason && <ReasonField value={reason} onChange={setReason} placeholder="e.g. Recorded for the wrong member" />}
    </ConfirmDialog>
  );
}
