// One entry opened from a list: its category breakdown, who entered and changed
// it, Edit and Delete, and its history of changes.
import { useState } from 'react';
import { History, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '../app/components/common/ConfirmDialog';
import { errorMessage } from '../lib/api';
import { formatDateTime } from '../utils/dateTime';
import { deleteEntry, fetchHistory, type HistoryEvent } from './api';
import { useCashLedger } from './CashLedgerContext';
import { EntryEditModal } from './EntryForm';
import type { LedgerRow } from './calc';
import { centsOf, formatAmount } from './money';
import { smallButton } from './ui';

const ACTIONS: Record<string, string> = { CREATED: 'Entered', UPDATED: 'Changed', DELETED: 'Deleted' };

export function EntryDetails({ row }: { row: LedgerRow }) {
  const { categoryById, refresh, year } = useCashLedger();
  const [history, setHistory] = useState<{ events: HistoryEvent[]; imported: { fileName: string | null; importedBy: string | null; importedAt: string } | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const { entry } = row;
  const closed = Boolean(year?.isClosed);

  const remove = async () => {
    const what = `${entry.entryType === 'receipt' ? `receipt${entry.orNo ? ` OR# ${entry.orNo}` : ''}` : `disbursement${entry.cvNo ? ` CV# ${entry.cvNo}` : ''}`} of ${entry.particulars} (${entry.entryDate}, ${formatAmount(row.total)})`;
    if (!(await confirmAction(`Delete the ${what}? Every later balance changes with it. The history keeps what it was.`, { confirmLabel: 'Delete', danger: true }))) return;
    setBusy(true);
    try {
      await deleteEntry(entry.id);
      toast.success('Entry deleted. The balances after it were updated.');
      await refresh();
    } catch (reason) {
      toast.error(errorMessage(reason, 'Unable to delete the entry.'));
    } finally {
      setBusy(false);
    }
  };

  const showHistory = async () => {
    try { setHistory(await fetchHistory(entry.id)); } catch (reason) { toast.error(errorMessage(reason, 'Unable to load the history.')); }
  };

  return (
    <div className="space-y-3 bg-green-50/40 px-3 py-3 sm:px-4">
      <div className="grid gap-4 md:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-gray-500"><th className="py-1 text-left font-semibold">Category</th><th className="py-1 text-right font-semibold">Amount</th></tr></thead>
          <tbody>
            {row.lines.map((line) => (
              <tr key={line.categoryId} className="border-t border-gray-200/70">
                <td className="py-1 pr-3">{categoryById.get(line.categoryId)?.name ?? `#${line.categoryId}`}</td>
                <td className="py-1 text-right tabular-nums">{formatAmount(line.cents)}</td>
              </tr>
            ))}
            <tr className="border-t border-gray-300 font-semibold"><td className="py-1">Total</td><td className="py-1 text-right tabular-nums">{formatAmount(row.total)}</td></tr>
          </tbody>
        </table>
        <div className="space-y-1 text-xs text-gray-600">
          {entry.remarks && <p><span className="font-semibold text-gray-700">Remarks:</span> {entry.remarks}</p>}
          <p>Balance before: <span className="tabular-nums">{formatAmount(row.balanceBefore)}</span> · after: <span className="tabular-nums font-semibold">{formatAmount(row.balance)}</span></p>
          <p>Entered by {entry.createdBy ?? 'unknown'} on {formatDateTime(entry.createdAt)}{entry.importId ? ' (imported from Excel)' : ''}</p>
          {entry.updatedAt !== entry.createdAt && <p>Last changed by {entry.updatedBy ?? 'unknown'} on {formatDateTime(entry.updatedAt)}</p>}
          <div className="flex flex-wrap gap-2 pt-2">
            <button type="button" onClick={() => setEditing(true)} disabled={closed} className={smallButton}><Pencil className="h-3.5 w-3.5" />Edit</button>
            <button type="button" onClick={() => void remove()} disabled={closed || busy} className={`${smallButton} text-red-700`}><Trash2 className="h-3.5 w-3.5" />Delete</button>
            <button type="button" onClick={() => void showHistory()} className={smallButton}><History className="h-3.5 w-3.5" />History</button>
          </div>
          {closed && <p className="pt-1 text-amber-700">The year is closed: reopen it under Settings to edit or delete.</p>}
        </div>
      </div>
      {history && (
        <ol className="space-y-2 border-t border-gray-200 pt-3 text-xs text-gray-700">
          {history.events.map((event) => (
            <li key={event.id}>
              <span className="font-semibold">{ACTIONS[event.action] ?? event.action}</span> by {event.userName ?? 'unknown'} on {formatDateTime(event.createdAt)}
              {event.action === 'UPDATED' && <ChangeList before={event.oldValues} after={event.newValues} />}
            </li>
          ))}
          {history.imported && <li><span className="font-semibold">Imported</span> from {history.imported.fileName ?? 'Excel'} by {history.imported.importedBy ?? 'unknown'} on {formatDateTime(history.imported.importedAt)}</li>}
          {!history.events.length && !history.imported && <li>No history.</li>}
        </ol>
      )}
      {editing && <EntryEditModal entry={entry} onClose={() => setEditing(false)} />}
    </div>
  );
}

const FIELD_LABELS: Record<string, string> = { entryDate: 'Date', entryType: 'Type', particulars: 'Particulars', orNo: 'OR#', cvNo: 'CV#', remarks: 'Remarks', total: 'Total' };

function ChangeList({ before, after }: { before: Record<string, unknown> | null; after: Record<string, unknown> | null }) {
  if (!before || !after) return null;
  const lines = (values: Record<string, unknown>) => ((values.lines as Array<{ category: string; amount: string }> | undefined) ?? []).map((line) => `${line.category} ${formatAmount(centsOf(line.amount))}`).join(', ');
  const changes = Object.keys(FIELD_LABELS)
    .filter((key) => String(before[key] ?? '') !== String(after[key] ?? ''))
    .map((key) => `${FIELD_LABELS[key]}: ${String(before[key] ?? '(blank)')} → ${String(after[key] ?? '(blank)')}`);
  if (lines(before) !== lines(after)) changes.push(`Lines: ${lines(before) || '(blank)'} → ${lines(after) || '(blank)'}`);
  return changes.length ? <ul className="ml-4 list-disc text-gray-600">{changes.map((change) => <li key={change}>{change}</li>)}</ul> : null;
}
