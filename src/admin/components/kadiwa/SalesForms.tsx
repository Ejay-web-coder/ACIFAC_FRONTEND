import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Eye, LoaderCircle, Pencil, Plus, Printer, ReceiptText, ScanLine, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  createKadiwaSale, deleteKadiwaSale, fetchKadiwaSales, updateKadiwaSale,
  type KadiwaGood, type KadiwaInventoryItem, type KadiwaSale, type KadiwaSaleExpense, type KadiwaSalesLine, type KadiwaSalesReport, type KadiwaBranch, type KadiwaBranchFilter,
} from '../../../app/services/authApi';
import { addDateOnlyDays, dateOnlyToday, formatDate, formatTime } from '../../../utils/dateTime';
import { peso, pricedAtSale, productLabel } from './InventoryForms';
import { StoreItemsPicker, storeLineProblem, storeSelection, type StorePrices, type StoreQuantities } from './StoreItemsPicker';
import { MemberPurchaseList, MemberPurchasesInput, memberPurchaseProblem, memberPurchaseTyped, pointsFor, type MemberPurchaseRow } from './MemberPurchases';
import { amountWithoutLines, changeGood, goodProblem, inventoryForEdit, saleFormStart, type GoodRow } from './saleEdit';
import { confirmAction } from '../../../app/components/common/ConfirmDialog';
import { useOperationYear } from '../../../lib/operationYear';

// Kadiwa sales follow the Kadiwa ng Pangulo daily sales form: the seller, the
// date, and each good sold with its unit, price, quantity and total amount.
// The history adds them up per day, per 15 days and per month, like the
// "September 1 to 15" summary.
export const GOODS_UNITS = ['KILO', 'TRAY', 'BALOT', 'PC', 'PACK', 'BOTTLE', 'SACK'];
const MONEY = /^\d+(\.\d{1,2})?$/;
const DRAFT_KEY = 'acifac.kadiwa.saleSheet';
const FIELD = 'min-w-0 rounded-lg border border-gray-300 bg-white py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600';
const INPUT = `${FIELD} w-full px-2.5`;

/** 0.75 -> "0.75", 34.46666 -> "34.4667" */
export const formatQuantity = (value: number | null) => (value === null ? '' : Number(value.toFixed(4)).toLocaleString('en-PH', { maximumFractionDigits: 4 }));
export const plainAmount = (value: number) => value.toLocaleString('en-PH', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });
export const formatPrice = (line: Pick<KadiwaSalesLine, 'price' | 'priceMax'>) => (line.price === null ? '' : line.priceMax !== null ? `${plainAmount(line.price)} - ${plainAmount(line.priceMax)}` : plainAmount(line.price));
/** "2026-09-01" -> "SEPTEMBER 1, 2026", as the form writes its date. */
const formDate = (value: string) => formatDate(value).toUpperCase();
// "5 goods", "3 store items", "2 goods · 1 store item"; sales saved before goods were itemized count their lines.
const saleContents = (sale: KadiwaSale) => {
  const parts = [];
  if (sale.goods.length) parts.push(`${sale.goods.length} ${sale.goods.length === 1 ? 'good' : 'goods'}`);
  if (sale.items.length) parts.push(`${sale.items.length} store ${sale.items.length === 1 ? 'item' : 'items'}`);
  return parts.length ? parts.join(' · ') : `${sale.lines.length} ${sale.lines.length === 1 ? 'good' : 'goods'}`;
};
export const saleGross = (sale: Pick<KadiwaSale, 'groceries' | 'vegetables' | 'meat'>) => Math.round((sale.groceries + sale.vegetables + sale.meat) * 100) / 100;

// ----- New Sale: the daily sales form --------------------------------------------------------------

// Everything sold comes from the store's inventory (Groceries and Goods).
type SaleTab = 'goods' | 'store' | 'members' | 'expenses';
interface ExpenseRow { key: number; description: string; amount: string }
// rows: what drafts saved before the goods list was taken off kept; it is no longer read.
interface SaleDraft { saleDate: string; rows?: unknown[]; store: StoreQuantities; storePrices?: StorePrices; expenses: ExpenseRow[]; members?: MemberPurchaseRow[] }

// Offered when typing what an expense was for; anything else can be typed.
const EXPENSE_KINDS = ['Transportation', 'Plastic bags', 'Ice', 'Labor', 'Load / communication', 'Stall rental', 'Electricity', 'Water', 'Meals'];
const blankExpense = (key: number): ExpenseRow => ({ key, description: '', amount: '' });
const expenseTyped = (row: ExpenseRow) => Boolean(row.description.trim() || row.amount.trim());
function expenseProblem(row: ExpenseRow) {
  if (!row.description.trim()) return 'Enter what this expense was for.';
  if (!MONEY.test(row.amount.trim())) return 'Enter the amount, like 150 or 150.50.';
  return '';
}
const validMoney = (text: string) => MONEY.test(text.trim());

function readSaleDraft(key = DRAFT_KEY): SaleDraft | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) || 'null') as SaleDraft | null;
    if (!saved || typeof saved !== 'object') return null;
    // A draft from before expenses were listed has one amount; it becomes the first line.
    const oldAmount = typeof saved.expenses === 'string' ? String(saved.expenses).trim() : '';
    const expenses = Array.isArray(saved.expenses) && saved.expenses.length ? saved.expenses : [{ key: 1, description: '', amount: oldAmount }];
    // An older draft kept the store items as rows of product and quantity.
    const store: StoreQuantities = Array.isArray(saved.store)
      ? Object.fromEntries((saved.store as Array<{ inventoryId?: string; quantity?: string }>).filter((row) => row.inventoryId).map((row) => [row.inventoryId as string, String(row.quantity ?? '')]))
      : saved.store && typeof saved.store === 'object' ? saved.store : {};
    const storePrices: StorePrices = saved.storePrices && typeof saved.storePrices === 'object' ? saved.storePrices : {};
    const members = Array.isArray(saved.members) ? saved.members : undefined;
    // Only a draft with something still typed in it is brought back.
    if (!Object.values(store).some((value) => String(value).trim()) && !expenses.some(expenseTyped) && !members?.some(memberPurchaseTyped)) return null;
    return { saleDate: typeof saved.saleDate === 'string' ? saved.saleDate : dateOnlyToday(), store, storePrices, expenses, members };
  } catch {
    return null;
  }
}
function writeSaleDraft(draft: SaleDraft | null, key = DRAFT_KEY) {
  try {
    if (draft && (Object.values(draft.store).some((value) => value.trim()) || draft.expenses.some(expenseTyped) || draft.members?.some(memberPurchaseTyped))) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
  } catch { /* storage unavailable: the form still works, it is only not kept */ }
}

