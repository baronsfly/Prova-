/**
 * Layover Allowance settings (§05 articulation).
 * Times/units only live in Layover; rates/currency are Settings inputs for Payroll.
 */

export const LAYOVER_PAID_BY = Object.freeze(['hours', 'days', 'nights']);
export const LAYOVER_DAY_BASIS = Object.freeze(['hours24', 'calendar']);

export function emptyLayoverSettings(){
  return {
    enabled: false,
    paidBy: 'hours',
    dayBasis: 'calendar',
    nightWindow: {start: '00:01', end: '05:00'},
    utcOffsetHours: 0,
    rate: null,
    currency: '',
    deduct: {credit: false, flight: false, duty: false},
    offAllowance: {enabled: false, amount: null},
    holidayAllowance: {enabled: false, amount: null},
    paidPerTrip: {enabled: false, amount: null},
    enablePaidInCash: false,
    enableNotReceived: false
  };
}

function numOrNull(value){
  if(value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function clampOffset(value){
  const n = Number(value);
  if(!Number.isFinite(n)) return 0;
  return Math.max(-12, Math.min(12, Math.trunc(n)));
}

function clockOr(value, fallback){
  const text = String(value || '').trim();
  return /^\d{1,2}:\d{2}$/.test(text) ? text : fallback;
}

/**
 * Normalize Settings → Layover Allowance from payroll config shape or LEGO shape.
 * Does not invent contract rules; only maps known keys.
 */
export function normalizeLayoverSettings(raw, opts = {}){
  const base = emptyLayoverSettings();
  if(!raw || typeof raw !== 'object'){
    if(opts.currency) base.currency = String(opts.currency);
    return base;
  }

  // Already LEGO-shaped
  if(raw.paidBy || raw.nightWindow || raw.enablePaidInCash != null || raw.deduct){
    base.enabled = raw.enabled === true;
    base.paidBy = LAYOVER_PAID_BY.includes(raw.paidBy) ? raw.paidBy : 'hours';
    base.dayBasis = LAYOVER_DAY_BASIS.includes(raw.dayBasis) ? raw.dayBasis : 'calendar';
    base.nightWindow = {
      start: clockOr(raw.nightWindow?.start, '00:01'),
      end: clockOr(raw.nightWindow?.end, '05:00')
    };
    base.utcOffsetHours = clampOffset(raw.utcOffsetHours);
    base.rate = numOrNull(raw.rate);
    base.currency = String(raw.currency || opts.currency || '');
    base.deduct = {
      credit: !!raw.deduct?.credit,
      flight: !!raw.deduct?.flight,
      duty: !!raw.deduct?.duty
    };
    base.offAllowance = {enabled: !!raw.offAllowance?.enabled, amount: numOrNull(raw.offAllowance?.amount)};
    base.holidayAllowance = {enabled: !!raw.holidayAllowance?.enabled, amount: numOrNull(raw.holidayAllowance?.amount)};
    base.paidPerTrip = {enabled: !!raw.paidPerTrip?.enabled, amount: numOrNull(raw.paidPerTrip?.amount)};
    base.enablePaidInCash = raw.enablePaidInCash === true;
    base.enableNotReceived = raw.enableNotReceived === true;
    return base;
  }

  // Payroll config.layover bridge (field names preserved; no old calc)
  const lay = raw;
  const c = lay.components || {};
  const d = lay.deductions || {};
  base.enabled = lay.enabled === true;
  if(c.nights?.enabled) base.paidBy = 'nights';
  else if(c.tripDays?.enabled) base.paidBy = 'days';
  else base.paidBy = 'hours';
  base.dayBasis = String(c.tripDays?.basis || '').toLowerCase() === 'hours24' ? 'hours24' : 'calendar';
  base.nightWindow = {
    start: clockOr(c.nights?.start || lay.nightStart, '00:01'),
    end: clockOr(c.nights?.end || lay.nightEnd, '05:00')
  };
  base.utcOffsetHours = clampOffset(lay.utcOffsetHours ?? lay.utcOffset);
  const rateBox = base.paidBy === 'nights' ? c.nights : base.paidBy === 'days' ? c.tripDays : c.layoverHours;
  base.rate = numOrNull(rateBox?.rate ?? lay.rate);
  base.currency = String(opts.currency || lay.currency || '');
  base.deduct = {
    credit: !!(d.positioning || d.credit || d.otherActivities),
    flight: !!d.flightTime,
    duty: !!d.dutyTime
  };
  base.offAllowance = {enabled: !!c.offDaysAway?.enabled, amount: numOrNull(c.offDaysAway?.rate)};
  base.holidayAllowance = {enabled: !!lay.holidayAllowance?.enabled || !!c.workingDaysAway?.enabled && false, amount: numOrNull(lay.holidayAllowance?.amount)};
  if(lay.holidayAllowance){
    base.holidayAllowance = {enabled: !!lay.holidayAllowance.enabled, amount: numOrNull(lay.holidayAllowance.amount ?? lay.holidayAllowance.rate)};
  }
  base.paidPerTrip = {enabled: !!c.perTrip?.enabled, amount: numOrNull(c.perTrip?.rate)};
  base.enablePaidInCash = lay.enablePaidInCash === true;
  base.enableNotReceived = lay.enableNotReceived === true;
  return base;
}

/** Which Add Layover controls are visible for the current settings. */
export function layoverFormVisibility(settings){
  const s = normalizeLayoverSettings(settings);
  return {
    showHoursFields: s.enabled && s.paidBy === 'hours',
    showDaysFields: s.enabled && s.paidBy === 'days',
    showNightsFields: s.enabled && s.paidBy === 'nights',
    showDeductHints: s.enabled && s.paidBy === 'hours' && (s.deduct.credit || s.deduct.flight || s.deduct.duty),
    showNotReceived: s.enableNotReceived === true,
    showPaidInCash: s.enablePaidInCash === true,
    showHoliday: s.holidayAllowance.enabled === true,
    showOff: s.offAllowance.enabled === true,
    allowanceEnabled: s.enabled === true
  };
}

/** Write LEGO settings back onto payroll config.layover without renaming persisted keys. */
export function applyLayoverSettingsToPayrollConfig(config, settings){
  const s = normalizeLayoverSettings(settings, {currency: config?.currency});
  const next = {...(config || {})};
  const lay = {...(next.layover || {})};
  lay.enabled = s.enabled;
  lay.enablePaidInCash = s.enablePaidInCash;
  lay.enableNotReceived = s.enableNotReceived;
  lay.utcOffsetHours = s.utcOffsetHours;
  lay.holidayAllowance = {enabled: s.holidayAllowance.enabled, amount: s.holidayAllowance.amount};
  lay.deductions = {
    ...(lay.deductions || {}),
    flightTime: s.deduct.flight,
    dutyTime: s.deduct.duty,
    positioning: s.deduct.credit,
    credit: s.deduct.credit
  };
  const components = {...(lay.components || {})};
  const clear = key => ({...(components[key] || {}), enabled: false});
  components.layoverHours = {...(components.layoverHours || {}), enabled: s.enabled && s.paidBy === 'hours', rate: s.paidBy === 'hours' ? s.rate : (components.layoverHours?.rate ?? '')};
  components.tripDays = {...(components.tripDays || {}), enabled: s.enabled && s.paidBy === 'days', basis: s.dayBasis === 'hours24' ? 'hours24' : 'calendar', rate: s.paidBy === 'days' ? s.rate : (components.tripDays?.rate ?? '')};
  components.nights = {...(components.nights || {}), enabled: s.enabled && s.paidBy === 'nights', start: s.nightWindow.start, end: s.nightWindow.end, rate: s.paidBy === 'nights' ? s.rate : (components.nights?.rate ?? '')};
  components.offDaysAway = {...(components.offDaysAway || {}), enabled: s.offAllowance.enabled, rate: s.offAllowance.amount};
  components.perTrip = {...(components.perTrip || {}), enabled: s.paidPerTrip.enabled, rate: s.paidPerTrip.amount};
  if(!components.workingDaysAway) components.workingDaysAway = clear('workingDaysAway');
  lay.components = components;
  next.layover = lay;
  return next;
}
