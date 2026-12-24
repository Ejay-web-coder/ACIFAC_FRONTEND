import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CalendarX, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { Machinery } from '../../../app/services/authApi';
import {
  CONDITION_LABELS, CROPS, CROP_LABELS, SEASON_LABELS, UNIT_LABELS, createRate, deleteRate, fetchRates, isBagUnit, rateLabel, updateMachine, updateRate,
  type Crop, type MachineCondition, type PricingMode, type ServiceRate, type ServiceUnit,
} from '../../../app/services/machineryApi';
import { errorMessage } from '../../../lib/api';
import { formatDate } from '../../../utils/dateTime';
import { CropBadge, Modal, inputClass, labelClass, primaryButton, secondaryButton } from './shared';
import { confirmAction } from '../../../app/components/common/ConfirmDialog';

export function MachineSettingsModal({ machine, machinery, onClose, onChanged }: { machine: Machinery; machinery: Machinery[]; onClose: () => void; onChanged: () => void }) {
  const [details, setDetails] = useState({
    name: machine.name,
    type: machine.type,
    dailyFee: machine.dailyFee ? machine.dailyFee.toFixed(2) : '',
    deliveryDate: machine.deliveryDate ?? '',
    condition: (machine.condition ?? '') as MachineCondition | '',
    pricingMode: (machine.pricingMode ?? 'per_day') as PricingMode,
    parentMachineryId: machine.parentMachineryId ?? '',
    purchaseCost: machine.purchaseCost === null || machine.purchaseCost === undefined ? '' : machine.purchaseCost.toFixed(2),
    lastMaintenance: machine.lastMaintenance ?? '',
    nextMaintenance: machine.nextMaintenance ?? '',
  });
  const [rates, setRates] = useState<ServiceRate[]>([]);
  // season '' = all year; harvesting has a dry-season and a wet-season rate (Combined Harvester Policy),
  // for rice and for corn, each crop with its own rates.
  const [rateForm, setRateForm] = useState({ serviceType: '', unit: 'per_ha' as ServiceUnit, season: '' as '' | 'dry' | 'wet', crop: 'rice' as Crop, memberRate: '', nonMemberRate: '', effectiveFrom: '', effectiveTo: '' });
  const [busy, setBusy] = useState(false);
  const implementsList = machinery.filter((row) => row.parentMachineryId === machine.id);
  // Only main machines can take implements, and a machine with implements stays a main machine.
  const parents = machinery.filter((row) => row.id !== machine.id && !row.parentMachineryId);

  const loadRates = useCallback(() => {
    fetchRates(machine.id).then(setRates).catch((error) => toast.error(errorMessage(error, 'Unable to load rates.')));
  }, [machine.id]);
  useEffect(loadRates, [loadRates]);

  const saveDetails = async (event: FormEvent) => {
    event.preventDefault();
    const fee = details.dailyFee.trim();
    if (!details.name.trim() || !details.type.trim()) { toast.error('Name and type are required.'); return; }
    if (details.pricingMode === 'per_day' ? !(/^\d+(\.\d{1,2})?$/.test(fee) && Number(fee) > 0) : (fee !== '' && !/^\d+(\.\d{1,2})?$/.test(fee))) {
      toast.error(details.pricingMode === 'per_day' ? 'Enter the rental fee per day.' : 'Enter a valid daily fee or leave it blank.');
      return;
    }
    const cost = details.purchaseCost.trim().replace(/,/g, '');
    if (cost && !/^\d+(\.\d{1,2})?$/.test(cost)) { toast.error('Enter a valid purchase cost, 0 for a grant, or leave it blank.'); return; }
    setBusy(true);
    try {
      await updateMachine(machine.id, {
        name: details.name.trim(),
        type: details.type.trim(),
        dailyFee: fee || '0',
        deliveryDate: details.deliveryDate || null,
        condition: details.condition || null,
        pricingMode: details.pricingMode,
        parentMachineryId: details.parentMachineryId || null,
        purchaseCost: cost || null,
        lastMaintenance: details.lastMaintenance || null,
        nextMaintenance: details.nextMaintenance || null,
      });
      toast.success(`${machine.name} updated`);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to update the machine.'));
    } finally {
      setBusy(false);
    }
  };

  const addRate = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await createRate(machine.id, { ...rateForm, serviceType: rateForm.serviceType.trim(), season: rateForm.season || null, crop: isBagUnit(rateForm.unit) ? rateForm.crop : null, nonMemberRate: rateForm.nonMemberRate || rateForm.memberRate, effectiveTo: rateForm.effectiveTo || null });
      toast.success('Rate added', { description: `An open rate for the same service${isBagUnit(rateForm.unit) ? ` and crop (${CROP_LABELS[rateForm.crop].toLowerCase()})` : ''} now ends the day before.` });
      setRateForm((current) => ({ ...current, memberRate: '', nonMemberRate: '', effectiveFrom: '', effectiveTo: '' }));
      loadRates();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to add the rate.'));
    } finally {
      setBusy(false);
    }
  };

  const rateName = (rate: ServiceRate) => `${rate.serviceType}${rate.crop ? ` (${CROP_LABELS[rate.crop].toLowerCase()})` : ''}`;

  const endRate = async (rate: ServiceRate) => {
    const effectiveTo = window.prompt(`Last day the ${rateName(rate)} rate applies (YYYY-MM-DD):`, rate.effectiveTo ?? '');
    if (effectiveTo === null) return;
    try {
      await updateRate(rate.id, { effectiveTo: effectiveTo.trim() || null });
      toast.success(effectiveTo.trim() ? 'Rate end date set' : 'Rate is open-ended again');
      loadRates();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to update the rate.'));
    }
  };

  const removeRate = async (rate: ServiceRate) => {
    if (!(await confirmAction(`Delete the ${rateName(rate)} rate from ${formatDate(rate.effectiveFrom)}?`, { confirmLabel: 'Delete', danger: true }))) return;
    try {
      await deleteRate(rate.id);
      toast.success('Rate deleted');
      loadRates();
    } catch (error) {
      toast.error(errorMessage(error, 'Unable to delete the rate.'));
    }
  };

  const serviceTypes = [...new Set(rates.map((rate) => rate.serviceType))];

  return (
    <Modal title={`${machine.name} · ${machine.id}`} description="Details for the PhilMech report and the rates charged per service." onClose={onClose} wide
      footer={<button type="button" onClick={onClose} className={secondaryButton}>Close</button>}>
      <form onSubmit={saveDetails} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className={`${labelClass} lg:col-span-2`}>Name
          <input value={details.name} onChange={(event) => setDetails({ ...details, name: event.target.value })} className={inputClass} />
        </label>
        <label className={labelClass}>Type
          <input value={details.type} onChange={(event) => setDetails({ ...details, type: event.target.value })} className={inputClass} />
        </label>
        <label className={labelClass}>Rental fee per day
          <input inputMode="decimal" value={details.dailyFee} onChange={(event) => setDetails({ ...details, dailyFee: event.target.value })} className={inputClass} placeholder={details.pricingMode === 'per_day' ? '0.00' : 'Optional'} />
        </label>
        <label className={labelClass}>Date of delivery
          <input type="date" value={details.deliveryDate} onChange={(event) => setDetails({ ...details, deliveryDate: event.target.value })} className={inputClass} />
        </label>
        <label className={labelClass}>Condition
          <select value={details.condition} onChange={(event) => setDetails({ ...details, condition: event.target.value as MachineCondition | '' })} className={inputClass}>
            <option value="">Not set</option>
            {(Object.keys(CONDITION_LABELS) as MachineCondition[]).map((condition) => <option key={condition} value={condition}>{CONDITION_LABELS[condition]}</option>)}
          </select>
        </label>
        <label className={labelClass}>Pricing
          <select value={details.pricingMode} onChange={(event) => setDetails({ ...details, pricingMode: event.target.value as PricingMode })} className={inputClass}>
            <option value="per_day">Per day (member bookings)</option>
            <option value="per_service">Per service (per ha / per 100 bags)</option>
          </select>
        </label>
        <label className={labelClass}>Attached to
          <select value={details.parentMachineryId} onChange={(event) => setDetails({ ...details, parentMachineryId: event.target.value })} className={inputClass} disabled={implementsList.length > 0}>
            <option value="">Not attached (main machine)</option>
            {parents.map((row) => <option key={row.id} value={row.id}>{row.name} ({row.id})</option>)}
          </select>
        </label>
        <label className={labelClass}>Purchase cost
          <input inputMode="decimal" value={details.purchaseCost} onChange={(event) => setDetails({ ...details, purchaseCost: event.target.value })} className={inputClass} placeholder="Optional; 0 = grant" />
        </label>
        <label className={labelClass}>Last maintenance
          <input type="date" value={details.lastMaintenance} onChange={(event) => setDetails({ ...details, lastMaintenance: event.target.value })} className={inputClass} />
        </label>
        <label className={labelClass}>Next maintenance
          <input type="date" value={details.nextMaintenance} onChange={(event) => setDetails({ ...details, nextMaintenance: event.target.value })} className={inputClass} />
        </label>
        <p className="self-end pb-2 text-xs text-gray-500">The purchase cost and maintenance dates feed the ROI and maintenance alerts in Analytics.</p>
        <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2 lg:col-span-4">
          <p className="text-xs text-gray-500">
            {implementsList.length > 0 ? `Implements attached: ${implementsList.map((row) => row.name).join(', ')}.` : 'Implements such as a Rotavator are attached to the tractor that pulls them.'}
            {details.pricingMode === 'per_service' && ' Per-service machines are not offered in member rental booking.'}
          </p>
          <button type="submit" disabled={busy} className={primaryButton}>Save details</button>
        </div>
      </form>

      <h3 className="mt-6 text-sm font-semibold text-gray-900">Service rates</h3>
      <p className="text-xs text-gray-500">Fees use the rate valid on the service date. Recorded services keep the rate they were charged.</p>
      <div className="relative mt-2 overflow-x-auto rounded-xl border border-gray-200">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-600">
            <tr><th className="px-3 py-2">Service</th><th className="px-3 py-2">Member</th><th className="px-3 py-2">Non-member</th><th className="px-3 py-2">Valid</th><th className="px-3 py-2 text-right">Used</th><th className="px-3 py-2"><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rates.map((rate) => (
              <tr key={rate.id}>
                <td className="px-3 py-2 font-medium text-gray-900">{rate.serviceType}
                  <CropBadge crop={rate.crop} className="ml-1.5" />
                  {rate.season && <span className="block text-xs font-normal text-gray-500">{SEASON_LABELS[rate.season]}</span>}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{rateLabel(rate.unit, rate.memberRate)}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{rateLabel(rate.unit, rate.nonMemberRate)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-gray-600">{formatDate(rate.effectiveFrom, true)} - {rate.effectiveTo ? formatDate(rate.effectiveTo, true) : 'onwards'}</td>
                <td className="px-3 py-2 text-right tabular-nums text-gray-600">{rate.servicesUsingRate}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <button type="button" onClick={() => void endRate(rate)} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800" aria-label={`Set end date of ${rateName(rate)} rate`} title="Set end date"><CalendarX className="h-4 w-4" /></button>
                  {rate.servicesUsingRate === 0 && <button type="button" onClick={() => void removeRate(rate)} className="rounded-lg p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-700" aria-label={`Delete ${rateName(rate)} rate`}><Trash2 className="h-4 w-4" /></button>}
                </td>
              </tr>
            ))}
            {rates.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-500">No rates yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <form onSubmit={addRate} className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-dashed border-gray-300 p-3 lg:grid-cols-8">
        <p className="col-span-2 text-sm font-semibold text-gray-900 lg:col-span-8">Add a rate</p>
        <label className={`${labelClass} col-span-2 lg:col-span-2`}>Service type
          <input required list="machine-service-types" value={rateForm.serviceType} onChange={(event) => {
            const existing = rates.find((rate) => rate.serviceType.toLowerCase() === event.target.value.trim().toLowerCase() && (rate.season ?? '') === rateForm.season);
            setRateForm({ ...rateForm, serviceType: event.target.value, unit: existing?.unit ?? rateForm.unit });
          }} className={inputClass} placeholder="e.g. Rotavator" />
          <datalist id="machine-service-types">{serviceTypes.map((type) => <option key={type} value={type} />)}</datalist>
        </label>
        <label className={labelClass}>Season
          <select value={rateForm.season} onChange={(event) => {
            const season = event.target.value as '' | 'dry' | 'wet';
            const existing = rates.find((rate) => rate.serviceType.toLowerCase() === rateForm.serviceType.trim().toLowerCase() && (rate.season ?? '') === season);
            setRateForm({ ...rateForm, season, unit: existing?.unit ?? (season === 'wet' ? 'bags_per_ha' : season === 'dry' ? 'per_100_bags' : rateForm.unit) });
          }} className={inputClass}>
            <option value="">All year</option>
            <option value="dry">{SEASON_LABELS.dry}</option>
            <option value="wet">{SEASON_LABELS.wet}</option>
          </select>
        </label>
        <label className={labelClass}>Unit
          <select value={rateForm.unit} onChange={(event) => setRateForm({ ...rateForm, unit: event.target.value as ServiceUnit })} className={inputClass}>
            {(Object.keys(UNIT_LABELS) as ServiceUnit[]).map((unit) => <option key={unit} value={unit}>{UNIT_LABELS[unit]}</option>)}
          </select>
        </label>
        {isBagUnit(rateForm.unit) && (
          <label className={labelClass}>Crop
            <select value={rateForm.crop} onChange={(event) => setRateForm({ ...rateForm, crop: event.target.value as Crop })} className={inputClass}>
              {CROPS.map((crop) => <option key={crop} value={crop}>{CROP_LABELS[crop]}</option>)}
            </select>
          </label>
        )}
        <label className={labelClass}>Member rate
          <input required inputMode="decimal" value={rateForm.memberRate} onChange={(event) => setRateForm({ ...rateForm, memberRate: event.target.value })} className={inputClass} placeholder={rateForm.unit === 'per_100_bags' || rateForm.unit === 'bags_per_ha' ? 'bags' : '₱'} />
        </label>
        <label className={labelClass}>Non-member
          <input inputMode="decimal" value={rateForm.nonMemberRate} onChange={(event) => setRateForm({ ...rateForm, nonMemberRate: event.target.value })} className={inputClass} placeholder="same as member" />
        </label>
        <label className={labelClass}>From
          <input required type="date" value={rateForm.effectiveFrom} onChange={(event) => setRateForm({ ...rateForm, effectiveFrom: event.target.value })} className={inputClass} />
        </label>
        <label className={labelClass}>To (optional)
          <input type="date" min={rateForm.effectiveFrom || undefined} value={rateForm.effectiveTo} onChange={(event) => setRateForm({ ...rateForm, effectiveTo: event.target.value })} className={inputClass} />
        </label>
        <p className={`col-span-2 text-xs text-gray-500 ${isBagUnit(rateForm.unit) ? 'lg:col-span-5' : 'lg:col-span-6'}`}>A new rate ends the open rate of the same service and season the day before it starts. Harvesting: dry season in bags per 100 harvested, wet season in bags per hectare; rice and corn each have their own rates.</p>
        <div className="col-span-2 flex justify-end"><button type="submit" disabled={busy} className={primaryButton}>Add rate</button></div>
      </form>
    </Modal>
  );
}
