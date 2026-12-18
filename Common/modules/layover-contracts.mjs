/**
 * Layover LEGO public contracts (§07).
 * Layover ↔ Payroll (amounts), Persistence/Sync (trips key), Core (included activities).
 */

/** Persistence trips key (Main `TRIPS_KEY`): pilotlog7_trips_v1 — single collection name. */
/**
 * Historical amount freeze removed — old layovers are fully editable.
 * Kept as a no-op export so callers compile; always false.
 */
export function isHistoricalLayover(_tripOrStart){
  return false;
}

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
  creditMins = null,
  quantities,
  stamp = (row) => row
} = {}){
  const q = quantities;
  const payslipOutside = !!(q?.notReceived || q?.paidInCash || !q?.sendPayableToPayroll && (q?.notReceived || q?.paidInCash));
  const payslipInclusion = (q?.notReceived || q?.paidInCash) ? 'outside' : 'included';

  const quantityText = q?.payableUnit === 'hours'
    ? `${Math.floor((q.totalPayableMinutes || 0) / 60)}:${String((q.totalPayableMinutes || 0) % 60).padStart(2, '0')}`
    : q?.payableUnit === 'days'
      ? `${q.payableQuantity} ${q.payableQuantity === 1 ? 'Day' : 'Days'}`
      : `${q.payableQuantity} ${q.payableQuantity === 1 ? 'Night' : 'Nights'}`;

  const prevSnap = existing?.universalLayover || null;
  const prevAllowance = Number(existing?.allowance);
  const preserveAllowance = Number.isFinite(prevAllowance) && prevAllowance > 0;
  const prevGross = Number(prevSnap?.grossTotal);
  const preserveGross = Number.isFinite(prevGross) && prevGross > 0;
  const preserveComponents = Array.isArray(prevSnap?.components) && prevSnap.components.length > 0;

  const snap = q ? {
    engine: 'layover-lego',
    tripMinutes: q.totalDurationMinutes,
    deductedMinutes: q.deductedMinutes,
    paidLayoverMinutes: q.totalPayableMinutes,
    payableUnit: q.payableUnit,
    payableQuantity: q.payableQuantity,
    quantityText,
    payslip: payslipInclusion === 'outside' ? 'excluded' : 'included',
    warnings: q.warnings || [],
    included: q.included || [],
    // Guard M08 wipe: keep prior money carriers on re-save.
    ...(preserveGross ? {grossTotal: prevGross} : {}),
    ...(prevSnap?.currency ? {currency: String(prevSnap.currency).toUpperCase()} : {}),
    ...(preserveComponents ? {components: prevSnap.components} : {})
  } : prevSnap;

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
    // Guard M08 wipe: do not force allowance:0 over stored money.
    allowance: preserveAllowance ? prevAllowance : 0,
    allowanceCurrency: preserveAllowance
      ? String(existing?.allowanceCurrency || '').toUpperCase()
      : '',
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
    creditMins: Math.max(0, Math.round(Number(creditMins ?? existing?.creditMins) || 0)) || 0,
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
