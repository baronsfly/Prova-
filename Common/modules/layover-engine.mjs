/**
 * Layover LEGO facade — one write path, one calc engine, one final quantity value.
 * Screens are read-only consumers; Payroll supplies money via stub/adapter.
 */

import {normalizeLayoverSettings, layoverFormVisibility, applyLayoverSettingsToPayrollConfig} from './layover-settings.mjs';
import {computeLayoverQuantities, formatPayableText, formatDurationText} from './layover-quantities.mjs';
import {
  isHistoricalLayover,
  toPayrollLayoverInput,
  toPersistedTripRecord,
  fromCoreIncludedActivities
} from './layover-contracts.mjs';
import {normalizeStoredTrip, projectPayrollLayoverAmount} from './universal-payroll.mjs';
import {
  resolveLayoverDisplay,
  mainLayoverCard,
  detailsLayoverView,
  includedEntriesView,
  pdfLayoverRows,
  addLayoverProjectionView
} from './layover-views.mjs';

export {
  normalizeLayoverSettings,
  layoverFormVisibility,
  applyLayoverSettingsToPayrollConfig,
  computeLayoverQuantities,
  formatPayableText,
  formatDurationText,
  isHistoricalLayover,
  toPayrollLayoverInput,
  toPersistedTripRecord,
  resolveLayoverDisplay,
  mainLayoverCard,
  detailsLayoverView,
  includedEntriesView,
  pdfLayoverRows
};

export function stubPayrollLayoverAmount(payrollInput, settings){
  const cfg=normalizeLayoverSettings(settings, {currency: settings?.currency});
  return projectPayrollLayoverAmount({
    config: {currency: cfg.currency, layover: applyLayoverSettingsToPayrollConfig({currency: cfg.currency}, cfg).layover},
    input: payrollInput
  });
}

/**
 * Wire-time factory used by the app shell.
 * helpers provide Core clocks; settings/currency/readTrips come from DB.
 */
