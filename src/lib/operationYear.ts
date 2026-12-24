import { useSyncExternalStore } from 'react';
import { dateOnlyToday } from '../utils/dateTime';

// The operation year: the year every operation page and the dashboard count
// (Settings > Annual Book). It is the current year unless an administrator
// picked an earlier one to look back at, so on January 1 every operation
// starts again at zero by itself. A picked year is kept for this browser tab
// only (sessionStorage): a new tab or a new sign-in is back on the current year.
const KEY = 'acifac:operation-year';
const EVENT = 'acifac:operation-year-changed';

export const currentYear = () => Number(dateOnlyToday().slice(0, 4));

function stored(): number | null {
  try {
    const value = Number(window.sessionStorage.getItem(KEY));
    return Number.isInteger(value) && value >= 2000 && value < currentYear() ? value : null;
  } catch {
    return null;
  }
}

/** The year the operation pages count now. */
export const getOperationYear = () => stored() ?? currentYear();

/** Picks the year to count; the current year (or null) goes back to following the calendar. */
export function setOperationYear(year: number | null) {
  try {
    if (year === null || year >= currentYear()) window.sessionStorage.removeItem(KEY);
    else window.sessionStorage.setItem(KEY, String(year));
  } catch {
    // Storage blocked: the current year is used.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

/** The operation year, re-rendering when another part of the page picks one. */
export function useOperationYear() {
  return useSyncExternalStore(subscribe, getOperationYear, getOperationYear);
}

/** Whether `year` is an earlier year looked back at (not the current one). */
export const isPastYear = (year: number) => year < currentYear();
