/**
 * Layover Allowance settings (§05 articulation + MC-01 Fase 3 §10).
 * Times/units only live in Layover; rates/currency are Settings inputs for Payroll.
 * Single deduction basis only after explicit user choice — no auto-migration of legacy multi-basis.
 */

const LAYOVER_PAID_BY = Object.freeze(['hours', 'days', 'nights']);
const LAYOVER_DAY_BASIS = Object.freeze(['hours24', 'calendar']);
/** Official §10 bases. Credit Hours is never a layover deduction base. */
export const LAYOVER_DEDUCTION_BASES = Object.freeze([
  'dutyDuration',
  'scheduledBlock',
  'actualBlock',
  'airTime'
]);

export function emptyLayoverSettings(){
  return {
    enabled: false,
    paidBy: 'hours',
    dayBasis: 'calendar',
    nightWindow: {start: '00:01', end: '05:00'},
    utcOffsetHours: 0,
    rate: null,
    currency: '',
    /** Explicit single basis only. null = none chosen (legacy multi-basis not migrated). */
    deductionBasis: null,
    deductionRounding: {enabled: false, direction: '', minutes: ''},
    /** Legacy multi-basis checkboxes — retained for read; never auto-converted to deductionBasis. */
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

function normalizeDeductionBasis(value){
  const id = String(value || '').trim();
  if(LAYOVER_DEDUCTION_BASES.includes(id)) return id;
  // Aliases from UI / older drafts — still explicit single choices, not multi-legacy.
  if(id === 'duty' || id === 'totalDuty') return 'dutyDuration';
  if(id === 'scheduled' || id === 'schedBlock') return 'scheduledBlock';
  if(id === 'block' || id === 'flight' || id === 'actual') return 'actualBlock';
  if(id === 'air') return 'airTime';
  return null;
}

/**
 * Explicit single basis only. Legacy deduct.{credit,flight,duty} never implies a basis.
 */
export function hasExplicitDeductionBasis(settings){
  return normalizeDeductionBasis(settings?.deductionBasis) != null;
}

export function resolveLayoverDeductionBasis(settings){
  return normalizeDeductionBasis(settings?.deductionBasis);
}

/**
 * Normalize Settings → Layover Allowance from payroll config shape or LEGO shape.
 * Does not invent contract rules; only maps known keys.
 * Does NOT auto-migrate legacy multi-basis deduct flags into deductionBasis.
 */
export function normalizeLayoverSettings(raw, opts = {}){
  const base = emptyLayoverSettings();
  if(!raw || typeof raw !== 'object'){
    if(opts.currency) base.currency = String(opts.currency);
    return base;
  }

  // Already LEGO-shaped
  if(raw.paidBy || raw.nightWindow || raw.enablePaidInCash != null || raw.deduct || raw.deductionBasis != null){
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
    base.deductionBasis = normalizeDeductionBasis(raw.deductionBasis);
    base.deductionRounding = {
      enabled: !!raw.deductionRounding?.enabled,
      direction: String(raw.deductionRounding?.direction || ''),
      minutes: raw.deductionRounding?.minutes ?? ''
    };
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
  // Explicit single basis only — never infer from multi-flag legacy deductions.
  base.deductionBasis = normalizeDeductionBasis(lay.deductionBasis ?? d.basis ?? d.deductionBasis);
  base.deductionRounding = {
    enabled: !!(lay.deductionRounding?.enabled || d.rounding?.enabled),
    direction: String(lay.deductionRounding?.direction || d.rounding?.direction || ''),
    minutes: lay.deductionRounding?.minutes ?? d.rounding?.minutes ?? ''
  };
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
  const hasBasis = hasExplicitDeductionBasis(s);
  return {
    showHoursFields: s.enabled && s.paidBy === 'hours',
    showDaysFields: s.enabled && s.paidBy === 'days',
    showNightsFields: s.enabled && s.paidBy === 'nights',
    showDeductHints: s.enabled && s.paidBy === 'hours' && hasBasis,
    showLegacyDeductPending: s.enabled && s.paidBy === 'hours' && !hasBasis && (s.deduct.credit || s.deduct.flight || s.deduct.duty),
    deductionBasis: s.deductionBasis,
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
  lay.deductionBasis = s.deductionBasis;
  lay.deductionRounding = {...s.deductionRounding};
  // Preserve legacy multi flags as stored (no auto-clear / no auto-migrate).
  lay.deductions = {
    ...(lay.deductions || {}),
    flightTime: s.deduct.flight,
    dutyTime: s.deduct.duty,
    positioning: s.deduct.credit,
    credit: s.deduct.credit,
    basis: s.deductionBasis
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
