// Cash in bank: a small card on the Cash Ledger dashboard. Clicking it opens the amount
// box; the amount is saved with the year on the server. It is a figure kept
// beside the cash book, not an entry: no balance or total includes it.
import { useState, type FormEvent } from 'react';
import { Landmark, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '../lib/api';
import { formatDateTime } from '../utils/dateTime';
import { saveCashInBank } from './api';
import { useCashLedger } from './CashLedgerContext';
import { centsToText, formatAmount, parseCents } from './money';
import { AmountInput, labelClass, primaryButton, secondaryButton } from './ui';

export function CashInBankCard() {
  const { year, refresh, loading } = useCashLedger();
  const [typed, setTyped] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!year) return null;

  const saved = year.cashInBank === null ? null : parseCents(year.cashInBank);
  const open = typed !== null;
  const locked = year.isClosed;
  const start = () => setTyped(saved === null ? '' : formatAmount(saved));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = (typed ?? '').trim();
    const cents = text ? parseCents(text) : null;
    if (text && (cents === null || cents < 0)) { toast.error('Enter the cash in bank as an amount.'); return; }
    setSaving(true);
    try {
      const result = await saveCashInBank(year.id, cents === null ? null : centsToText(cents));
      await refresh();
      if (result.message) toast.success(result.message);
      setTyped(null);
    } catch (reason) {
      toast.error(errorMessage(reason, 'Unable to save the cash in bank.'));
    } finally {
      setSaving(false);
    }
  };

  const detail = locked ? `${year.year} is closed`
    : saved === null ? 'Not entered yet. Click to enter the amount.'
      : year.cashInBankAt ? `Updated ${formatDateTime(year.cashInBankAt)}${year.cashInBankBy ? ` by ${year.cashInBankBy}` : ''}` : undefined;

  return (
    <section className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]" aria-label="Cash in bank">
      <button
        type="button"
        onClick={() => (open ? setTyped(null) : start())}
        disabled={locked || loading || saving}
        aria-expanded={open}
        className="flex w-full items-center gap-3 rounded-2xl p-3.5 text-left hover:bg-gray-50 disabled:cursor-default disabled:hover:bg-transparent"
      >
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-green-50 text-green-700 ring-1 ring-green-100"><Landmark className="h-[18px] w-[18px]" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-gray-600">Cash in bank, {year.year}</span>
          <span className={`block truncate text-lg font-semibold tabular-nums ${saved === null ? 'text-gray-400' : 'text-gray-900'}`}>{saved === null ? '-' : formatAmount(saved)}</span>
          {detail && <span className="block truncate text-xs text-gray-500">{detail}</span>}
        </span>
        {!locked && <Pencil className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />}
      </button>
      {open && (
        <form onSubmit={(event) => void submit(event)} className="space-y-3 border-t border-gray-100 p-3.5">
          <label className={labelClass}>Amount
            <span className="mt-1 block"><AmountInput value={typed ?? ''} onChange={setTyped} ariaLabel="Cash in bank amount" disabled={saving} /></span>
          </label>
          <p className="text-xs text-gray-500">Kept beside the cash book: it does not change the ledger&apos;s balance. Leave it empty to clear it.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTyped(null)} disabled={saving} className={secondaryButton}>Cancel</button>
            <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      )}
    </section>
  );
}
