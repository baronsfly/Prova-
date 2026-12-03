/**
 * Layover LEGO public contracts (§07).
 * Layover ↔ Payroll (amounts), Persistence/Sync (trips key), Core (included activities).
 */

export const TRIPS_COLLECTION_KEY = 'pilotlog7_trips_v1';
/** Imported Layover amounts frozen through 30/11/2026 inclusive; December uses new Layover. */
export const HISTORICAL_LAYOVER_AMOUNT_FREEZE_THROUGH = '2026-11-30';
/** @deprecated alias — amount freeze window (not a UI “Read only” badge). */
export const HISTORICAL_LAYOVER_READONLY_THROUGH = HISTORICAL_LAYOVER_AMOUNT_FREEZE_THROUGH;

/** True when trip start is on/before 30/11/2026 — amounts stay frozen (display from stored/16.12 carriers). */
export function isHistoricalLayover(tripOrStart){
  const start = typeof tripOrStart === 'string' ? tripOrStart : tripOrStart?.start;
  const day = String(start || '').slice(0, 10);
  return !!day && day <= HISTORICAL_LAYOVER_AMOUNT_FREEZE_THROUGH;
}

export const isFrozenLayoverAmount = isHistoricalLayover;

/**
 * OUT → Payroll: quantities + flags only. Payroll owns money.
 */
export function toPayrollLayoverInput(trip, quantities){
  const q = quantities || trip?.layoverQuantities || null;
  return {
    tripId: trip?.id || '',
    name: trip?.stations || '',
    start: trip?.start || q?.start || '',
    end: trip?.end || q?.end || '',
    totalDurationMinutes: Number(q?.totalDurationMinutes ?? trip?.trip ?? 0) || 0,
    totalPayableMinutes: Number(q?.totalPayableMinutes ?? trip?.layover ?? 0) || 0,
    payableUnit: q?.payableUnit || 'hours',
    payableQuantity: Number(q?.payableQuantity ?? (Number(q?.totalPayableMinutes || trip?.layover || 0) / 60)) || 0,
    sendPayableToPayroll: q ? q.sendPayableToPayroll === true : !(trip?.notReceived || trip?.paidInCash || trip?.payslipInclusion === 'outside' || trip?.paidOutsidePayslip),
    notReceived: !!(q?.notReceived ?? trip?.notReceived),
    paidInCash: !!(q?.paidInCash ?? trip?.paidInCash),
    holiday: !!(q?.holiday ?? trip?.holiday),
    off: !!(q?.off ?? trip?.off),
    cashAmount: Number(trip?.cashAmount || 0) || 0,
    cashCurrency: String(trip?.cashCurrency || '').toUpperCase(),
    remarks: trip?.remarks || ''
  };
}

/**
 * Payroll boundary stub: multiply quantities by Settings rates.
 * Keeps money out of the Layover quantity engine. Replace later with full Payroll LEGO.
 */
export function stubPayrollLayoverAmount(payrollInput, settings){
  const input = payrollInput || {};
  const rate = settings?.rate == null || settings.rate === '' ? null : Number(settings.rate);
  const currency = String(settings?.currency || '').toUpperCase() || 'MAD';
  if(input.notReceived){
    return {amount: 0, currency, outOfPayrollAmount: 0, outOfPayrollCurrency: currency, inPayroll: false, source: 'stub-not-received'};
  }
  let allowance = 0;
  if(input.sendPayableToPayroll && Number.isFinite(rate)){
    allowance = Math.round(Number(input.payableQuantity) * rate * 100) / 100;
  }
  if(input.holiday && settings?.holidayAllowance?.enabled && Number.isFinite(Number(settings.holidayAllowance.amount))){
    allowance = Math.round((allowance + Number(settings.holidayAllowance.amount)) * 100) / 100;
  }
  if(input.off && settings?.offAllowance?.enabled && Number.isFinite(Number(settings.offAllowance.amount))){
    allowance = Math.round((allowance + Number(settings.offAllowance.amount)) * 100) / 100;
  }
  if(settings?.paidPerTrip?.enabled && Number.isFinite(Number(settings.paidPerTrip.amount)) && input.sendPayableToPayroll){
    allowance = Math.round((allowance + Number(settings.paidPerTrip.amount)) * 100) / 100;
  }
  const cash = Number(input.cashAmount) || 0;
  if(input.paidInCash){
    return {
      amount: 0,
      currency,
      outOfPayrollAmount: Math.round((allowance + cash) * 100) / 100,
      outOfPayrollCurrency: cash ? String(input.cashCurrency || currency).toUpperCase() : currency,
      inPayroll: false,
      source: 'stub-paid-in-cash'
    };
  }
  return {
    amount: allowance,
    currency,
    outOfPayrollAmount: cash > 0 && !input.paidInCash ? 0 : 0,
    // Cash with Paid in Cash off → Payroll (articulation); cash amount itself is separate line
    cashToPayroll: cash > 0 && !input.paidInCash,
    cashAmount: cash,
    cashCurrency: String(input.cashCurrency || '').toUpperCase(),
    inPayroll: allowance > 0,
    source: 'stub-payroll-boundary'
  };
}

