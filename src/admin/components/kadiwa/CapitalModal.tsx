import { useState, type FormEvent } from 'react';
import { Coins, X } from 'lucide-react';
import { toast } from 'sonner';
import { updateKadiwaBranchCapital, type KadiwaBranch } from '../../../app/services/authApi';
import { peso } from './InventoryForms';

const INPUT = 'mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-lg font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-green-500';
const AMOUNT = /^\d+(\.\d{1,2})?$/;

// The capital (puhunan) of one store branch, as the office counts it. It is a
// figure the office keeps: sales and net income do not change it.
export function CapitalModal({ branch, onClose, onSaved }: { branch: KadiwaBranch; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(branch.capital > 0 ? String(branch.capital) : '');
  const [saving, setSaving] = useState(false);
  // Commas and spaces as typed ("50,000") are dropped; blank means 0.
  const typed = amount.replace(/[,\s]/g, '') || '0';
  const valid = AMOUNT.test(typed) && Number(typed) <= 100000000;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !valid) return;
    setSaving(true);
    try {
      const { branch: saved } = await updateKadiwaBranchCapital(branch.id, typed);
      toast.success(`Capital of ${saved.name} saved`, { description: peso(saved.capital) });
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save the capital.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="acf-modal fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-3 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="capital-title"
      onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
      <form onSubmit={(event) => void save(event)} className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-green-50 p-2.5 ring-1 ring-green-100"><Coins className="h-5 w-5 text-green-700" /></div>
            <div>
              <h2 id="capital-title" className="text-lg font-bold text-gray-900">Store Capital</h2>
              <p className="text-sm text-gray-600">The puhunan of {branch.name}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close store capital"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-2 p-5">
          <label className="block text-sm font-medium text-gray-700">Capital (₱)
            <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="e.g. 50000" className={INPUT} autoFocus aria-invalid={!valid} />
          </label>
          {valid
            ? <p className="text-xs text-gray-500">{Number(typed) > 0 ? `Saved as ${peso(Number(typed))}.` : 'Blank or 0 means no capital entered.'} Sales and net income do not change it.</p>
            : <p className="text-xs text-red-700">Type an amount in pesos with at most 2 decimals, e.g. 50000 or 50,000.50.</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-xl bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200">Cancel</button>
          <button type="submit" disabled={saving || !valid} className="rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60">{saving ? 'Saving...' : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}
