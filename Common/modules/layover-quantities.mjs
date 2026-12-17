/**
 * Layover quantity engine (§02 + MC-01 Fase 3 §10).
 * Times and countable units only — never money, FX, or tax.
 * Single deduction basis reads official §3 fundamentals; no Credit Hours deduction;
 * no auto-migration of legacy multi-basis Settings.
 */

import {
  normalizeLayoverSettings,
  hasExplicitDeductionBasis,
  resolveLayoverDeductionBasis
} from './layover-settings.mjs';

function asUtcMs(value){
  if(value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : NaN;
  const text = String(value || '').trim();
  if(!text) return NaN;
  const iso = /Z$|[+-]\d{2}:\d{2}$/.test(text) ? text : `${text}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : NaN;
}

function clockMinutes(value){
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if(!match) return null;
  const h = Number(match[1]), m = Number(match[2]);
  if(h > 23 || m > 59) return null;
  return h * 60 + m;
}

function addUtcDays(isoDate, days){
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function localParts(ms, utcOffsetHours){
  const shifted = new Date(ms + utcOffsetHours * 3600000);
  const y = shifted.getUTCFullYear();
  const mo = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const h = shifted.getUTCHours();
  const mi = shifted.getUTCMinutes();
  return {date: `${y}-${mo}-${d}`, hour: h, minute: mi, minutesOfDay: h * 60 + mi};
}

/** Call a Core helper; on throw treat as missing (null), never coerce empty→0 for Locked. */
function safeHelperCall(fn, activity, warnings, code){
  if(typeof fn !== 'function') return undefined;
  try{
    return fn(activity);
  }catch{
    if(Array.isArray(warnings)) warnings.push(code || 'helperFailed');
    return undefined;
  }
}

function applyUnitRounding(minutes, rounding){
  if(!rounding?.enabled) return minutes;
  const step = Number(rounding.minutes);
  if(!Number.isInteger(step) || step <= 0) return minutes;
  if(rounding.direction !== 'up' && rounding.direction !== 'down') return minutes;
  if(minutes % step === 0) return minutes;
  return rounding.direction === 'up' ? Math.ceil(minutes / step) * step : Math.floor(minutes / step) * step;
}

/**
 * Official basis minutes for one activity (§10).
 * Locked / missing → null (empty≠zero); caller signals without inventing.
 */
function officialBasisMinutes(activity, basis, helpers, warnings){
  if(typeof helpers.fundamentalMins === 'function'){
    const map = {
      dutyDuration: 'dutyDuration',
      scheduledBlock: 'schedBlock',
      actualBlock: 'block',
      airTime: 'airTime'
    };
    const name = map[basis];
    const raw = safeHelperCall(() => helpers.fundamentalMins(activity, name), activity, warnings, 'helperFailed');
    if(raw == null || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  if(basis === 'scheduledBlock'){
    const raw = safeHelperCall(helpers.scheduledBlockMinutes, activity, warnings, 'helperFailed');
    if(raw != null && raw !== '') return Number(raw);
  }
  if(basis === 'actualBlock'){
    const raw = safeHelperCall(helpers.actualBlockMinutes, activity, warnings, 'helperFailed');
    if(raw != null && raw !== '') return Number(raw);
  }
  if(basis === 'airTime'){
    const raw = safeHelperCall(helpers.airTimeMinutes, activity, warnings, 'helperFailed');
    if(raw != null && raw !== '') return Number(raw);
  }
  if(basis === 'dutyDuration'){
    const raw = safeHelperCall(helpers.dutyDurationMinutes, activity, warnings, 'helperFailed');
    if(raw != null && raw !== '') return Number(raw);
    if(activity?.locked){
      // Locked without saved duty: signal, do not reconstruct.
      if(warnings) warnings.push('lockedMissingDutyDuration');
      return null;
    }
    if(Number(activity.totalDuty) > 0) return Math.round(Number(activity.totalDuty));
  }
  return null;
}

function activityOverlapsWindow(activity, startMs, endMs, helpers){
  const entryStart = safeHelperCall(helpers.entryStartMs, activity, null, null);
  const entryEnd = safeHelperCall(helpers.entryEndMs, activity, null, null);
  if(Number.isFinite(entryStart) && Number.isFinite(entryEnd)){
    return entryEnd > startMs && entryStart < endMs;
  }
  return String(activity.date || '') >= String(helpers.startDate || '') &&
    String(activity.date || '') <= String(helpers.endDate || '');
}

/**
 * Single-basis deduction for one included activity.
 * Duty Duration: full official duration once (boundary warnings, no clipping).
 * Other bases: official sector value (no Block→Air fallback).
 */
function activitySingleBasisDeduction(activity, startMs, endMs, basis, rounding, helpers = {}){
  const out = {basisMinutes: 0, missing: false, warnings: [], dutyId: null};
  if(!activity || !basis) return out;
  if(!activityOverlapsWindow(activity, startMs, endMs, helpers)) return out;

  if(basis === 'dutyDuration'){
    const dutyId = String(
      activity.dutyId ||
      activity.aerolineBlockId ||
      activity.controlledDutyId ||
      activity.id ||
      ''
    );
    out.dutyId = dutyId || activity.id || null;
    const mins = officialBasisMinutes(activity, 'dutyDuration', helpers, out.warnings);
    if(mins == null){
      out.missing = true;
      out.warnings.push('missingDutyDuration');
      return out;
    }
    const dutyStart = safeHelperCall(helpers.dutyStartMs, activity, out.warnings, 'helperFailed');
    const dutyEnd = safeHelperCall(helpers.dutyEndMs, activity, out.warnings, 'helperFailed');
    if(Number.isFinite(dutyStart) && dutyStart < startMs) out.warnings.push('dutyStartsBeforeLayover');
    if(Number.isFinite(dutyEnd) && dutyEnd > endMs) out.warnings.push('dutyEndsAfterLayover');
    out.basisMinutes = applyUnitRounding(Math.round(mins), rounding);
    return out;
  }

  const mins = officialBasisMinutes(activity, basis, helpers, out.warnings);
  if(mins == null){
    out.missing = true;
    out.warnings.push('missingBasisValue');
    return out;
  }
  out.basisMinutes = applyUnitRounding(Math.round(mins), rounding);
  return out;
}

/**
 * Sum contributions once. Duty Duration: once per duty ID.
 */
function mergeSingleBasisDeductions(rows, basis){
  let total = 0;
  const perActivity = [];
  const seenDuty = new Set();
  for(const row of rows){
    let deducted = 0;
    if(basis === 'dutyDuration'){
      const key = String(row.dutyId || row.id || '');
      if(key && seenDuty.has(key)){
        deducted = 0;
      }else{
        if(key) seenDuty.add(key);
        deducted = Number(row.basisMinutes) || 0;
      }
    }else{
      deducted = Number(row.basisMinutes) || 0;
    }
    total += deducted;
    perActivity.push({...row, deducted});
  }
  return {totalMinutes: total, perActivity};
}

function countCalendarDays(startMs, endMs, utcOffsetHours){
  if(!(endMs > startMs)) return 0;
  const first = localParts(startMs, utcOffsetHours).date;
  const last = localParts(endMs - 1, utcOffsetHours).date;
  let n = 0;
  for(let date = first; date <= last; date = addUtcDays(date, 1)) n += 1;
  return n;
}

function countHours24Blocks(totalMinutes){
  return Math.max(0, Math.floor(Math.max(0, totalMinutes) / 1440));
}

function countNights(startMs, endMs, nightStart, nightEnd, utcOffsetHours){
  const from = clockMinutes(nightStart);
  const to = clockMinutes(nightEnd);
  if(from == null || to == null || from === to) return {nights: 0, warning: 'invalidNightWindow'};
  if(!(endMs > startMs)) return {nights: 0};

  const first = addUtcDays(localParts(startMs, utcOffsetHours).date, -1);
  const last = localParts(endMs - 1, utcOffsetHours).date;
  let nights = 0;
  for(let date = first; date <= last; date = addUtcDays(date, 1)){
    const [y, m, d] = date.split('-').map(Number);
    const windowStart = Date.UTC(y, m - 1, d, Math.floor(from / 60), from % 60) - utcOffsetHours * 3600000;
    const endDate = to > from ? date : addUtcDays(date, 1);
    const [ey, em, ed] = endDate.split('-').map(Number);
    const windowEnd = Date.UTC(ey, em - 1, ed, Math.floor(to / 60), to % 60) - utcOffsetHours * 3600000;
    if(Math.min(endMs, windowEnd) - Math.max(startMs, windowStart) > 0) nights += 1;
  }
  return {nights};
}

/**
 * Compute layover quantities from start/end, settings, and included Core activities.
 */
export function computeLayoverQuantities({
  start,
  end,
  settings,
  activities = [],
  flags = {},
  helpers = {}
} = {}){
  const startMs = asUtcMs(start);
  const endMs = asUtcMs(end);
  if(!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs){
    return null;
  }
  const cfg = normalizeLayoverSettings(settings);
  const warnings = [];
  const totalDurationMinutes = Math.round((endMs - startMs) / 60000);
  const startDate = String(start || '').slice(0, 10);
  const endDate = String(end || '').slice(0, 10);
  const basis = resolveLayoverDeductionBasis(cfg);
  const explicit = hasExplicitDeductionBasis(cfg);

  // Legacy multi-basis present without explicit single choice → no deduction (no auto-migrate).
  if(cfg.paidBy === 'hours' && cfg.enabled && !explicit && (cfg.deduct.credit || cfg.deduct.flight || cfg.deduct.duty)){
    warnings.push('legacyMultiBasisPendingChoice');
  }

  const deductRows = (activities || []).map(activity => {
    if(!(cfg.paidBy === 'hours' && cfg.enabled && explicit && basis)){
      return {
        id: activity.id,
        date: activity.date || '',
        dutyType: activity.dutyType || '',
        dep: activity.dep || '',
        arr: activity.arr || '',
        basisMinutes: 0,
        creditMinutes: 0,
        flightMinutes: 0,
        dutyMinutes: 0,
        dutyId: null
      };
    }
    const parts = activitySingleBasisDeduction(activity, startMs, endMs, basis, cfg.deductionRounding, {
      ...helpers,
      startDate,
      endDate
    });
    if(parts.warnings?.length) warnings.push(...parts.warnings);
    return {
      id: activity.id,
      date: activity.date || '',
      dutyType: activity.dutyType || '',
      dep: activity.dep || '',
      arr: activity.arr || '',
      basisMinutes: parts.basisMinutes,
      creditMinutes: 0,
      flightMinutes: basis === 'actualBlock' || basis === 'scheduledBlock' || basis === 'airTime' ? parts.basisMinutes : 0,
      dutyMinutes: basis === 'dutyDuration' ? parts.basisMinutes : 0,
      dutyId: parts.dutyId,
      missing: parts.missing
    };
  });

  const merged = cfg.paidBy === 'hours' && cfg.enabled && explicit && basis
    ? mergeSingleBasisDeductions(deductRows, basis)
    : {totalMinutes: 0, perActivity: deductRows.map(row => ({...row, deducted: 0}))};

  let payableUnit = 'hours';
  let payableQuantity = 0;
  let totalPayableMinutes = totalDurationMinutes;
  let deductedMinutes = 0;

  if(!cfg.enabled){
    payableUnit = 'hours';
    payableQuantity = totalDurationMinutes / 60;
    totalPayableMinutes = totalDurationMinutes;
  }else if(cfg.paidBy === 'hours'){
    // No Credit Hours deduction; no manual creditMins fold-in (§10).
    deductedMinutes = merged.totalMinutes;
    totalPayableMinutes = Math.max(0, totalDurationMinutes - deductedMinutes);
    if(deductedMinutes > totalDurationMinutes) warnings.push('deductionExceedsTrip');
    payableUnit = 'hours';
    payableQuantity = totalPayableMinutes / 60;
  }else if(cfg.paidBy === 'days'){
    payableUnit = 'days';
    if(cfg.dayBasis === 'hours24'){
      payableQuantity = countHours24Blocks(totalDurationMinutes);
    }else{
      payableQuantity = countCalendarDays(startMs, endMs, cfg.utcOffsetHours);
    }
    totalPayableMinutes = Math.round(payableQuantity * 1440);
  }else if(cfg.paidBy === 'nights'){
    payableUnit = 'nights';
    const night = countNights(startMs, endMs, cfg.nightWindow.start, cfg.nightWindow.end, cfg.utcOffsetHours);
    if(night.warning) warnings.push(night.warning);
    payableQuantity = night.nights || 0;
    totalPayableMinutes = Math.round(payableQuantity * 1440);
  }

  const notReceived = flags.notReceived === true;
  const paidInCash = flags.paidInCash === true;
  const holiday = flags.holiday === true;
  const off = flags.off === true;
  const sendPayableToPayroll = cfg.enabled && !notReceived && !paidInCash;

  return {
    engine: 'layover-lego',
    start,
    end,
    deductionBasis: basis,
    totalDurationMinutes,
    deductedMinutes,
    totalPayableMinutes,
    payableUnit,
    payableQuantity,
    sendPayableToPayroll,
    notReceived,
    paidInCash,
    holiday,
    off,
    offAllowanceEnabled: cfg.offAllowance.enabled,
    holidayAllowanceEnabled: cfg.holidayAllowance.enabled,
    paidPerTripEnabled: cfg.paidPerTrip.enabled,
    included: merged.perActivity,
    warnings: [...new Set(warnings)],
    tripMinutes: totalDurationMinutes,
    dutyMinutes: deductedMinutes,
    layoverMinutes: totalPayableMinutes
  };
}

export function formatPayableText(quantities){
  if(!quantities) return '';
  if(quantities.payableUnit === 'days'){
    const n = quantities.payableQuantity;
    return `${n} ${n === 1 ? 'Day' : 'Days'}`;
  }
  if(quantities.payableUnit === 'nights'){
    const n = quantities.payableQuantity;
    return `${n} ${n === 1 ? 'Night' : 'Nights'}`;
  }
  const mins = Math.max(0, Math.round(Number(quantities.totalPayableMinutes) || 0));
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
}

export function formatDurationText(minutes){
  const mins = Math.max(0, Math.round(Number(minutes) || 0));
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
}