// The daily sales form. Everything sold comes from the inventory: how many of
// each product, deducted from stock, with its cost and net income. Expenses
// are optional. What is typed is kept in this browser until it is saved.
// goods: the paper Daily Sales form's goods, for Print blank form only.
// branches: the open branches the sale can be for (one when the page shows a single branch);
// only the chosen branch's products can be sold.
// sale: a saved sale to correct instead of a new one. It opens with what was saved,
// keeps its branch, and does not touch the unsaved New Sale kept in this browser.
export function NewSaleSheet({ goods, inventory: allInventory, branches, defaultBranchId, sale, onClose, onSaved }: {
  sale?: KadiwaSale;
  goods: KadiwaGood[]; inventory: KadiwaInventoryItem[]; branches: KadiwaBranch[]; defaultBranchId: number; onClose: () => void; onSaved: (sale: KadiwaSale) => void;
}) {
  const [branchId, setBranchId] = useState(sale?.branchId ?? defaultBranchId);
  const inventory = useMemo(() => (sale ? inventoryForEdit(allInventory, sale) : allInventory.filter((item) => item.branchId === branchId)), [allInventory, branchId, sale]);
  const start = useMemo(() => (sale ? saleFormStart(sale) : null), [sale]);
  const draft = useMemo<SaleDraft | null>(() => (start ? { ...start, expenses: start.expenses.length ? start.expenses : [blankExpense(1)] } : readSaleDraft()), [start]);
  // Goods typed on the daily form (vendors' and scanned forms): only on a sale being corrected.
  const [goodRows, setGoodRows] = useState<GoodRow[]>(start?.goods ?? []);
  const unlisted = sale ? amountWithoutLines(sale) : 0;
  // Quick search: shows only the products that match. What is typed in hidden lines is kept.
  const [search, setSearch] = useState('');
  const [saleDate, setSaleDate] = useState(draft?.saleDate ?? dateOnlyToday());
  const [store, setStore] = useState<StoreQuantities>(draft?.store ?? {});
  // The selling price typed for each good (Goods inventory) sold.
  const [storePrices, setStorePrices] = useState<StorePrices>(draft?.storePrices ?? {});
  const [expenses, setExpenses] = useState<ExpenseRow[]>(() => draft?.expenses ?? [blankExpense(1)]);
  const expenseKey = useRef(Math.max(1, ...(draft?.expenses ?? []).map((row) => row.key)) + 1);
  // The members who bought today, for their Kadiwa points.
  const [members, setMembers] = useState<MemberPurchaseRow[]>(() => (draft?.members?.length ? draft.members : [{ key: 1, member: null, amount: '' }]));
  const memberKey = useRef(Math.max(1, ...(draft?.members ?? []).map((row) => row.key)) + 1);
  const [expenseFocus, setExpenseFocus] = useState<number | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const today = dateOnlyToday();
  const navigate = useNavigate();
  const [tab, setTab] = useState<SaleTab>(start?.goods.length && !sale?.items.length ? 'goods' : 'store');
  const [printing, setPrinting] = useState(false);

  useEffect(() => { if (!sale) writeSaleDraft({ saleDate, store, storePrices, expenses, members }); }, [sale, saleDate, store, storePrices, expenses, members]);

  const { selected: storeSelected, revenue: storeTotal, cost: storeCost } = storeSelection(inventory, store, storePrices);
  const changeStore = (update: Parameters<typeof setStore>[0]) => { setError(''); setStore(update); };
  const changeStorePrices = (update: Parameters<typeof setStorePrices>[0]) => { setError(''); setStorePrices(update); };
  const goodsTotal = Math.round(goodRows.reduce((sum, row) => sum + (goodProblem(row) ? 0 : Number(row.amount)), 0) * 100) / 100;
  const gross = Math.round((storeTotal + goodsTotal + unlisted) * 100) / 100;
  // The expenses typed (blank lines are left out) and their total.
  const expenseLines = expenses.filter(expenseTyped);
  const expensesValue = Math.round(expenseLines.reduce((sum, row) => sum + (validMoney(row.amount) ? Number(row.amount) : 0), 0) * 100) / 100;
  const changeExpense = (key: number, field: 'description' | 'amount', value: string) => { setError(''); setExpenses((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row))); };
  const addExpense = () => { setTab('expenses'); const key = expenseKey.current++; setExpenses((current) => [...current, blankExpense(key)]); setExpenseFocus(key); };
  const memberLines = members.filter(memberPurchaseTyped);
  const changeMember = (key: number, update: Partial<MemberPurchaseRow>) => { setError(''); setMembers((current) => current.map((row) => (row.key === key ? { ...row, ...update } : row))); };
  const addMember = () => setMembers((current) => [...current, { key: memberKey.current++, member: null, amount: '' }]);
  const removeMember = (key: number) => setMembers((current) => (current.length === 1 ? [{ key: memberKey.current++, member: null, amount: '' }] : current.filter((row) => row.key !== key)));
  const removeExpense = (key: number) => setExpenses((current) => (current.length === 1 ? [blankExpense(expenseKey.current++)] : current.filter((row) => row.key !== key)));
  const query = search.trim().toLowerCase();
  const typedAnything = storeSelected.length > 0 || expenseLines.length > 0 || memberLines.length > 0;

  const opened = useRef(JSON.stringify([saleDate, store, storePrices, expenses, members, goodRows]));
  const close = async () => {
    if (sale) {
      const now = JSON.stringify([saleDate, store, storePrices, expenses, members, goodRows]);
      if (now !== opened.current && !(await confirmAction('Close without saving your changes to this sale?', { confirmLabel: 'Close', danger: true }))) return;
      onClose();
      return;
    }
    if (typedAnything && !(await confirmAction('Close the sales form? What you typed stays in this browser until you save or clear it.', { confirmLabel: 'Close' }))) return;
    onClose();
  };
  const reset = () => {
    setStore({});
    setStorePrices({});
    setExpenses([blankExpense(expenseKey.current++)]);
    setMembers([{ key: memberKey.current++, member: null, amount: '' }]);
    setShowProblems(false);
    setError('');
    setSearch('');
    setTab('store');
  };
  const clear = async () => {
    if (typedAnything && !(await confirmAction('Clear every amount on this form?', { confirmLabel: 'Clear', danger: true }))) return;
    reset();
  };

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Enter moves down to the same box on the next line shown, as when filling in the paper form.
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    const target = event.target as HTMLElement;
    if (event.key !== 'Enter' || target.tagName !== 'INPUT') return;
    event.preventDefault();
    if (!target.dataset.field) return;
    const boxes = [...document.querySelectorAll<HTMLInputElement>(`[data-field="${target.dataset.field}"]:not(:disabled)`)];
    boxes[boxes.indexOf(target as HTMLInputElement) + 1]?.focus();
  };
  // Enter in the search box goes to the first product's quantity.
  const goToFirstResult = () => {
    setTab('store');
    window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[aria-labelledby="new-sale-title"] [data-field="store"]:not(:disabled)')?.focus());
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setShowProblems(true);
    if (!saleDate || saleDate > today) { setError('Enter the date of the sales (not a future date).'); return; }
    const storeProblem = storeSelected.find(({ item, quantity, price }) => storeLineProblem(item, quantity, price));
    if (storeProblem) { setTab('store'); setError(`${productLabel(storeProblem.item)}: ${storeLineProblem(storeProblem.item, storeProblem.quantity, storeProblem.price)}`); return; }
    const badGood = goodRows.find((row) => goodProblem(row));
    if (badGood) { setTab('goods'); setError(`${badGood.name}: ${goodProblem(badGood)}`); return; }
    if (sale && !storeSelected.length && !goodRows.length && !unlisted && !expenseLines.length) { setError('Nothing is left on this sale. Close this and delete the sale instead.'); return; }
    if (!sale && !storeSelected.length) { setTab('store'); setError('Enter the quantity of at least one product sold.'); return; }
    const badExpense = expenseLines.find((row) => expenseProblem(row));
    if (badExpense) { setTab('expenses'); setError(`Expense ${expenses.indexOf(badExpense) + 1}: ${expenseProblem(badExpense)}`); return; }
    const badMember = memberLines.find((row) => memberPurchaseProblem(row, members));
    if (badMember) { setTab('members'); setError(`Member purchase ${members.indexOf(badMember) + 1}: ${memberPurchaseProblem(badMember, members)}`); return; }
    const membersTotal = memberLines.reduce((sum, row) => sum + Number(row.amount), 0);
    if (membersTotal > gross + 0.001) { setTab('members'); setError(`The member purchases (${peso(membersTotal)}) are more than the day's total sales (${peso(gross)}).`); return; }
    setSaving(true);
    try {
      const entry = {
        saleDate,
        expenses: expenseLines.map((row) => ({ description: row.description.trim(), amount: row.amount.trim() })),
        goods: goodRows.map(({ name, unit, category, price, quantity, amount }) => ({ name, unit, category, price: price.trim(), quantity: quantity.trim(), amount: amount.trim() })),
        items: storeSelected.map(({ item, quantity, price }) => ({ inventoryId: item.id, quantity, ...(pricedAtSale(item) ? { price } : {}) })),
        memberPurchases: memberLines.map((row) => ({ memberId: row.member!.id, amount: row.amount.trim() })),
      };
      const response = sale ? await updateKadiwaSale(sale.id, entry) : await createKadiwaSale({ branchId, ...entry });
      if (!sale) writeSaleDraft(null);
      toast.success(`Sale ${sale ? 'corrected' : 'saved'} for ${formatDate(response.sale.saleDate)}`, { description: `${response.sale.seller} · Total ${peso(saleGross(response.sale))} · Net income ${peso(response.sale.netSales)}` });
      onSaved(response.sale);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save the sale.');
    } finally {
      setSaving(false);
    }
  };

  const membersSum = Math.round(memberLines.reduce((sum, row) => sum + (validMoney(row.amount) ? Number(row.amount) : 0), 0) * 100) / 100;
  const netIncome = Math.round((gross - expensesValue - storeCost) * 100) / 100;
  const branchName = sale ? sale.branchName ?? '' : branches.find((branch) => branch.id === branchId)?.name ?? '';
  const storeMatches = query ? inventory.filter((item) => `${productLabel(item)} ${item.id} ${item.category}`.toLowerCase().includes(query)).length : inventory.length;
  const productsOk = storeSelected.length > 0 || goodRows.length > 0 || unlisted > 0;

  const printBlank = async () => {
    setPrinting(true);
    try {
      const pdf = await import('./kadiwaFormPdf');
      await pdf.downloadSalesFormPdf(goods, inventory);
    } catch (printError) {
      toast.error('The form could not be made', { description: printError instanceof Error ? printError.message : 'Please try again.' });
    } finally {
      setPrinting(false);
    }
  };
  // The filled paper form is saved through the OCR Scanner. What is typed here stays in this browser.
  const scanForm = () => { onClose(); navigate('/ocr'); };

  const tabs: Array<{ id: SaleTab; label: string; note: string }> = [
    ...(start?.goods.length ? [{ id: 'goods' as const, label: 'Goods sold', note: goodRows.length ? peso(goodsTotal) : '' }] : []),
    { id: 'store', label: 'Store inventory', note: query ? `${storeMatches}` : storeSelected.length ? peso(storeTotal) : '' },
    { id: 'members', label: 'Member purchases', note: memberLines.length ? `${memberLines.length}` : '' },
    { id: 'expenses', label: 'Expenses', note: expenseLines.length ? peso(expensesValue) : 'Optional' },
  ];

  const goodsPanel = (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <p className="text-xs text-gray-500">Goods written on the daily form, not from the inventory. A new quantity or price works out the amount again.</p>
      <ul className="mt-2 space-y-3">
        {goodRows.map((row) => {
          const problem = goodProblem(row);
          return (
            <li key={row.key} className="rounded-lg border border-gray-200 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-sm font-semibold text-gray-900">{row.name}{row.unit && <span className="font-normal text-gray-500"> · {row.unit}</span>}</p>
                <button type="button" onClick={() => { setError(''); setGoodRows((current) => current.filter((other) => other.key !== row.key)); }} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label={`Take ${row.name} off the sale`}><Trash2 className="h-4 w-4" /></button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['quantity', 'price', 'amount'] as const).map((field) => (
                  <label key={field} className="text-xs text-gray-600">{field === 'quantity' ? 'Quantity' : field === 'price' ? 'Price' : 'Total amount'}
                    <input inputMode="decimal" data-field={`good-${field}`} value={row[field]} onChange={(event) => { const { value } = event.target; setError(''); setGoodRows((current) => current.map((other) => (other.key === row.key ? changeGood(other, field, value) : other))); }} className={`${INPUT} mt-1 text-right tabular-nums`} />
                  </label>
                ))}
              </div>
              {problem && <p className="pt-1 text-xs text-red-600">{problem}</p>}
            </li>
          );
        })}
      </ul>
      {!goodRows.length && <p className="p-4 text-center text-sm text-gray-500">Every good was taken off this sale.</p>}
    </div>
  );

  const expensesPanel = (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <p className="text-xs text-gray-500">What each expense was for and how much. Leave it blank if there were none.</p>
      <div className="mt-3 hidden grid-cols-[minmax(0,1fr)_8rem_2.25rem] gap-2 text-xs font-medium text-gray-500 sm:grid"><span>What it was for</span><span>Amount</span><span /></div>
      <ul className="mt-1 space-y-2">
        {expenses.map((row, index) => {
          const problem = showProblems && expenseTyped(row) ? expenseProblem(row) : '';
          return (
            <li key={row.key}>
              <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_2.25rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_2.25rem]">
                <input value={row.description} onChange={(event) => changeExpense(row.key, 'description', event.target.value)} autoFocus={row.key === expenseFocus} list="kadiwa-expense-kinds" maxLength={120} autoComplete="off" placeholder="Transportation, ice, plastic bags…" aria-label={`Expense ${index + 1}: what it was for`} className={`${INPUT} ${problem && !row.description.trim() ? 'border-red-400' : ''}`} />
                <input inputMode="decimal" value={row.amount} onChange={(event) => changeExpense(row.key, 'amount', event.target.value)} placeholder="0.00" aria-label={`Expense ${index + 1}: amount`} className={`${INPUT} text-right ${problem && row.description.trim() ? 'border-red-400' : ''}`} />
                {expenses.length > 1 || expenseTyped(row)
                  ? <button type="button" onClick={() => removeExpense(row.key)} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove expense ${index + 1}`}><Trash2 className="h-4 w-4" /></button>
                  : <span />}
              </div>
              {problem && <p className="pt-1 text-xs text-red-600">{problem}</p>}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={addExpense} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-700 ring-1 ring-gray-300 hover:bg-gray-50"><Plus className="h-4 w-4" />Add another expense</button>
      </div>
      <p className="mt-3 text-right text-sm text-gray-600">Total <span className="font-semibold tabular-nums text-gray-900">{peso(expensesValue)}</span></p>
      <datalist id="kadiwa-expense-kinds">{EXPENSE_KINDS.map((kind) => <option key={kind} value={kind} />)}</datalist>
    </div>
  );

  const summaryLine = (label: ReactNode, value: string, target: SaleTab, muted = false) => (
    <button type="button" onClick={() => setTab(target)} className={`flex w-full items-baseline justify-between gap-2 rounded-md px-1 py-1 text-left text-sm hover:bg-gray-50 ${muted ? 'text-gray-500' : 'text-gray-700'}`}>
      <span className="min-w-0">{label}</span><span className="shrink-0 font-semibold tabular-nums text-gray-900">{value}</span>
    </button>
  );
  const saveButtons = (
    <>
      <button type="submit" disabled={saving} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-green-700 px-5 text-sm font-semibold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Saving…' : sale ? 'Save Changes' : 'Save Sale'}</button>
      <div className={`grid gap-2 ${sale ? '' : 'grid-cols-2'}`}>
        <button type="button" onClick={close} className="inline-flex min-h-10 items-center justify-center rounded-xl bg-white px-3 text-sm font-medium text-gray-700 ring-1 ring-gray-300 hover:bg-gray-50">Cancel</button>
        {!sale && <button type="button" onClick={clear} className="inline-flex min-h-10 items-center justify-center rounded-xl px-3 text-sm font-medium text-gray-600 hover:bg-gray-100">Clear form</button>}
      </div>
    </>
  );

  return (
    <div className="acf-modal fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-2 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="new-sale-title">
      <form onSubmit={(event) => void submit(event)} onKeyDown={onKeyDown} noValidate className="flex h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-gray-50 shadow-2xl">
        <div className="flex items-center gap-3 bg-green-800 px-4 py-3 text-white sm:px-5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/15"><ReceiptText className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-green-100">Kadiwa ng Pangulo</p>
            <h2 id="new-sale-title" className="text-lg font-bold leading-tight">{sale ? `Edit Sale ${sale.id}` : 'New Sale'}</h2>
          </div>
          {!sale && <><button type="button" onClick={() => void printBlank()} disabled={printing} title="Print the Daily Sales form to fill in at the store" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 text-sm font-medium ring-1 ring-white/30 hover:bg-white/20 disabled:opacity-60">
            {printing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}<span className="hidden sm:inline">Print blank form</span>
          </button>
          <button type="button" onClick={scanForm} title="Scan the filled form in the OCR Scanner to save it here" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 text-sm font-medium ring-1 ring-white/30 hover:bg-white/20">
            <ScanLine className="h-4 w-4" /><span className="hidden sm:inline">Scan filled form</span>
          </button></>}
          <button type="button" onClick={close} className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white" aria-label={sale ? 'Close edit sale' : 'Close new sale'}><X className="h-5 w-5" /></button>
        </div>

        {/* Each part of the form is a tab that scrolls on its own; the totals stay in view on the right. */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-2 sm:p-4 lg:grid lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-gray-200 bg-white p-3 sm:gap-3 md:grid-cols-[minmax(0,1fr)_10rem_minmax(0,1.4fr)]">
              <label className="text-xs font-semibold text-gray-700">Branch
                {!sale && branches.length > 1 ? (
                  <select value={branchId} onChange={(event) => { setBranchId(Number(event.target.value)); setError(''); }} className={`${INPUT} mt-1 font-normal`}>
                    {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                  </select>
                ) : <span className={`${INPUT} mt-1 block truncate bg-gray-50 font-normal text-gray-900`}>{branchName || '-'}</span>}
              </label>
              <label className="text-xs font-semibold text-gray-700">Date
                <input type="date" value={saleDate} max={today} onChange={(event) => { setSaleDate(event.target.value); setError(''); }} className={`${INPUT} mt-1 font-normal`} />
              </label>
              <label className="col-span-2 text-xs font-semibold text-gray-700 md:col-span-1">Find a product
                <span className="relative mt-1 block font-normal">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') goToFirstResult(); }} autoComplete="off" placeholder="Pork, tuna, saging…" aria-label="Search the store's products" className={`${INPUT} pl-9`} />
                </span>
              </label>
              {sale && <p className="col-span-2 text-xs text-gray-600 md:col-span-3">The stock shown includes what this sale took. Products already on it keep the price and cost they were sold at.{unlisted > 0 && ` ${peso(unlisted)} of this sale has no product listed; it stays as it is.`}</p>}
              {!sale && draft && !query && <p className="col-span-2 text-xs text-amber-700 md:col-span-3">Unsaved entries from before were brought back. Use Clear form to start over.</p>}
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="flex gap-1 overflow-x-auto border-b border-gray-200 px-2 pt-2" role="tablist" aria-label="Parts of the sale">
                {tabs.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button key={item.id} type="button" role="tab" aria-selected={active} onClick={() => setTab(item.id)}
                      className={`-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${active ? 'border-green-700 text-green-800' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
                      {item.label}
                      {item.note && <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>{item.note}</span>}
                    </button>
                  );
                })}
              </div>
              {tab === 'goods' && goodsPanel}
              {tab === 'store' && <StoreItemsPicker inventory={inventory} quantities={store} onChange={changeStore} prices={storePrices} onPriceChange={changeStorePrices} showProblems={showProblems} query={query} />}
              {tab === 'members' && <MemberPurchasesInput rows={members} onChange={changeMember} onAdd={addMember} onRemove={removeMember} showProblems={showProblems} salesTotal={gross} />}
              {tab === 'expenses' && expensesPanel}
            </div>
          </div>

          {/* Totals: a side panel on wide screens, a short bar on phones. */}
          <aside className="hidden min-h-0 flex-col gap-3 overflow-y-auto rounded-xl border border-gray-200 bg-white p-4 lg:flex">
            <div>
              <p className="text-xs font-medium text-gray-500">Total sales</p>
              <p className="text-3xl font-bold tabular-nums text-gray-900">{peso(gross)}</p>
              <p className="text-xs text-gray-500">{branchName}{branchName && saleDate ? ', ' : ''}{saleDate ? formatDate(saleDate) : ''}</p>
            </div>
            <div className="border-t border-gray-100 pt-2">
              {summaryLine(<>Store inventory <span className="text-gray-400">({storeSelected.length} {storeSelected.length === 1 ? 'product' : 'products'})</span></>, peso(storeTotal), 'store')}
              {goodRows.length > 0 && summaryLine('Goods sold', peso(goodsTotal), 'goods')}
              {storeCost > 0 && summaryLine('Cost of products sold', `−${peso(storeCost)}`, 'store', true)}
              {summaryLine(<>Member purchases <span className="text-gray-400">({pointsFor(membersSum).toLocaleString('en-PH', { maximumFractionDigits: 2 })} points)</span></>, peso(membersSum), 'members', true)}
              {summaryLine('Expenses', `−${peso(expensesValue)}`, 'expenses')}
            </div>
            <div className="flex items-baseline justify-between rounded-lg bg-green-50 px-3 py-3">
              <span className="text-sm font-semibold text-green-900">Net income</span>
              <span className={`text-xl font-bold tabular-nums ${netIncome < 0 ? 'text-red-700' : 'text-green-800'}`}>{peso(netIncome)}</span>
            </div>
            <p className={`flex gap-1.5 text-xs ${productsOk ? 'text-green-800' : 'text-gray-600'}`}>
              {productsOk ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />}
              {productsOk ? 'At least one product entered' : 'Enter the quantity of at least one product sold'}
            </p>
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
            <div className="mt-auto space-y-2">{saveButtons}</div>
          </aside>

          <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-3 lg:hidden">
            <div className="flex items-end justify-between gap-3">
              <div><p className="text-xs text-gray-500">Total sold</p><p className="text-xl font-bold tabular-nums text-gray-900">{peso(gross)}</p></div>
              <p className="text-right text-xs text-gray-500">Expenses {peso(expensesValue)}<span className="block">Net income <span className={`font-semibold tabular-nums ${netIncome < 0 ? 'text-red-700' : 'text-green-700'}`}>{peso(netIncome)}</span></span></p>
            </div>
            {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
            {saveButtons}
          </div>
        </div>
      </form>
    </div>
  );
}

// ----- Sales history: per day, per 15 days, per month, overall ----------------------------------------------

export type SalesPeriodMode = 'day' | 'half' | 'month' | 'all';
export interface SalesPeriod { mode: SalesPeriodMode; date: string }

const pad = (value: number) => String(value).padStart(2, '0');
const monthName = (year: number, month: number) => new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1))).toUpperCase();
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The dates a period covers and its heading, as the Kadiwa forms write it. */
export function periodRange({ mode, date }: SalesPeriod) {
  const [year, month, day] = date.split('-').map(Number);
  const ym = `${year}-${pad(month)}`;
  const last = lastDay(year, month);
  if (mode === 'day') return { from: date, to: date, title: `${monthName(year, month)} ${day}, ${year}` };
  // Every sale: the server finds the first one; the heading is written once it has.
  if (mode === 'all') return { from: '', to: '', title: 'OVERALL' };
  if (mode === 'month') return { from: `${ym}-01`, to: `${ym}-${pad(last)}`, title: `${monthName(year, month)} ${year}` };
  return day <= 15
    ? { from: `${ym}-01`, to: `${ym}-15`, title: `${monthName(year, month)} 1 TO 15, ${year}` }
    : { from: `${ym}-16`, to: `${ym}-${pad(last)}`, title: `${monthName(year, month)} 16 TO ${last}, ${year}` };
}

