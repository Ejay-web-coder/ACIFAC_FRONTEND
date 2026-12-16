// Cash Ledger money: whole centavos (integers), so every total is exact. Amounts
// from the server arrive as text ("1500.00") and are read without floating point.

const AMOUNT = /^(-)?(\d{1,13})(?:\.(\d{0,2}))?$/;

/**
 * Centavos from "1,500", "1500.5", "₱ 1,500.00" or "-25"; null when it is not an
 * amount with at most two decimals. A number (from Excel) is rounded to centavos.
 */
export function parseCents(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : null;
  const text = value.replace(/[₱,\s]/g, '').replace(/^PHP/i, '');
  if (!text) return null;
  const match = AMOUNT.exec(text);
  if (!match) return null;
  const cents = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return match[1] ? -cents : cents;
}

/** Centavos of an amount the server sent (always valid text); 0 for anything else. */
export const centsOf = (value: string | number | null | undefined) => parseCents(value) ?? 0;

/** 1,234,567.89 (negative: -1,234.00). */
export function formatAmount(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(Math.round(cents));
  const whole = Math.floor(absolute / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${whole}.${String(absolute % 100).padStart(2, '0')}`;
}

/** An amount in a table cell: blank for zero, as on the Excel sheet. */
export const amountCell = (cents: number) => (cents ? formatAmount(cents) : '');

/** Centavos as the server reads them: "1500.50". */
export function centsToText(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

/** Pesos as a plain number for a spreadsheet cell (exact for centavos). */
export const centsToNumber = (cents: number) => Math.round(cents) / 100;

/** Typing in an amount box: digits, commas and one dot with at most two decimals are kept. */
export function cleanAmountTyping(value: string): string {
  let text = value.replace(/[^\d.,]/g, '');
  const dot = text.indexOf('.');
  if (dot !== -1) text = text.slice(0, dot + 1) + text.slice(dot + 1).replace(/[.,]/g, '').slice(0, 2);
  return text;
}

/** The amount box after leaving it: "1500" becomes "1,500.00"; anything unreadable stays as typed. */
export function formatAmountTyping(value: string): string {
  const cents = parseCents(value);
  return cents === null ? value : formatAmount(cents);
}