export function createLayoverEngine({
  settings,
  currency,
  readTrips,
  listIncludedActivities,
  entryStartMs,
  entryEndMs,
  blockStartMs,
  blockEndMs,
  dutyStartMs,
  dutyEndMs,
  creditMinutes,
  isFlight,
  stamp
} = {}){
  const helpers = {
    entryStartMs,
    entryEndMs,
    blockStartMs,
    blockEndMs,
    dutyStartMs,
    dutyEndMs,
    creditMinutes,
    isFlight
  };

  function currentSettings(){
    return normalizeLayoverSettings(typeof settings === 'function' ? settings() : settings, {
      currency: typeof currency === 'function' ? currency() : currency
    });
  }

  function includedForWindow(start, end){
    try{
      const rows = typeof listIncludedActivities === 'function' ? listIncludedActivities(start, end) : [];
      return fromCoreIncludedActivities(rows);
    }catch(error){
      console.error('layover includedForWindow failed', error);
      return [];
    }
  }

  function calculate(start, end, flags = {}, activities = null){
    try{
      const cfg = currentSettings();
      const acts = activities || includedForWindow(start, end);
      const effectiveFlags = {...flags,
        notReceived: cfg.enableNotReceived && flags.notReceived === true,
        paidInCash: cfg.enablePaidInCash && flags.paidInCash === true,
        cashAmount: cfg.enablePaidInCash && flags.paidInCash === true ? flags.cashAmount : 0,
        cashCurrency: cfg.enablePaidInCash && flags.paidInCash === true ? flags.cashCurrency : ''};
      const quantities = computeLayoverQuantities({
        start,
        end,
        settings: cfg,
        activities: acts,
        flags: effectiveFlags,
        helpers
      });
      if(!quantities) return null;
      const payrollInput = toPayrollLayoverInput({start, end, ...effectiveFlags}, quantities);
      const payrollAmount = projectPayrollLayoverAmount({config: {currency: cfg.currency, layover: applyLayoverSettingsToPayrollConfig({currency: cfg.currency}, cfg).layover}, input: payrollInput});
      return {quantities, payrollAmount, settings: cfg, projection: addLayoverProjectionView(quantities, payrollAmount, {currency: cfg.currency})};
    }catch(error){
      console.error('layover calculate failed', error);
      throw error;
    }
  }

  function buildRecord(input){
    try{
      const result = calculate(input.start, input.end, {
        notReceived: input.notReceived,
        paidInCash: input.paidInCash,
        holiday: input.holiday,
        off: input.off,
        cashAmount: input.cashAmount,
        cashCurrency: input.cashCurrency,
        creditMins: input.creditMins
      }, input.activities);
      if(!result) return null;
      return toPersistedTripRecord({
        existing: input.existing || null,
        id: input.id,
        createdDate: input.createdDate,
        base: input.base,
        name: input.name,
        start: input.start,
        allowance: result.payrollAmount && Number.isFinite(Number(result.payrollAmount.amount)) ? Number(result.payrollAmount.amount) : null,
        allowanceCurrency: result.payrollAmount?.currency ?? null,
        end: input.end,
        remarks: input.remarks,
        cashAmount: input.cashAmount,
        cashCurrency: input.cashCurrency,
        creditMins: input.creditMins,
        quantities: result.quantities,
        stamp: stamp || ((row) => row)
      });
    }catch(error){
      console.error('layover buildRecord failed', error);
      throw error;
    }
  }

  function listSaved(){
    const trips = typeof readTrips === 'function' ? readTrips() : [];
    return (trips || []).filter(Boolean).map(normalizeStoredTrip).sort((a, b) => String(b.start).localeCompare(String(a.start)));
  }

  function mainCards(nameOf){
    const cfg = currentSettings();
    return listSaved().map(trip => mainLayoverCard(trip, {
      name: typeof nameOf === 'function' ? nameOf(trip) : trip.name,
      currency: cfg.currency,
      rate: cfg.rate
    }));
  }

  return {
    currentSettings,
    formVisibility: () => layoverFormVisibility(currentSettings()),
    calculate,
    buildRecord,
    listSaved,
    mainCards,
    details: (trip, name) => {
      const cfg = currentSettings();
      return detailsLayoverView(trip, {name, currency: cfg.currency, rate: cfg.rate});
    },
    included: (entries, quantities) => includedEntriesView(entries, quantities, currentSettings().deduct),
    pdfRows: (trips) => {
      const cfg = currentSettings();
      return pdfLayoverRows(trips, {currency: cfg.currency, rate: cfg.rate});
    },
    isHistorical: isHistoricalLayover,
    // Compatibility names used while MAIN is rewired
    calculateTripMetrics(start, end, flags){
      const result = calculate(start, end, flags && typeof flags === 'object' ? flags : {});
      if(!result) return null;
      const q = result.quantities;
      const money = result.payrollAmount;
      return {
        engine: 'layover-lego',
        start,
        end,
        trip: q.totalDurationMinutes,
        tripMinutes: q.totalDurationMinutes,
        duty: q.deductedMinutes,
        deductedMinutes: q.deductedMinutes,
        layover: q.totalPayableMinutes,
        paidLayoverMinutes: q.totalPayableMinutes,
        payableUnit: q.payableUnit,
        payableQuantity: q.payableQuantity,
        components: result.projection.rows?.filter(r => r.label === 'Total Payable Time' || r.label === 'Calculated Amount').map(r => ({
          key: r.label,
          label: r.label,
          quantityText: r.value,
          gross: r.money ? Number(String(r.money).split(' ')[0]) : null
        })) || [],
        grossTotal: money?.amount ?? null,
        currency: money?.currency || currentSettings().currency,
        warnings: q.warnings,
        allowance: money?.amount || 0,
        quantities: q,
        payrollAmount: money
      };
    },
    calculateSavedTripProjection(trip){
      return trip ? {...trip} : null;
    },
    calculateSavedTripProjections(trips){
      return (trips || listSaved()).map(t => ({...t})).filter(Boolean);
    }
  };
}
