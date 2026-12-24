import { useState, type FormEvent } from 'react';
import { Coins, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { returnKadiwaBranchCapital, updateKadiwaBranchCapital, type KadiwaBranch } from '../../../app/services/authApi';
import { confirmAction } from '../../../app/components/common/ConfirmDialog';
import { dateOnlyToday, formatDate } from '../../../utils/dateTime';
import { peso } from './InventoryForms';

const INPUT = 'mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-lg font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-green-500';
const AMOUNT = /^\d+(\.\d{1,2})?$/;

// The capital (puhunan) of one store branch: cash the cooperative gives the
// store, taken out of the dashboard's Capital while the store has it. The
// running balance is the puhunan - the overall cost (the stock on hand at cost
// price, bought with it) + the net sales from the day it was given;
// Return capital puts the whole puhunan back into the dashboard's Capital.
export function CapitalModal({ branch, onClose, onSaved }: { branch: KadiwaBranch; onClose: () => void; onSaved: () => void }) {
  const today = dateOnlyToday();
  const [amount, setAmount] = useState(branch.capital > 0 ? String(branch.capital) : '');
  const [givenOn, setGivenOn] = useState(branch.capitalSince ?? today);
  const [busy, setBusy] = useState(false);
  // Commas and spaces as typed ("50,000") are dropped; blank means 0.
  const typed = amount.replace(/[,\s]/g, '') || '0';
  const validAmount = AMOUNT.test(typed) && Number(typed) <= 100000000;
  const validDay = /^\d{4}-\d{2}-\d{2}$/.test(givenOn) && givenOn <= today;
  const valid = validAmount && (Number(typed) === 0 || validDay);
  const hasCapital = branch.capital > 0;
  const netSince = Math.round((branch.capitalBalance - branch.capital + branch.inventoryCost) * 100) / 100;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !valid) return;
    setBusy(true);
    try {
      const { branch: saved } = await updateKadiwaBranchCapital(branch.id, typed, Number(typed) > 0 ? givenOn : undefined);
      toast.success(`Capital of ${saved.name} saved`, { description: saved.capital > 0 ? `${peso(saved.capital)}, taken out of the dashboard's Capital` : 'No capital entered' });
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save the capital.');
    } finally {
      setBusy(false);
    }
  };

  const giveBack = async () => {
    if (busy || !hasCapital) return;
    const ok = await confirmAction(`Return the whole capital of ${peso(branch.capital)} from ${branch.name} to the cooperative? The dashboard's Capital goes back up by it and the store's capital becomes ₱0.00. The net income does not change: the store's sales are already in it.`, { confirmLabel: 'Return capital' });
    if (!ok) return;
    setBusy(true);
    try {
      const { returned } = await returnKadiwaBranchCapital(branch.id);
      toast.success(`${branch.name} returned its capital`, { description: `${peso(returned)} back in the dashboard's Capital` });
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to return the capital.');
    } finally {
      setBusy(false);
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
        <div className="space-y-4 p-5">
          {hasCapital && (
            <dl className="space-y-1 rounded-xl bg-gray-50 p-3 text-sm">
              <div className="flex items-baseline justify-between gap-3"><dt className="font-semibold text-gray-900">Balance now</dt><dd className={`text-xl font-bold tabular-nums ${branch.capitalBalance < 0 ? 'text-red-600' : 'text-gray-900'}`}>{peso(branch.capitalBalance)}</dd></div>
              <div className="flex justify-between gap-3 text-gray-600"><dt>Puhunan given {formatDate(branch.capitalSince)}</dt><dd className="tabular-nums">{peso(branch.capital)}</dd></div>
              <div className="flex justify-between gap-3 text-gray-600"><dt>Overall cost (stock on hand at cost price)</dt><dd className="tabular-nums">−{peso(branch.inventoryCost)}</dd></div>
              <div className="flex justify-between gap-3 text-gray-600"><dt>Net sales since (sales − purchase cost − expenses)</dt><dd className={`tabular-nums ${netSince < 0 ? 'text-red-600' : ''}`}>{netSince < 0 ? '−' : '+'}{peso(Math.abs(netSince))}</dd></div>
            </dl>
          )}
          <label className="block text-sm font-medium text-gray-700">Puhunan (₱)
            <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="e.g. 50000" className={INPUT} autoFocus aria-invalid={!validAmount} />
          </label>
          {!validAmount && <p className="text-xs text-red-700">Type an amount in pesos with at most 2 decimals, e.g. 50000 or 50,000.50.</p>}
          {Number(typed) > 0 && validAmount && (
            <label className="block text-sm font-medium text-gray-700">Given on
              <input type="date" value={givenOn} max={today} onChange={(event) => setGivenOn(event.target.value)} className={`${INPUT} text-base`} aria-invalid={!validDay} />
              <span className="mt-1 block text-xs font-normal text-gray-500">The balance counts the sales from this day.</span>
            </label>
          )}
          <p className="text-xs text-gray-500">
            {Number(typed) > 0 && validAmount
              ? `${peso(Number(typed))} is taken out of the dashboard's Capital while the store has it.`
              : 'Blank or 0 means no capital (to fix a mistake). When the store brings the money back, use Return capital.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 px-5 py-3">
          {hasCapital
            ? <button type="button" onClick={() => void giveBack()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl border border-green-600 px-3 py-2 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-60"><Undo2 className="h-4 w-4" />Return capital</button>
            : <span />}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-xl bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200">Cancel</button>
            <button type="submit" disabled={busy || !valid} className="rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60">{busy ? 'Saving...' : 'Save'}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
