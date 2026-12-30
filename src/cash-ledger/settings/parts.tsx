// Cash Ledger settings: the buttons, cards and small pieces its sections share.
// Buttons and fields are at least 44px high (min-h-11), text at least 13px.
import { useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '../../lib/api';
import { formatAmount } from '../money';

const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#33742a] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
/** The one main action of a section or an open form. */
export const greenButton = `${button} bg-[#33742a] px-4 text-white hover:bg-[#2a6022]`;
export const outlineButton = `${button} border border-gray-300 bg-white px-4 text-[#1b211a] hover:bg-[#f7f8f6]`;
export const textButton = `${button} px-3 text-[#33742a] hover:bg-[#f7f8f6]`;
export const redButton = `${button} border border-[#a32517] bg-white px-4 text-[#a32517] hover:bg-red-50`;
export const iconButton = `${button} w-11 shrink-0 text-[#51594f] hover:bg-[#f7f8f6] hover:text-[#1b211a] disabled:opacity-30`;

export const card = 'rounded-2xl border border-gray-200 bg-white';
export const cardPadding = 'p-4 sm:p-5';
export const title = 'text-lg font-semibold text-[#1b211a]';
export const heading = 'text-base font-semibold text-[#1b211a]';
export const muted = 'text-sm text-[#51594f]';
export const fieldLabel = 'block text-sm font-semibold text-[#1b211a]';
export const field = 'min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-normal text-[#1b211a] focus:outline-none focus:ring-2 focus:ring-[#33742a] disabled:bg-gray-50 disabled:text-[#51594f]';
export const cellHead = 'whitespace-nowrap border-b border-gray-200 bg-[#f7f8f6] px-3 py-2.5 text-left text-[13px] font-semibold text-[#51594f]';
export const cell = 'border-b border-gray-100 px-3 py-2 text-sm text-[#1b211a]';

/** "1 entry", "95 entries", "1,204 entries". */
export const countOf = (count: number, one: string, many: string) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
export const entriesText = (count: number) => countOf(count, 'entry', 'entries');

/** Beginning + receipts - disbursements = ending, in four parts: side by side when there is room, else one under the other. */
export function BalanceSum({ beginning, receipts, disbursements, ending }: { beginning: number; receipts: number; disbursements: number; ending: number }) {
  const parts = [
    { sign: '', label: 'Beginning balance', cents: beginning },
    { sign: '+', label: 'Plus receipts', cents: receipts },
    { sign: '−', label: 'Less disbursements', cents: disbursements },
    { sign: '=', label: 'Ending balance', cents: ending },
  ];
  return (
    <dl className="grid gap-2 xl:grid-cols-4 xl:gap-3">
      {parts.map(({ sign, label, cents }) => (
        <div key={label} className={`flex items-baseline justify-between gap-3 rounded-xl border px-3 py-3 xl:flex-col xl:gap-1 ${sign === '=' ? 'border-[#b9d6b1] bg-[#dfedda]' : 'border-gray-200 bg-white'}`}>
          <dt className="text-[13px] text-[#51594f]">{sign && <span aria-hidden="true" className="mr-1.5 inline-block font-bold text-[#1b211a]">{sign}</span>}{label}</dt>
          <dd className="whitespace-nowrap text-base font-bold tabular-nums text-[#1b211a] xl:text-lg">{formatAmount(cents)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({ tone, children, action }: { tone: 'success' | 'warning' | 'error' | 'info'; children: ReactNode; action?: ReactNode }) {
  const style = {
    success: 'border-[#b9d6b1] bg-[#dfedda] text-[#1b211a]', warning: 'border-amber-200 bg-amber-50 text-amber-900',
    error: 'border-red-200 bg-red-50 text-[#a32517]', info: 'border-gray-200 bg-[#f7f8f6] text-[#51594f]',
  }[tone];
  const Icon = tone === 'info' ? Info : tone === 'success' ? CheckCircle2 : AlertTriangle;
  return (
    <div role={tone === 'error' ? 'alert' : tone === 'success' ? 'status' : undefined} className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 text-sm ${style}`}>
      <span className="flex min-w-0 flex-1 basis-60 items-start gap-2"><Icon className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0 break-words">{children}</span></span>
      {action}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <Notice tone="error" action={<button type="button" onClick={onRetry} className={outlineButton}><RotateCcw className="h-4 w-4" />Try again</button>}>{message}</Notice>;
}

/** Grey bars where the figures will be. */
export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" className={`${card} ${cardPadding} animate-pulse space-y-4 motion-reduce:animate-none`}>
      <span className="sr-only">Loading</span>
      <div className="h-6 w-40 rounded-lg bg-gray-100" />
      {Array.from({ length: rows }, (_, index) => <div key={index} className="h-11 rounded-xl bg-gray-100" />)}
    </div>
  );
}

/**
 * Saves one thing at a time, then reloads. `saving` names what is being saved (for "Saving…" and to
 * disable the buttons); `save` gives the error to show, or null when it was saved.
 */
export function useSaving(reload: () => Promise<void>) {
  const [saving, setSaving] = useState<string | null>(null);
  const save = async (what: string, action: () => Promise<unknown>, fallback: string, success?: string): Promise<string | null> => {
    setSaving(what);
    try {
      await action();
      if (success) toast.success(success);
      await reload().catch(() => { toast.error('It was saved, but the page could not refresh. Reload the page to see it.'); });
      return null;
    } catch (reason) {
      return errorMessage(reason, fallback);
    } finally {
      setSaving(null);
    }
  };
  return { saving, save };
}