export function shiftPeriod({ mode, date }: SalesPeriod, step: 1 | -1): SalesPeriod {
  if (mode === 'day') return { mode, date: addDateOnlyDays(date, step) };
  if (mode === 'all') return { mode, date };
  const [year, month, day] = date.split('-').map(Number);
  const monthStart = (offset: number, startDay: number) => {
    const shifted = new Date(Date.UTC(year, month - 1 + offset, startDay));
    return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
  };
  if (mode === 'month') return { mode, date: monthStart(step, 1) };
  const firstHalf = day <= 15;
  if (step === 1) return { mode, date: firstHalf ? monthStart(0, 16) : monthStart(1, 1) };
  return { mode, date: firstHalf ? monthStart(-1, 16) : monthStart(0, 1) };
}

const MODES: Array<{ key: SalesPeriodMode; label: string }> = [
  { key: 'day', label: 'Daily' },
  { key: 'half', label: '15 Days' },
  { key: 'month', label: 'Monthly' },
  { key: 'all', label: 'Overall' },
];

export function SalesHistory({ period, onPeriodChange, refreshKey, branch = 'all', showBranch = false, onEdit, onDeleted }: { onEdit?: (sale: KadiwaSale) => void; onDeleted?: () => void; period: SalesPeriod; onPeriodChange: (period: SalesPeriod) => void; refreshKey: number; branch?: KadiwaBranchFilter; showBranch?: boolean }) {
  const range = periodRange(period);
  const today = dateOnlyToday();
  const [sales, setSales] = useState<KadiwaSale[]>([]);
  const [report, setReport] = useState<KadiwaSalesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [openSale, setOpenSale] = useState<KadiwaSale | null>(null);
  // Overall: the days the server found, from the first sale to today.
  const [overallRange, setOverallRange] = useState<{ from: string; to: string } | null>(null);
  const overall = period.mode === 'all';
  // Overall is the operation year's (Settings > Annual Book): its first sale to December 31 or today.
  const year = useOperationYear();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchKadiwaSales(range.from, range.to, overall, branch, year)
      .then((data) => { if (!cancelled) { setSales(data.sales); setReport(data.report); setOverallRange(overall ? { from: data.from, to: data.to } : null); setError(''); } })
      .catch((loadError: Error) => { if (!cancelled) setError(loadError.message || 'Unable to load the sales.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [range.from, range.to, overall, refreshKey, branch, year]);

  // A wrong or repeated sale: administrators only (onEdit and onDeleted are given to them).
  const [deletingId, setDeletingId] = useState('');
  const remove = async (sale: KadiwaSale) => {
    if (deletingId) return;
    const effects = [sale.items.length ? 'its store items go back to the stock' : '', sale.memberPurchases.length ? 'its members lose the points from it' : ''].filter(Boolean);
    if (!(await confirmAction(`Delete sale ${sale.id} of ${formatDate(sale.saleDate)}, ${peso(saleGross(sale))}? It leaves every total and report${effects.length ? `, ${effects.join(', and ')}` : ''}. This cannot be undone.`, { confirmLabel: 'Delete', danger: true }))) return;
    setDeletingId(sale.id);
    try {
      const result = await deleteKadiwaSale(sale.id);
      setOpenSale(null);
      setSales((current) => current.filter((row) => row.id !== sale.id));
      toast.success(`Sale ${sale.id} deleted`, { description: [result.stockReturned ? 'Its store items are back in stock.' : '', result.scansToReview ? 'Its scanned form is back in review in the OCR Scanner.' : ''].filter(Boolean).join(' ') || undefined });
      onDeleted?.();
    } catch (deleteError) {
      toast.error('The sale was not deleted', { description: deleteError instanceof Error ? deleteError.message : 'Please try again.' });
    } finally {
      setDeletingId('');
    }
  };
  const edit = (sale: KadiwaSale) => { setOpenSale(null); onEdit?.(sale); };

  const query = search.trim().toLowerCase();
  const shownSales = query ? sales.filter((sale) => `${sale.id} ${sale.seller}`.toLowerCase().includes(query)) : sales;
  const next = shiftPeriod(period, 1);
  const nextStartsAfterToday = periodRange(next).from > today;
  const lines = report?.lines ?? [];
  const totals = report?.totals;
  // Overall is headed by the days it covers, once the server has found the first sale.
  const heading = overall
    ? (overallRange && totals?.sales ? `OVERALL: ${formatDate(overallRange.from).toUpperCase()} TO ${formatDate(overallRange.to).toUpperCase()}` : 'OVERALL')
    : range.title;
  const storeItems = useMemo(() => storeItemTotals(sales), [sales]);
  const expenseTotals = useMemo(() => expenseItemTotals(sales), [sales]);

  return (
    <div className="rounded-2xl border border-gray-200 bg-white shadow-[var(--shadow-card)]">
      <div className="flex flex-col gap-3 border-b border-gray-200 p-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Sales History</h2>
          <p className="text-sm text-gray-600">Goods sold per day, per 15 days, per month and overall. Select a sale to see its form.</p>
        </div>
        <div className="flex w-full gap-1 rounded-xl bg-gray-100 p-1 sm:w-fit" role="tablist" aria-label="Sales period">
          {MODES.map((mode) => (
            <button key={mode.key} type="button" role="tab" aria-selected={period.mode === mode.key} onClick={() => onPeriodChange({ mode: mode.key, date: period.date })}
              className={`inline-flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition-colors sm:flex-none ${period.mode === mode.key ? 'bg-white text-green-800 shadow-sm ring-1 ring-gray-200' : 'text-gray-600 hover:text-gray-900'}`}>
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-2">
          {!overall && <button type="button" onClick={() => onPeriodChange(shiftPeriod(period, -1))} className="rounded-lg p-2 text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50" aria-label="Previous period"><ChevronLeft className="h-4 w-4" /></button>}
          <p className="min-w-0 text-center text-sm font-bold tracking-wide text-gray-900 sm:text-base" aria-live="polite">{heading}</p>
          {!overall && <button type="button" onClick={() => onPeriodChange(next)} disabled={nextStartsAfterToday} className="rounded-lg p-2 text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50 disabled:opacity-40" aria-label="Next period"><ChevronRight className="h-4 w-4" /></button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {overall ? <span className="text-xs text-gray-500">Every sale since the first one</span> : period.mode === 'day'
            ? <input type="date" value={period.date} max={today} onChange={(event) => event.target.value && onPeriodChange({ mode: 'day', date: event.target.value })} aria-label="Day" className={`${FIELD} px-2.5`} />
            : <input type="month" value={period.date.slice(0, 7)} max={today.slice(0, 7)} onChange={(event) => event.target.value && onPeriodChange({ mode: period.mode, date: `${event.target.value}-${period.mode === 'half' && Number(period.date.slice(8)) > 15 ? '16' : '01'}` })} aria-label="Month" className={`${FIELD} px-2.5`} />}
          {period.mode === 'half' && (
            <select value={Number(period.date.slice(8)) > 15 ? 'second' : 'first'} onChange={(event) => onPeriodChange({ mode: 'half', date: `${period.date.slice(0, 7)}-${event.target.value === 'second' ? '16' : '01'}` })} aria-label="Which half of the month" className={`${FIELD} px-2`}>
              <option value="first">1 to 15</option>
              <option value="second">16 to end</option>
            </select>
          )}
        </div>
      </div>

      {error ? <p className="p-6 text-sm text-red-600">{error}</p> : (
        <>
          <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3 sm:gap-3 sm:px-6 lg:grid-cols-5">
            <Stat label="Sales" value={totals ? String(totals.sales) : ''} detail={totals ? `on ${totals.days} ${totals.days === 1 ? 'day' : 'days'}` : ''} />
            <Stat label="Total Amount of Goods Sold" value={totals ? peso(totals.gross) : ''} strong />
            <Stat label="Purchase Cost" value={totals ? peso(totals.costOfGoods) : ''} detail="cost price of store items sold" />
            <Stat label="Expenses" value={totals ? peso(totals.expenses) : ''} detail="transport, ice, bags…" />
            <Stat label="Net Income" value={totals ? peso(totals.net) : ''} />
          </div>

          <div className="px-4 pb-4 sm:px-6">
            <h3 className="mb-2 text-sm font-semibold text-gray-900">Goods sold{period.mode === 'day' ? ' this day' : ' in this period'}</h3>
            {loading && !report ? <p className="flex items-center justify-center gap-2 p-8 text-sm text-gray-500"><LoaderCircle className="h-4 w-4 animate-spin" />Loading sales…</p>
              : !lines.length ? <p className="rounded-xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500">No sales recorded {period.mode === 'day' ? 'on this day' : 'in this period'}.</p>
                : <GoodsTable lines={lines} total={totals?.gross ?? 0} />}
          </div>

          {storeItems.length > 0 && (
            <div className="px-4 pb-4 sm:px-6">
              <h3 className="mb-2 text-sm font-semibold text-gray-900">Store items sold <span className="font-normal text-gray-500">(counted in GROCERIES)</span></h3>
              <StoreItemsTable items={storeItems} />
            </div>
          )}

          {expenseTotals.length > 0 && (
            <div className="px-4 pb-4 sm:px-6">
              <h3 className="mb-2 text-sm font-semibold text-gray-900">Expenses</h3>
              <ExpenseList lines={expenseTotals} />
            </div>
          )}

          {sales.length > 0 && (
            <div className="border-t border-gray-100 px-4 pb-4 pt-3 sm:px-6">
              <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-sm font-semibold text-gray-900">Sales {period.mode === 'day' ? 'this day' : 'in this period'} ({sales.length})</h3>
                {sales.length > 3 && (
                  <div className="relative w-full sm:max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or sale ID" aria-label="Search sales by name or sale ID" className="w-full rounded-xl border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-green-600" />
                  </div>
                )}
              </div>
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
                {shownSales.map((sale) => (
                  <li key={sale.id} className="flex items-center">
                    <button type="button" onClick={() => setOpenSale(sale)} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left hover:bg-green-50/50 sm:px-4" aria-label={`View sale ${sale.id} by ${sale.seller}`}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-gray-900">{sale.seller}</p>
                        <p className="text-xs text-gray-500">{formatDate(sale.saleDate)} · {sale.id}{showBranch && sale.branchName ? ` · ${sale.branchName}` : ''} · {saleContents(sale)}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold tabular-nums text-gray-900">{peso(saleGross(sale))}</p>
                        {(sale.totalExpenses > 0 || sale.costOfGoods > 0) && <p className="text-xs text-gray-500">Net {peso(sale.netSales)}</p>}
                      </div>
                      <Eye className="h-4 w-4 shrink-0 text-green-700" />
                    </button>
                    {onEdit && onDeleted && (
                      <span className="flex shrink-0 items-center pr-2">
                        <button type="button" onClick={() => edit(sale)} className="rounded-lg p-2 text-green-700 hover:bg-green-50" aria-label={`Edit sale ${sale.id}`} title="Edit"><Pencil className="h-4 w-4" /></button>
                        <button type="button" onClick={() => void remove(sale)} disabled={Boolean(deletingId)} className="rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-40" aria-label={`Delete sale ${sale.id}`} title="Delete"><Trash2 className="h-4 w-4" /></button>
                      </span>
                    )}
                  </li>
                ))}
                {!shownSales.length && <li className="px-4 py-6 text-center text-sm text-gray-500">No sale matches your search.</li>}
              </ul>
            </div>
          )}
        </>
      )}

      {openSale && <SaleSheetModal sale={openSale} onClose={() => setOpenSale(null)} actions={onEdit && onDeleted && (
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => void remove(openSale)} disabled={Boolean(deletingId)} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-60"><Trash2 className="h-4 w-4" />{deletingId ? 'Deleting…' : 'Delete'}</button>
          <button type="button" onClick={() => edit(openSale)} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-green-700 px-4 text-sm font-semibold text-white hover:bg-green-800"><Pencil className="h-4 w-4" />Edit</button>
        </div>
      )} />}
    </div>
  );
}

// Every inventory product sold in the period, added up: quantity, price (lowest to highest) and amount.
// The cost is null when any of the product's sales was saved before cost prices were recorded.
interface StoreItemTotal { key: string; name: string; unit: string; quantity: number; amount: number; cost: number | null; priceMin: number; priceMax: number }
function storeItemTotals(sales: KadiwaSale[]): StoreItemTotal[] {
  const totals = new Map<string, StoreItemTotal>();
  for (const sale of sales) {
    for (const item of sale.items) {
      const key = `${item.inventoryId}|${item.unit}`;
      const total = totals.get(key);
      if (!total) { totals.set(key, { key, name: item.name, unit: item.unit, quantity: item.quantity, amount: item.lineTotal, cost: item.lineCost, priceMin: item.unitPrice, priceMax: item.unitPrice }); continue; }
      total.quantity = Math.round((total.quantity + item.quantity) * 100) / 100;
      total.amount = Math.round((total.amount + item.lineTotal) * 100) / 100;
      total.cost = total.cost === null || item.lineCost === null ? null : Math.round((total.cost + item.lineCost) * 100) / 100;
      total.priceMin = Math.min(total.priceMin, item.unitPrice);
      total.priceMax = Math.max(total.priceMax, item.unitPrice);
    }
  }
  return [...totals.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

function StoreItemsTable({ items }: { items: StoreItemTotal[] }) {
  const total = Math.round(items.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
  const costKnown = items.every((item) => item.cost !== null);
  const totalCost = Math.round(items.reduce((sum, item) => sum + (item.cost ?? 0), 0) * 100) / 100;
  const net = (item: StoreItemTotal) => (item.cost === null ? null : Math.round((item.amount - item.cost) * 100) / 100);
  const netText = (value: number | null) => (value === null ? '' : `${value < 0 ? '−' : ''}${plainAmount(Math.abs(value))}`);
  const netClass = (value: number | null) => (value === null ? 'text-gray-400' : value < 0 ? 'text-red-700' : 'text-green-700');
  const price = (item: StoreItemTotal) => (item.priceMin === item.priceMax ? plainAmount(item.priceMin) : `${plainAmount(item.priceMin)} - ${plainAmount(item.priceMax)}`);
  return (
    <>
    {/* Phone: one line per product, the amount always in view */}
    <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 text-sm sm:hidden">
      {items.map((item) => (
        <li key={item.key} className="flex items-start justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p className="font-medium text-gray-900">{item.name}</p>
            <p className="text-xs text-gray-500">{formatQuantity(item.quantity)} {item.unit} × {price(item)}{item.cost !== null && ` · cost ${plainAmount(item.cost)}`}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-semibold tabular-nums text-gray-900">{plainAmount(item.amount)}</p>
            <p className={`text-xs tabular-nums ${netClass(net(item))}`}>net {netText(net(item))}</p>
          </div>
        </li>
      ))}
      <li className="flex justify-between gap-3 bg-gray-50 px-3 py-2.5 font-bold"><span className="text-gray-700">TOTAL</span><span className="text-right tabular-nums text-gray-900">{peso(total)}<span className={`block text-xs ${netClass(costKnown ? total - totalCost : null)}`}>net {costKnown ? peso(Math.round((total - totalCost) * 100) / 100) : ''}</span></span></li>
    </ul>
    <div className="hidden overflow-x-auto rounded-xl border border-gray-200 sm:block">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-gray-50 text-xs uppercase text-gray-500">
          <tr>
            <th className="px-3 py-2.5 text-left font-medium">Product</th>
            <th className="px-3 py-2.5 text-right font-medium">Quantity</th>
            <th className="px-3 py-2.5 text-right font-medium">Selling Price</th>
            <th className="px-3 py-2.5 text-right font-medium">Total Amount</th>
            <th className="px-3 py-2.5 text-right font-medium">Cost</th>
            <th className="px-3 py-2.5 text-right font-medium">Net Income</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {items.map((item) => (
            <tr key={item.key}>
              <td className="px-3 py-2 font-medium text-gray-900">{item.name}</td>
              <td className="px-3 py-2 text-right tabular-nums text-gray-700">{formatQuantity(item.quantity)} {item.unit}</td>
              <td className="px-3 py-2 text-right tabular-nums text-gray-700">{price(item)}</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums text-gray-900">{plainAmount(item.amount)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-gray-700">{item.cost === null ? '' : plainAmount(item.cost)}</td>
              <td className={`px-3 py-2 text-right font-semibold tabular-nums ${netClass(net(item))}`}>{netText(net(item))}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-gray-200 bg-gray-50">
            <td colSpan={3} className="px-3 py-2.5 text-right text-sm font-bold text-gray-700">TOTAL</td>
            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-gray-900">{peso(total)}</td>
            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-gray-900">{costKnown ? peso(totalCost) : ''}</td>
            <td className={`px-3 py-2.5 text-right font-bold tabular-nums ${netClass(costKnown ? total - totalCost : null)}`}>{costKnown ? peso(Math.round((total - totalCost) * 100) / 100) : ''}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    {!costKnown && <p className="mt-2 text-xs text-gray-500">A blank cost means no cost was recorded: sold before sales kept their cost, and the product has no cost price yet. Set it with Edit in Store Inventory for future sales.</p>}
    </>
  );
}

// The expenses of the period added up by what they were for (the same words in any case), largest first.
// Older sales have their total only; it is shown as "Not itemized".
function expenseItemTotals(sales: KadiwaSale[]): KadiwaSaleExpense[] {
  const totals = new Map<string, KadiwaSaleExpense>();
  const add = (description: string, amount: number) => {
    const key = description.toLowerCase();
    const total = totals.get(key);
    if (total) total.amount = Math.round((total.amount + amount) * 100) / 100;
    else totals.set(key, { description, amount });
  };
  for (const sale of sales) {
    for (const line of sale.expenses) add(line.description, line.amount);
    const rest = Math.round((sale.totalExpenses - sale.expenses.reduce((sum, line) => sum + line.amount, 0)) * 100) / 100;
    if (rest > 0) add('Not itemized', rest);
  }
  return [...totals.values()].filter((line) => line.amount > 0).sort((a, b) => b.amount - a.amount || a.description.localeCompare(b.description));
}

function ExpenseList({ lines }: { lines: KadiwaSaleExpense[] }) {
  const total = Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
  return (
    <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 text-sm">
      {lines.map((line, index) => (
        <li key={`${line.description}-${index}`} className="flex justify-between gap-3 px-3 py-2">
          <span className="min-w-0 text-gray-800">{line.description}</span>
          <span className="shrink-0 tabular-nums text-gray-900">{peso(line.amount)}</span>
        </li>
      ))}
      <li className="flex justify-between gap-3 bg-gray-50 px-3 py-2.5 font-bold"><span className="text-gray-700">TOTAL</span><span className="tabular-nums text-gray-900">{peso(total)}</span></li>
    </ul>
  );
}

function Stat({ label, value, detail, strong }: { label: string; value: string; detail?: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${strong ? 'border-green-200 bg-green-50' : 'border-gray-200 bg-gray-50'}`}>
      <p className={`text-xs ${strong ? 'text-green-800' : 'text-gray-600'}`}>{label}</p>
      <p className={`break-words text-lg font-bold tabular-nums ${strong ? 'text-green-900' : 'text-gray-900'}`}>{value}</p>
      {detail && <p className="text-xs text-gray-500">{detail}</p>}
    </div>
  );
}

// The paper layout: Goods Sold | Unit | Quantity | Price | Total Amount of Goods Sold, and the TOTAL.
function GoodsTable({ lines, total }: { lines: KadiwaSalesLine[]; total: number }) {
  return (
    <>
    {/* Phone: one line per good, the amount always in view */}
    <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 text-sm sm:hidden">
      {lines.map((line) => (
        <li key={`${line.name}|${line.unit ?? ''}`} className="flex items-start justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p className="font-medium text-gray-900">{line.name}</p>
            {(line.quantity !== null || line.price !== null) && (
              <p className="text-xs text-gray-500">{[line.quantity !== null ? `${formatQuantity(line.quantity)} ${line.unit ?? ''}`.trim() : line.unit, line.price !== null ? `× ${formatPrice(line)}` : ''].filter(Boolean).join(' ')}</p>
            )}
          </div>
          <p className="shrink-0 font-semibold tabular-nums text-gray-900">{plainAmount(line.amount)}</p>
        </li>
      ))}
      <li className="flex justify-between gap-3 bg-gray-50 px-3 py-2.5 font-bold"><span className="text-gray-700">TOTAL</span><span className="tabular-nums text-gray-900">{peso(total)}</span></li>
    </ul>
    <div className="hidden overflow-x-auto rounded-xl border border-gray-200 sm:block">
      <table className="w-full min-w-[520px] text-sm">
        <thead className="bg-gray-50 text-xs uppercase text-gray-500">
          <tr>
            <th className="px-3 py-2.5 text-left font-medium">Goods Sold</th>
            <th className="px-3 py-2.5 text-left font-medium">Unit</th>
            <th className="px-3 py-2.5 text-right font-medium">Quantity</th>
            <th className="px-3 py-2.5 text-right font-medium">Price</th>
            <th className="px-3 py-2.5 text-right font-medium">Total Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {lines.map((line) => (
            <tr key={`${line.name}|${line.unit ?? ''}`}>
              <td className="px-3 py-2 font-medium text-gray-900">{line.name}</td>
              <td className="px-3 py-2 text-gray-600">{line.unit ?? ''}</td>
              <td className="px-3 py-2 text-right tabular-nums text-gray-700">{formatQuantity(line.quantity)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-gray-700">{formatPrice(line)}</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums text-gray-900">{plainAmount(line.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-gray-200 bg-gray-50">
            <td colSpan={4} className="px-3 py-2.5 text-right text-sm font-bold text-gray-700">TOTAL</td>
            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-gray-900">{peso(total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    </>
  );
}

// One sale as its daily form: the date, the seller and every good sold.
// actions: the review buttons, for a vendor's sale waiting for review.
// parts: the sales a vendor sent that day when `sale` is their report of all of them.
export function SaleSheetModal({ sale, onClose, actions, parts }: { sale: KadiwaSale; onClose: () => void; actions?: ReactNode; parts?: KadiwaSale[] }) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const gross = saleGross(sale);

  return (
    <div className="acf-modal fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-2 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="sale-sheet-title">
      <div className="flex max-h-[95vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-green-600">Kadiwa ng Pangulo · {sale.id}</p>
            <h2 id="sale-sheet-title" className="text-lg font-bold text-gray-900">Date: {formDate(sale.saleDate)}</h2>
            <p className="text-sm text-gray-600">{sale.byVendor ? 'Vendor' : 'Recorded by'}: <span className="font-semibold text-gray-900">{sale.seller}</span></p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close sale"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {parts && parts.length > 1 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
              <h3 className="text-sm font-semibold text-gray-900">Sent in {parts.length} parts</h3>
              <ul className="mt-1 divide-y divide-amber-100 text-sm">
                {parts.map((part) => (
                  <li key={part.id} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                    <span className="text-gray-700">{part.id} · {formatTime(part.date)}</span>
                    <span className="tabular-nums text-gray-600">Sold {peso(saleGross(part))} · Expenses {peso(part.totalExpenses)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <GoodsTable lines={sale.lines} total={gross} />
          {sale.items.length > 0 && (
            <div className="rounded-xl border border-gray-200 p-3">
              <h3 className="text-sm font-semibold text-gray-900">Store items in GROCERIES</h3>
              <ul className="mt-2 divide-y divide-gray-100 text-sm">
                {sale.items.map((item, index) => (
                  <li key={`${item.inventoryId}-${index}`} className="flex justify-between gap-3 py-1.5">
                    <span className="text-gray-700">{item.name} · {formatQuantity(item.quantity)} {item.unit} × {peso(item.unitPrice)}{item.unitCost !== null && <span className="block text-xs text-gray-500">cost {peso(item.unitCost)} each = {peso(item.lineCost ?? 0)}</span>}</span>
                    <span className="text-right font-medium tabular-nums text-gray-900">{peso(item.lineTotal)}{item.lineCost !== null && <span className={`block text-xs ${item.lineTotal - item.lineCost < 0 ? 'text-red-700' : 'text-green-700'}`}>net {peso(Math.round((item.lineTotal - item.lineCost) * 100) / 100)}</span>}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {sale.memberPurchases.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-gray-900">Member purchases <span className="font-normal text-gray-500">(Kadiwa points)</span></h3>
              <MemberPurchaseList purchases={sale.memberPurchases} />
            </div>
          )}
          {(sale.expenses.length > 0 || sale.totalExpenses > 0) && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-gray-900">Expenses</h3>
              {sale.expenses.length > 0
                ? <ExpenseList lines={sale.expenses} />
                : <p className="rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-600">{peso(sale.totalExpenses)}, not itemized (saved before expenses were listed).</p>}
            </div>
          )}
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div className="rounded-xl bg-gray-50 p-3"><dt className="text-gray-600">Total sold</dt><dd className="font-bold tabular-nums text-gray-900">{peso(gross)}</dd></div>
            <div className="rounded-xl bg-gray-50 p-3"><dt className="text-gray-600">Cost of store items</dt><dd className="font-bold tabular-nums text-gray-900">{peso(sale.costOfGoods)}</dd></div>
            <div className="rounded-xl bg-gray-50 p-3"><dt className="text-gray-600">Expenses</dt><dd className="font-bold tabular-nums text-gray-900">{peso(sale.totalExpenses)}</dd></div>
            <div className={`rounded-xl p-3 ${sale.netSales < 0 ? 'bg-red-50' : 'bg-green-50'}`}><dt className={sale.netSales < 0 ? 'text-red-800' : 'text-green-800'}>Net income</dt><dd className={`font-bold tabular-nums ${sale.netSales < 0 ? 'text-red-900' : 'text-green-900'}`}>{peso(sale.netSales)}</dd></div>
          </dl>
          <p className="text-xs text-gray-500">
            {sale.byVendor ? 'Sent' : 'Saved'} {formatDate(sale.date)}.
            {sale.status === 'pending' && ' Waiting for an administrator to confirm it; it is not counted yet.'}
            {sale.status !== 'pending' && sale.reviewedBy && ` ${sale.status === 'rejected' ? 'Rejected' : 'Confirmed'} by ${sale.reviewedBy}${sale.reviewedAt ? ` on ${formatDate(sale.reviewedAt)}` : ''}.`}
          </p>
          {sale.reviewNotes && <p className={`rounded-xl px-3 py-2 text-sm ${sale.status === 'rejected' ? 'bg-red-50 text-red-800' : 'bg-gray-50 text-gray-700'}`}>{sale.status === 'rejected' ? 'Reason: ' : 'Note: '}{sale.reviewNotes}</p>}
        </div>
        {actions && <div className="border-t border-gray-200 px-4 py-3 sm:px-6">{actions}</div>}
      </div>
    </div>
  );
}
