// Cash Ledger: the office's cash book (receipts and disbursements with a running
// balance), replacing the Excel file "LEDGER 2026 - Ms.A.xlsx". A module of its
// own: its pages are reached only from its own tab bar, it calls only
// /api/cash-ledger, and nothing else in the system uses this folder. Removing the
// folder, its route in App.tsx and its sidebar item in Layout.tsx removes it.
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { BarChart3, BookOpen, CirclePlus, FileText, FileUp, HandCoins, LayoutDashboard, Lock, Receipt, Settings as SettingsIcon, type LucideIcon } from 'lucide-react';
import { CashLedgerProvider, useCashLedger } from './CashLedgerContext';
import { DashboardTab } from './DashboardTab';
import { EntryForm } from './EntryForm';
import { EntryListTab } from './EntryListTab';
import { LedgerTab } from './LedgerTab';
import { ReportsTab } from './ReportsTab';
import { SettingsTab } from './SettingsTab';
import { labelClass } from './ui';

const TABS: Array<{ to: string; label: string; icon: LucideIcon }> = [
  { to: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: 'new', label: 'New Entry', icon: CirclePlus },
  { to: 'ledger', label: 'Ledger', icon: BookOpen },
  { to: 'receipts', label: 'Cash Receipts', icon: Receipt },
  { to: 'disbursements', label: 'Disbursements', icon: HandCoins },
  { to: 'reports', label: 'Reports', icon: BarChart3 },
  { to: 'settings', label: 'Settings', icon: SettingsIcon },
];

export function CashLedger() {
  return (
    <CashLedgerProvider>
      <CashLedgerShell />
    </CashLedgerProvider>
  );
}

function CashLedgerShell() {
  const { years, year, selectYear, error, loading } = useCashLedger();
  const noYears = !loading && !years.length;
  const { pathname } = useLocation();
  // A year with no entries yet: point to the Excel import (not on Settings, where it is, nor on the entry form).
  const showImportHint = !loading && !error && year && year.entryCount === 0 && !year.isClosed && !/\/cash-ledger\/(settings|new|edit)/.test(pathname);

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <p className="text-sm text-gray-600">Receipts and disbursements with a running balance. Debit, credit, balances and totals are added up by the system.</p>
        <div className="flex items-end gap-3">
          {year?.isClosed && <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-700 ring-1 ring-gray-200"><Lock className="h-3.5 w-3.5" />{year.year} is closed</span>}
          <label className={labelClass}>Year
            <select
              value={year?.id ?? ''}
              onChange={(event) => selectYear(Number(event.target.value))}
              disabled={!years.length}
              className="mt-1 block min-w-28 rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-600"
            >
              {years.map((item) => <option key={item.id} value={item.id}>{item.year}{item.isClosed ? ' (closed)' : ''}</option>)}
            </select>
          </label>
        </div>
      </div>

      <nav className="no-scrollbar flex w-full gap-1 overflow-x-auto rounded-xl bg-gray-100 p-1" aria-label="Cash Ledger">
        {TABS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={`/cash-ledger/${to}`}
            className={({ isActive }) => `inline-flex min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition-colors ${isActive ? 'bg-white text-green-800 shadow-sm ring-1 ring-gray-200' : 'text-gray-600 hover:text-gray-900'}`}
          >
            <Icon className="h-4 w-4" />{label}
          </NavLink>
        ))}
      </nav>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {showImportHint && year && (
        <div className="flex flex-col gap-3 rounded-2xl border border-green-200 bg-green-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-green-900">
            <span className="font-semibold">{year.year} has no entries yet.</span> Bring in the Excel cash book (sheet &ldquo;LEDGER {year.year}&rdquo;), or type the entries one by one under New Entry.
          </p>
          <div className="flex shrink-0 flex-wrap gap-2">
            <NavLink to="/cash-ledger/settings#import" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-green-600 px-4 text-sm font-semibold text-white hover:bg-green-700"><FileUp className="h-4 w-4" />Import from Excel</NavLink>
            <NavLink to="/cash-ledger/new" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-green-300 bg-white px-4 text-sm font-semibold text-green-800 hover:bg-green-100"><CirclePlus className="h-4 w-4" />New entry</NavLink>
          </div>
        </div>
      )}
      {noYears ? (
        <Routes>
          <Route path="settings" element={<SettingsTab />} />
          <Route path="*" element={<NoYear />} />
        </Routes>
      ) : (
        <Routes>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<DashboardTab />} />
          <Route path="new" element={<EntryForm />} />
          <Route path="edit/:entryId" element={<EntryForm />} />
          <Route path="ledger" element={<LedgerTab />} />
          <Route path="receipts" element={<EntryListTab type="receipt" />} />
          <Route path="disbursements" element={<EntryListTab type="disbursement" />} />
          <Route path="reports" element={<ReportsTab />} />
          <Route path="settings" element={<SettingsTab />} />
          <Route path="*" element={<Navigate to="/cash-ledger/dashboard" replace />} />
        </Routes>
      )}
    </div>
  );
}

function NoYear() {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-[var(--shadow-card)]">
      <FileText className="mx-auto h-8 w-8 text-green-600" />
      <p className="mt-3 font-semibold text-gray-900">No year yet</p>
      <p className="mt-1 text-sm text-gray-500">Add the year and its beginning balance under Settings first.</p>
      <NavLink to="/cash-ledger/settings" className="mt-4 inline-flex min-h-10 items-center rounded-xl bg-green-600 px-4 text-sm font-semibold text-white hover:bg-green-700">Open Settings</NavLink>
    </div>
  );
}