/**
 * Persistence contract: 16.12 field names on pilotlog7_trips_v1.
 */
export function toPersistedTripRecord({
  existing = null,
  id,
  createdDate,
  base,
  stations,
  start,
  end,
  remarks = '',
  cashAmount = 0,
  cashCurrency = '',
  quantities,
  payrollAmount,
  stamp = (row) => row
} = {}){
  const q = quantities;
  const money = payrollAmount || {amount: 0, currency: ''};
  const payslipOutside = !!(q?.notReceived || q?.paidInCash || !q?.sendPayableToPayroll && (q?.notReceived || q?.paidInCash));
  const payslipInclusion = (q?.notReceived || q?.paidInCash) ? 'outside' : 'included';

  // Compat snapshot for Payroll readers that still expect universalLayover shape —
  // quantities only in components; gross filled by Payroll stub, not Layover formulas.
  const quantityText = q?.payableUnit === 'hours'
    ? `${Math.floor((q.totalPayableMinutes || 0) / 60)}:${String((q.totalPayableMinutes || 0) % 60).padStart(2, '0')}`
    : q?.payableUnit === 'days'
      ? `${q.payableQuantity} ${q.payableQuantity === 1 ? 'Day' : 'Days'}`
      : `${q.payableQuantity} ${q.payableQuantity === 1 ? 'Night' : 'Nights'}`;

  const components = [];
  if(q && Number(q.payableQuantity) > 0){
    components.push({
      key: q.payableUnit,
      label: q.payableUnit === 'hours' ? 'Total Payable Time' : q.payableUnit === 'days' ? 'Paid Days' : 'Nights',
      quantity: q.payableQuantity,
      quantityText,
      rate: null,
      taxPct: null,
      gross: money.amount == null ? null : Number(money.amount)
    });
  }

  const snap = q ? {
    engine: 'layover-lego',
    tripMinutes: q.totalDurationMinutes,
    deductedMinutes: q.deductedMinutes,
    paidLayoverMinutes: q.totalPayableMinutes,
    payableUnit: q.payableUnit,
    payableQuantity: q.payableQuantity,
    components,
    grossTotal: money.amount == null ? null : Number(money.amount),
    currency: money.currency || '',
    payslip: payslipInclusion === 'outside' ? 'excluded' : 'included',
    warnings: q.warnings || [],
    included: q.included || []
  } : existing?.universalLayover || null;

  return stamp({
    ...existing,
    id,
    ...(existing ? {} : {createdDate}),
    base: String(base || '').toUpperCase(),
    stations: String(stations || '').toUpperCase(),
    start,
    end,
    trip: q?.tripMinutes ?? existing?.trip ?? 0,
    duty: q?.dutyMinutes ?? existing?.duty ?? 0,
    layover: q?.layoverMinutes ?? existing?.layover ?? 0,
    allowance: money.amount == null ? Number(existing?.allowance || 0) : Number(money.amount) || 0,
    allowanceCurrency: money.currency || existing?.allowanceCurrency || '',
    universalLayover: snap,
    layoverQuantities: q || existing?.layoverQuantities || null,
    payslipInclusion,
    paidOutsidePayslip: payslipInclusion === 'outside',
    notReceived: !!q?.notReceived,
    paidInCash: !!q?.paidInCash,
    holiday: !!q?.holiday,
    off: !!q?.off,
    cashAmount: Number(cashAmount) || 0,
    cashCurrency: Number(cashAmount) > 0 ? String(cashCurrency || '').toUpperCase() : '',
    remarks: String(remarks || '').trim()
  });
}

/**
 * IN from Core: included activities for deduction display / calc.
 */
export function fromCoreIncludedActivities(activities = []){
  return (activities || []).map(activity => ({
    id: activity.id,
    date: activity.date || '',
    dutyType: activity.dutyType || '',
    dep: activity.dep || '',
    arr: activity.arr || '',
    credit: Number(activity.credit) || 0,
    totalDuty: Number(activity.totalDuty) || 0,
    out: activity.out || '',
    in: activity.in || '',
    onDuty: activity.onDuty || '',
    offDuty: activity.offDuty || '',
    schedOut: activity.schedOut || '',
    schedIn: activity.schedIn || ''
  }));
}
