// Cash Ledger: small building blocks of its own pages. The styles copy the
// system's look (green, rounded) without importing any other module's files.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { FileSpreadsheet, Printer } from 'lucide-react';
import type { LedgerCategory } from './api';
import { MONTHS, type Period } from './calc';
import { cleanAmountTyping, formatAmountTyping } from './money';

export const inputClass = 'w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600 disabled:bg-gray-50 disabled:text-gray-500';
export const labelClass = 'block text-xs font-semibold text-gray-600';
export const primaryButton = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 text-sm font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60';
export const secondaryButton = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60';
export const dangerButton = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60';
export const smallButton = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50';
/** Ledger-style table cells: compact, amounts right-aligned in even figures. */
export const th = 'whitespace-nowrap border-b border-gray-200 bg-gray-50 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-600';
export const td = 'border-b border-gray-100 px-3 py-2 align-top text-sm text-gray-800';
export const num = 'text-right tabular-nums whitespace-nowrap';

/** State kept for the browser tab (sessionStorage), so a page keeps its filters when coming back to it. */
export function useSessionState<T>(key: string, initial: T): [T, (value: T | ((current: T) => T)) => void] {
  const storageKey = `acifac.cashLedger.${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = window.sessionStorage.getItem(storageKey);
      if (!saved) return initial;
      const parsed = JSON.parse(saved);
      return initial && typeof initial === 'object' && !Array.isArray(initial) ? { ...initial, ...parsed } as T : parsed as T;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try { window.sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* only a convenience */ }
  }, [storageKey, value]);
  return [value, setValue];
}

/** Whole year, one month, or a date range within the year. */
export function PeriodPicker({ value, onChange, year, allowRange = true }: { value: Period; onChange: (period: Period) => void; year: number; allowRange?: boolean }) {
  const selectValue = value.kind === 'month' ? String(value.month) : value.kind;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className={labelClass}>Period
        <select
          value={selectValue}
          onChange={(event) => {
            const next = event.target.value;
            if (next === 'all') onChange({ kind: 'all' });
            else if (next === 'range') onChange({ kind: 'range', from: `${year}-01-01`, to: `${year}-12-31` });
            else onChange({ kind: 'month', month: Number(next) });
          }}
          className={`${inputClass} mt-1 min-w-36`}
        >
          <option value="all">Whole year {year}</option>
          {MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
          {allowRange && <option value="range">Date range…</option>}
        </select>
      </label>
      {value.kind === 'range' && (
        <>
          <label className={labelClass}>From
            <input type="date" value={value.from} min={`${year}-01-01`} max={`${year}-12-31`} onChange={(event) => onChange({ ...value, from: event.target.value })} className={`${inputClass} mt-1`} />
          </label>
          <label className={labelClass}>To
            <input type="date" value={value.to} min={`${year}-01-01`} max={`${year}-12-31`} onChange={(event) => onChange({ ...value, to: event.target.value })} className={`${inputClass} mt-1`} />
          </label>
        </>
      )}
    </div>
  );
}

export function ExportButtons({ onExcel, onPrint, disabled }: { onExcel: () => void; onPrint: () => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={onExcel} disabled={disabled} className={secondaryButton}><FileSpreadsheet className="h-4 w-4" />Excel</button>
      <button type="button" onClick={onPrint} disabled={disabled} className={secondaryButton}><Printer className="h-4 w-4" />Print / PDF</button>
    </div>
  );
}

/** An amount box: accepts "1,500", shows "1,500.00" after leaving it. */
export function AmountInput({ value, onChange, inputRef, onKeyDown, disabled, ariaLabel, invalid, className = '' }: {
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  ariaLabel: string;
  invalid?: boolean;
  className?: string;
}) {
  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      placeholder="0.00"
      onChange={(event) => onChange(cleanAmountTyping(event.target.value))}
      onBlur={() => onChange(formatAmountTyping(value))}
      onKeyDown={onKeyDown}
      className={`${inputClass} text-right tabular-nums ${invalid ? 'border-red-400 focus:ring-red-500' : ''} ${className}`}
    />
  );
}

/**
 * A category box that can be searched: type part of the name, ↑/↓ to move,
 * Enter to choose (then `onChosen`, e.g. to go to the amount). The options come
 * in the order given (most used first).
 */
export function CategoryPicker({ options, value, onChange, onChosen, onEmptyEnter, inputRef, disabled, ariaLabel, invalid }: {
  options: LedgerCategory[];
  value: number | null;
  onChange: (id: number | null) => void;
  onChosen?: () => void;
  /** Enter in an empty box (e.g. to leave the lines). Without it Enter moves to the next field. */
  onEmptyEnter?: () => void;
  inputRef?: Ref<HTMLInputElement>;
  disabled?: boolean;
  ariaLabel: string;
  invalid?: boolean;
}) {
  const listId = useId();
  const selected = options.find((option) => option.id === value) ?? null;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  // The person typed or moved with the arrows since the box got focus: Enter then chooses.
  const [moved, setMoved] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text || (selected && text === selected.name.toLowerCase())) return options;
    const starts = options.filter((option) => option.name.toLowerCase().startsWith(text));
    const contains = options.filter((option) => !option.name.toLowerCase().startsWith(text) && option.name.toLowerCase().includes(text));
    return [...starts, ...contains];
  }, [options, query, selected]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${highlight}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [highlight, open]);

  const choose = (option: LedgerCategory) => {
    onChange(option.id);
    setQuery(option.name);
    setOpen(false);
    onChosen?.();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setMoved(true);
      setHighlight((current) => Math.max(0, Math.min(filtered.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (!query.trim() && !value) {
        if (onEmptyEnter) { event.preventDefault(); setOpen(false); onEmptyEnter(); }
        return;
      }
      // Already chosen and left as it is: Enter goes on to the next field.
      if (!moved) { setOpen(false); return; }
      const option = filtered[highlight];
      if (option) { event.preventDefault(); choose(option); }
    } else if (event.key === 'Escape') {
      if (open) { event.preventDefault(); setOpen(false); setQuery(selected?.name ?? ''); }
    } else if (event.key === 'Tab' && open && moved && query.trim() && filtered[highlight]) {
      choose(filtered[highlight]);
    }
  };

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[highlight] ? `${listId}-${filtered[highlight].id}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        disabled={disabled}
        placeholder="Type to search…"
        value={open ? query : selected?.name ?? ''}
        onFocus={(event) => { setQuery(selected?.name ?? ''); setHighlight(0); setMoved(false); setOpen(true); event.target.select(); }}
        onChange={(event) => { setQuery(event.target.value); setHighlight(0); setMoved(true); setOpen(true); if (!event.target.value) onChange(null); }}
        onBlur={() => {
          const exact = options.find((option) => option.name.toLowerCase() === query.trim().toLowerCase());
          if (exact && exact.id !== value) onChange(exact.id);
          setOpen(false);
        }}
        onKeyDown={onKeyDown}
        className={`${inputClass} ${invalid ? 'border-red-400 focus:ring-red-500' : ''}`}
      />
      {open && !disabled && (
        <ul ref={listRef} id={listId} role="listbox" className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-auto rounded-xl border border-gray-200 bg-white py-1 text-sm shadow-lg">
          {filtered.length === 0 && <li className="px-3 py-2 text-gray-500">No category matches.</li>}
          {filtered.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${option.id}`}
              data-index={index}
              role="option"
              aria-selected={index === highlight}
              onMouseDown={(event) => { event.preventDefault(); choose(option); }}
              onMouseEnter={() => setHighlight(index)}
              className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 ${index === highlight ? 'bg-green-50 text-green-900' : 'text-gray-800'}`}
            >
              <span>{option.name}</span>
              {option.uses > 0 && <span className="text-xs text-gray-400">{option.uses}×</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A window over the page (rendered at the end of the page, so a table row can open
 * it). Escape closes it, unless a list inside it used Escape to close itself. A
 * click outside does not, so typing is not lost by a stray click.
 */
export function LedgerModal({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; };
  }, []);
  return createPortal(
    <div
      className="acf-modal fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); onClose(); } }}
    >
      <div className="max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-gray-50 p-3 shadow-2xl sm:p-4">{children}</div>
    </div>,
    document.body,
  );
}
