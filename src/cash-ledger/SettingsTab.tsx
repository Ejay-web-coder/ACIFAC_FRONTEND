// Cash Ledger settings: a side menu and one section at a time (settings/). The
// section is in the address (/cash-ledger/settings/categories), so refresh and the
// back button keep it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { CalendarDays, FileUp, Tags, type LucideIcon } from 'lucide-react';
import { errorMessage } from '../lib/api';
import { useLiveRefresh } from '../lib/liveUpdates';
import { formatDate } from '../utils/dateTime';
import { fetchImports, type LedgerImport } from './api';
import { useCashLedger } from './CashLedgerContext';
import { CategoriesSection } from './settings/CategoriesSection';
import { ImportSection } from './settings/ImportSection';
import { YearSection, type ImportedNotice } from './settings/YearSection';

type SectionId = 'year' | 'categories' | 'import';
const SECTIONS: Array<{ id: SectionId; label: string; icon: LucideIcon }> = [
  { id: 'year', label: 'Year and balance', icon: CalendarDays },
  { id: 'categories', label: 'Categories', icon: Tags },
  { id: 'import', label: 'Import from Excel', icon: FileUp },
];

export function SettingsTab() {
  const { year, loading } = useCashLedger();
  const { section } = useParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { imports, importsError, reloadImports } = useImports(year?.id ?? null);
  const [imported, setImported] = useState<ImportedNotice | null>(null);

  const known = SECTIONS.find((item) => item.id === section)?.id;
  // The address before the sections had their own: /cash-ledger/settings#import.
  const current: SectionId = known ?? (hash === '#import' ? 'import' : 'year');
  useEffect(() => { if (!known) navigate(`/cash-ledger/settings/${current}`, { replace: true }); }, [known, current, navigate]);
  // The message after an import goes away with the section.
  useEffect(() => { if (current !== 'year') setImported(null); }, [current]);

  const lastImport = imports?.find((item) => !item.undoneAt);
  const smallLine: Record<SectionId, string> = {
    year: loading ? 'Loading…' : year ? `${year.year} is ${year.isClosed ? 'closed' : 'open'}` : 'No year yet',
    categories: 'Income and expense',
    import: importsError ? 'Could not load' : loading || (year && !imports) ? 'Loading…' : lastImport ? `Imported ${formatDate(lastImport.importedAt, true)}` : imports?.length ? 'Last import undone' : 'No imports yet',
  };

  return (
    <div data-ledger-settings className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-6">
      <nav aria-label="Settings sections" className="rounded-2xl border border-gray-200 bg-white p-2">
        <ul className="space-y-1">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <li key={id}>
              <Link
                to={`/cash-ledger/settings/${id}`}
                aria-current={current === id ? 'page' : undefined}
                className={`flex min-h-14 items-center gap-3 rounded-xl px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#33742a] ${current === id ? 'bg-[#dfedda]' : 'hover:bg-[#f7f8f6]'}`}
              >
                <Icon className={`h-5 w-5 shrink-0 ${current === id ? 'text-[#33742a]' : 'text-[#51594f]'}`} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[#1b211a]">{label}</span>
                  <span className="block text-[13px] text-[#51594f]">{smallLine[id]}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0">
        {current === 'year' && <YearSection imports={imports} imported={imported} onDismissImported={() => setImported(null)} />}
        {current === 'categories' && <CategoriesSection />}
        {/* Kept while another section is open: a file being checked is not lost by looking at the categories. */}
        <div hidden={current !== 'import'}>
          <ImportSection
            imports={imports} importsError={importsError} reloadImports={reloadImports}
            onImported={(notice) => { setImported(notice); navigate('/cash-ledger/settings/year'); }}
          />
        </div>
      </div>
    </div>
  );
}

/** The year's imports, newest first: null while they load. */
function useImports(yearId: number | null) {
  const [state, setState] = useState<{ yearId: number; imports: LedgerImport[] | null; error: string | null } | null>(null);
  // A list that arrives after another year was picked is dropped.
  const shown = useRef(yearId);
  shown.current = yearId;
  const reloadImports = useCallback(async () => {
    if (!yearId) return;
    try {
      const imports = await fetchImports(yearId);
      if (shown.current === yearId) setState({ yearId, imports, error: null });
    } catch (reason) {
      if (shown.current !== yearId) return;
      // A failed reload keeps the list already shown.
      setState((current) => (current?.yearId === yearId && current.imports ? current : { yearId, imports: null, error: errorMessage(reason, 'The imported files could not be loaded.') }));
    }
  }, [yearId]);
  useEffect(() => { void reloadImports(); }, [reloadImports]);
  useLiveRefresh(['cash_ledger'], () => { void reloadImports(); });
  const own = state?.yearId === yearId ? state : null;
  return { imports: own?.imports ?? null, importsError: own?.error ?? null, reloadImports };
}
