import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Coins, Hourglass, Package, Pencil, Plus, Search, Trash2, Wheat } from 'lucide-react';
import { toast } from 'sonner';
import { Pagination, SectionCard, StatCard } from '../../../app/components/common/UiKit';
import { usePagination } from '../../../app/components/common/usePagination';
import { CROPS, CROP_GOODS, CROP_LABELS, createBagSale, deleteBagSale, fetchBagSales, updateBagSale, type BagSale, type BagStock, type Crop } from '../../../app/services/machineryApi';
import { errorMessage } from '../../../lib/api';
import { useLiveRefresh } from '../../../lib/liveUpdates';
import { dateOnlyToday, formatDate } from '../../../utils/dateTime';
import { getOperationYear } from '../../../lib/operationYear';
import { confirmAction } from '../../../app/components/common/ConfirmDialog';
import { Modal, bags, inputClass, labelClass, peso, primaryButton, secondaryButton, yearOptions } from './shared';

const selectClass = 'h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm';

type Data = Awaited<ReturnType<typeof fetchBagSales>>;

const kilos = (value: number) => `${value.toLocaleString('en-PH', { maximumFractionDigits: 2 })} kg`;

function BagSaleModal({ sale, crop, stock, onClose, onSaved }: {
  sale: BagSale | null;
  /** The crop of a new sale: the one shown in the panel. */
  crop: Crop;
  stock: Record<Crop, BagStock>;
  onClose: () => void;
  onSaved: () => void;
}) {
  // The office types the kilograms and the price the buyer paid; nothing is worked out.
  const [form, setForm] = useState({
    crop: sale?.crop ?? crop,
    saleDate: sale?.saleDate ?? dateOnlyToday(),
    bags: sale ? String(sale.bags) : '',
    kilograms: sale?.kilograms != null ? String(sale.kilograms) : '',
    amount: sale ? sale.amount.toFixed(2) : '',
    buyer: sale?.buyer ?? '',
    notes: sale?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const set = (field: keyof typeof form, value: string) => setForm((current) => ({ ...current, [field]: value }));
  // Bags of the chosen crop that can go in this sale: on hand, plus this sale's own bags when editing it.
  const available = Math.round((stock[form.crop].onHand + (sale && sale.crop === form.crop ? sale.bags : 0)) * 100) / 100;
  const goods = CROP_GOODS[form.crop];
  const tooMany = Number(form.bags) > available;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!(Number(form.bags) > 0)) { toast.error('Enter the number of bags sold.'); return; }
    if (tooMany) { toast.error(`Only ${bags(available)} of ${goods} on hand.`); return; }
    if (!(Number(form.kilograms) > 0)) { toast.error('Enter how many kilograms were sold.'); return; }
    if (!(Number(form.amount) > 0)) { toast.error('Enter the price of the sale.'); return; }
    setSaving(true);
    try {
      const payload = { ...form, bags: form.bags.trim(), kilograms: form.kilograms.trim(), amount: form.amount.trim(), buyer: form.buyer.trim(), notes: form.notes.trim() };
      const saved = sale ? await updateBagSale(sale.id, payload) : await createBagSale(payload);
      toast.success(sale ? 'Sale updated' : 'Sale recorded', { description: `${bags(saved.bags)} of ${CROP_GOODS[saved.crop]}${saved.kilograms != null ? `, ${kilos(saved.kilograms)}` : ''}: ${peso(saved.amount)}` });
      onSaved();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to save the sale.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={sale ? 'Edit Bag Sale' : 'Record Bag Sale'} description="Bags of palay or corn from the hunos of harvests, sold by the cooperative at the price of the day." onClose={onClose}
      footer={<><button type="button" onClick={onClose} className={secondaryButton}>Cancel</button><button type="submit" form="bag-sale-form" disabled={saving || available <= 0} className={primaryButton}>{saving ? 'Saving…' : 'Save sale'}</button></>}>
      <form id="bag-sale-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2 inline-flex w-fit rounded-xl border border-gray-300 p-1" role="radiogroup" aria-label="Crop sold">
          {CROPS.map((option) => (
            <button key={option} type="button" role="radio" aria-checked={form.crop === option} onClick={() => set('crop', option)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${form.crop === option ? 'bg-green-600 text-white' : 'text-gray-700 hover:bg-gray-100'}`}>
              {option === 'rice' ? 'Palay (rice)' : CROP_LABELS[option]}
            </button>
          ))}
        </div>
        <p className={`sm:col-span-2 rounded-xl p-3 text-sm ${available > 0 ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-900'}`}>
          {available > 0 ? <><strong>{bags(available)}</strong> of {goods} on hand{sale && sale.crop === form.crop ? ', counting this sale' : ''}.</> : `No bags of ${goods} on hand. Bags come in with the hunos of each ${CROP_LABELS[form.crop].toLowerCase()} harvest recorded under Services.`}
        </p>
        <label className={labelClass}>Bags sold
          <input required inputMode="decimal" value={form.bags} onChange={(event) => set('bags', event.target.value)} className={inputClass} placeholder="e.g. 10" aria-invalid={tooMany} />
          {tooMany && <span className="mt-1 block text-xs text-red-700">More than the {bags(available)} on hand.</span>}
        </label>
        <label className={labelClass}>Kilograms
          <input required inputMode="decimal" value={form.kilograms} onChange={(event) => set('kilograms', event.target.value)} className={inputClass} placeholder="e.g. 500" />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>Price (₱)
          <input required inputMode="decimal" value={form.amount} onChange={(event) => set('amount', event.target.value)} className={inputClass} placeholder="0.00" />
          <span className="mt-1 block text-xs text-gray-500">The total the buyer paid for this sale.</span>
        </label>
        <label className={labelClass}>Sale date
          <input required type="date" max={dateOnlyToday()} value={form.saleDate} onChange={(event) => set('saleDate', event.target.value)} className={inputClass} />
        </label>
        <label className={labelClass}>Buyer <span className="font-normal text-gray-500">(optional)</span>
          <input value={form.buyer} onChange={(event) => set('buyer', event.target.value)} maxLength={200} className={inputClass} placeholder="e.g. rice mill or trader" />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>Notes <span className="font-normal text-gray-500">(optional)</span>
          <input value={form.notes} onChange={(event) => set('notes', event.target.value)} maxLength={1000} className={inputClass} placeholder={form.crop === 'corn' ? 'e.g. OR number, dried or shelled corn' : 'e.g. OR number, fresh or dry palay'} />
        </label>
      </form>
    </Modal>
  );
}

export function BagSalesPanel() {
  const currentYear = Number(dateOnlyToday().slice(0, 4));
  const [filters, setFilters] = useState({ year: String(getOperationYear()), search: '', crop: 'rice' as Crop });
  const [data, setData] = useState<Data | null>(null);
  const [editing, setEditing] = useState<BagSale | null | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      setData(await fetchBagSales({ year: filters.year, search: filters.search.trim(), crop: filters.crop }));
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to load bag sales.'));
    }
  }, [filters]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, filters.search ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [load, filters.search]);
  // Bags come in with the hunos of each harvest and go out with sales.
  useLiveRefresh(['machinery_bag_sales', 'machinery_services', 'machinery_service_payments'], () => { void load(); });

  const sales = data?.sales ?? [];
  const pages = usePagination(sales, { pageSize: 25 });
  const setFilter = (field: keyof typeof filters, value: string) => setFilters((current) => ({ ...current, [field]: value }));
  const goods = CROP_GOODS[filters.crop];

  const remove = async (sale: BagSale) => {
    if (!(await confirmAction(`Delete the sale of ${bags(sale.bags)} of ${CROP_GOODS[sale.crop]} (${peso(sale.amount)}) of ${formatDate(sale.saleDate)}? The bags go back on hand.`, { confirmLabel: 'Delete', danger: true }))) return;
    try {
      await deleteBagSale(sale.id);
      toast.success('Sale deleted');
      void load();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to delete the sale.'));
    }
  };

  // Each crop is its own stock; the panel shows one at a time.
  const stock = data?.stock[filters.crop];
  const actionsOf = (sale: BagSale) => (
    <>
      <button type="button" onClick={() => setEditing(sale)} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800" aria-label={`Edit sale of ${formatDate(sale.saleDate)}`}><Pencil className="h-4 w-4" /></button>
      <button type="button" onClick={() => void remove(sale)} className="rounded-lg p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-700" aria-label={`Delete sale of ${formatDate(sale.saleDate)}`}><Trash2 className="h-4 w-4" /></button>
    </>
  );

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-xl border border-gray-300 bg-white p-1" role="tablist" aria-label="Crop">
        {CROPS.map((crop) => (
          <button key={crop} type="button" role="tab" aria-selected={filters.crop === crop} onClick={() => setFilter('crop', crop)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${filters.crop === crop ? 'bg-green-600 text-white' : 'text-gray-700 hover:bg-gray-100'}`}>
            {crop === 'rice' ? 'Palay (rice)' : CROP_LABELS[crop]}
            {data && <span className={`ml-2 text-xs font-normal ${filters.crop === crop ? 'text-green-100' : 'text-gray-500'}`}>{bags(data.stock[crop].onHand)}</span>}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <StatCard label={`Bags of ${goods} on hand`} value={stock ? bags(stock.onHand) : '—'} icon={Package} tone="dark" loading={!data} detail="Received less sold" />
        <StatCard label="Received as hunos" value={stock ? bags(stock.received) : '—'} icon={Wheat} loading={!data} detail={`The hunos of each ${CROP_LABELS[filters.crop].toLowerCase()} harvest`} />
        <StatCard label="Sold" value={stock ? bags(stock.sold) : '—'} icon={Coins} tone="soft" loading={!data} detail="All sales" />
        <StatCard label="Still to collect" value={stock ? bags(stock.toCollect) : '—'} icon={Hourglass} tone="warning" loading={!data} detail="Older harvests with a peso fee not yet paid" />
      </div>
      {stock && stock.onHand < 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          More bags of {goods} are sold than received. A harvest's hunos was probably lowered, its crop changed or the harvest deleted after its bags were sold; check the harvests under Services or the sales below.
        </p>
      )}

      <SectionCard
        title={filters.crop === 'rice' ? 'Bag sales: palay' : 'Bag sales: corn'}
        description={`${filters.crop === 'rice' ? 'Palay' : 'Corn'} the cooperative received as hunos and sold, with the kilograms and the price of each sale.`}
        actions={<button type="button" onClick={() => setEditing(null)} className={primaryButton}><Plus className="h-4 w-4" />Record Sale</button>}
        bodyClassName="p-0"
      >
        <div className="grid grid-cols-2 gap-3 border-b border-gray-100 p-4 md:grid-cols-4">
          <select aria-label="Year" value={filters.year} onChange={(event) => setFilter('year', event.target.value)} className={selectClass}>
            <option value="">All years</option>
            {yearOptions(currentYear).map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
          <label className="relative md:col-span-3"><span className="sr-only">Search buyer</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input value={filters.search} onChange={(event) => setFilter('search', event.target.value)} placeholder="Search buyer" className={`${selectClass} pl-9`} />
          </label>
        </div>

        {data && (
          <dl className="grid grid-cols-2 gap-px bg-gray-100 text-center sm:grid-cols-4">
            {[
              ['Sales', String(data.totals.count)],
              ['Bags sold', bags(data.totals.bags)],
              ['Kilograms', kilos(data.totals.kilograms)],
              ['Amount', peso(data.totals.amount)],
            ].map(([label, value]) => (
              <div key={label} className="bg-white px-3 py-3"><dt className="text-xs text-gray-500">{label}</dt><dd className={`font-bold tabular-nums ${label === 'Amount' ? 'text-green-800' : 'text-gray-900'}`}>{value}</dd></div>
            ))}
          </dl>
        )}

        {/* Phones: one card per sale instead of a wide table. */}
        <ul className="divide-y divide-gray-100 md:hidden">
          {pages.pageItems.map((sale) => (
            <li key={sale.id} className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">{formatDate(sale.saleDate, true)}</p>
                  <p className="truncate text-sm text-gray-600">{sale.buyer || 'Buyer not given'}</p>
                </div>
                <p className="shrink-0 text-right font-semibold tabular-nums text-gray-900">{peso(sale.amount)}</p>
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm tabular-nums text-gray-700">{bags(sale.bags)} · {sale.kilograms != null ? kilos(sale.kilograms) : 'kilograms not recorded'}</p>
                <div className="flex items-center gap-1">{actionsOf(sale)}</div>
              </div>
              {sale.notes && <p className="text-xs text-gray-500">{sale.notes}</p>}
            </li>
          ))}
          {data && sales.length === 0 && <li className="px-4 py-10 text-center text-sm text-gray-500">No sales of {goods} match these filters.</li>}
          {!data && <li className="px-4 py-10 text-center text-sm text-gray-500">Loading bag sales…</li>}
        </ul>

        <div className="relative hidden overflow-x-auto md:block">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-600">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Buyer</th>
                <th className="px-4 py-3 text-right">Bags</th>
                <th className="px-4 py-3 text-right">Kilograms</th>
                <th className="px-4 py-3 text-right">Price</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pages.pageItems.map((sale) => (
                <tr key={sale.id} className="align-top hover:bg-gray-50">
                  <td className="whitespace-nowrap px-4 py-3 text-gray-700">{formatDate(sale.saleDate, true)}</td>
                  <td className="px-4 py-3 text-gray-700">{sale.buyer || <span className="text-gray-400">Not given</span>}{sale.notes && <span className="block text-xs text-gray-500">{sale.notes}</span>}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-gray-700">{bags(sale.bags)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-gray-700">{sale.kilograms != null ? kilos(sale.kilograms) : <span className="text-gray-400">—</span>}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-gray-900">{peso(sale.amount)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right"><div className="inline-flex gap-1">{actionsOf(sale)}</div></td>
                </tr>
              ))}
              {data && sales.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-500">No sales of {goods} match these filters.</td></tr>}
              {!data && <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-500">Loading bag sales…</td></tr>}
            </tbody>
          </table>
        </div>
        {sales.length > 0 && <Pagination page={pages.page} totalPages={pages.totalPages} total={pages.total} pageSize={pages.pageSize} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} label="sales" />}
      </SectionCard>

      {editing !== undefined && data && (
        <BagSaleModal sale={editing} crop={filters.crop} stock={data.stock}
          onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void load(); }} />
      )}
    </div>
  );
}
