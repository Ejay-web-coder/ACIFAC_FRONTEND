import { Link } from 'react-router-dom';
import { History } from 'lucide-react';
import { currentYear, isPastYear, setOperationYear, useOperationYear } from '../../lib/operationYear';

/** Over every administrator page while an earlier operation year is picked (Settings > Annual Book). */
export function OperationYearNotice() {
  const year = useOperationYear();
  if (!isPastYear(year)) return null;
  const thisYear = currentYear();
  return (
    <div role="status" className="mb-4 flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2">
        <History className="mt-0.5 h-4 w-4 shrink-0" />
        <span>You are looking at the <strong>{year}</strong> operations: the dashboard and the operation pages count {year} only. Balances (members, share capital, savings, unpaid loans, stock) are as they are now.</span>
      </p>
      <div className="flex shrink-0 gap-2">
        <Link to="/settings?tab=annual-book" className="inline-flex min-h-9 items-center rounded-lg px-3 font-semibold text-amber-900 hover:bg-amber-100">Annual Book</Link>
        <button type="button" onClick={() => setOperationYear(null)} className="inline-flex min-h-9 items-center rounded-lg bg-amber-600 px-3 font-semibold text-white hover:bg-amber-700">Back to {thisYear}</button>
      </div>
    </div>
  );
}
