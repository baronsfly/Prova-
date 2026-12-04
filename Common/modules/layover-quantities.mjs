/**
 * Layover quantity engine (§02 articulation).
 * Times and countable units only — never money, FX, or tax.
 */

import {normalizeLayoverSettings} from './layover-settings.mjs';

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

function overlapMinutes(a0, a1, b0, b1){
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) / 60000;
}

/** Call a Core clock/credit helper; on throw treat as missing (zero deduction). */
function safeHelperCall(fn, activity, warnings, code){
  if(typeof fn !== 'function') return undefined;
  try{
    return fn(activity);
  }catch{
    if(Array.isArray(warnings)) warnings.push(code || 'helperFailed');
    return undefined;
  }
}

/**
 * Included activity → deduction minutes for the layover window.
 * Core supplies activities; Layover only reads clocks / credit fields.
 * Helper throws never abort Save — zero that bucket and record a warning.
 */
function activityDeductionMinutes(activity, startMs, endMs, deduct, helpers = {}){
  const out = {credit: 0, flight: 0, duty: 0, warnings: []};
  if(!activity) return out;
  const entryStart = safeHelperCall(helpers.entryStartMs, activity, out.warnings, 'helperFailed');
  const entryEnd = safeHelperCall(helpers.entryEndMs, activity, out.warnings, 'helperFailed');
  const overlaps = Number.isFinite(entryStart) && Number.isFinite(entryEnd)
    ? entryEnd > startMs && entryStart < endMs
    : String(activity.date || '') >= String(helpers.startDate || '') && String(activity.date || '') <= String(helpers.endDate || '');
  if(!overlaps) return out;

  if(deduct.flight){
    const flight = safeHelperCall(helpers.isFlight, activity, out.warnings, 'helperFailed');
    if(flight){
      const blockStart = safeHelperCall(helpers.blockStartMs, activity, out.warnings, 'helperFailed') ?? entryStart;
      const blockEnd = safeHelperCall(helpers.blockEndMs, activity, out.warnings, 'helperFailed') ?? entryEnd;
      if(Number.isFinite(blockStart) && Number.isFinite(blockEnd) && blockEnd > blockStart){
        out.flight = Math.round(overlapMinutes(startMs, endMs, blockStart, blockEnd));
      }
    }
  }
  if(deduct.duty){
    const dutyStart = safeHelperCall(helpers.dutyStartMs, activity, out.warnings, 'helperFailed') ?? entryStart;
    const dutyEnd = safeHelperCall(helpers.dutyEndMs, activity, out.warnings, 'helperFailed') ?? entryEnd;
    if(Number.isFinite(dutyStart) && Number.isFinite(dutyEnd) && dutyEnd > dutyStart){
      out.duty = Math.round(overlapMinutes(startMs, endMs, dutyStart, dutyEnd));
    }else if(Number(activity.totalDuty) > 0){
      out.duty = Math.round(Number(activity.totalDuty));
    }
  }
  if(deduct.credit){
    const creditRaw = safeHelperCall(helpers.creditMinutes, activity, out.warnings, 'helperFailed');
    const credit = Number(creditRaw ?? activity.credit ?? 0);
    if(credit > 0) out.credit = Math.round(credit);
  }
  return out;
}

function mergeDeductionMinutes(rows){
  // One core activity contributes one max applicable bucket per minute window:
  // take the strongest single deduction type per activity, then sum activities.
  let total = 0;
  const perActivity = [];
  for(const row of rows){
    const credit = Number(row.creditMinutes ?? row.credit ?? 0) || 0;
    const flight = Number(row.flightMinutes ?? row.flight ?? 0) || 0;
    const duty = Number(row.dutyMinutes ?? row.duty ?? 0) || 0;
    const best = Math.max(credit, flight, duty);
    if(best > 0){
      total += best;
      perActivity.push({...row, deducted: best});
    }else{
      perActivity.push({...row, deducted: 0});
    }
  }
  return {totalMinutes: total, perActivity};
}

function countCalendarDays(startMs, endMs, utcOffsetHours){
  if(!(endMs > startMs)) return 0;
  const first = localParts(startMs, utcOffsetHours).date;
  // Inclusive local start/end dates; end exactly on midnight belongs to previous local day.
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

  const deductRows = (activities || []).map(activity => {
    const parts = activityDeductionMinutes(activity, startMs, endMs, cfg.deduct, {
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
      creditMinutes: parts.credit,
      flightMinutes: parts.flight,
      dutyMinutes: parts.duty
    };
  });
  const merged = cfg.paidBy === 'hours' && cfg.enabled
    ? mergeDeductionMinutes(deductRows)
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
    const manualCredit=cfg.deduct.credit?Math.max(0,Math.round(Number(flags.creditMins)||0)):0;
    deductedMinutes = merged.totalMinutes + manualCredit;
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

  // Time stays visible even when excluded from Payroll (§02 Not Received / Paid in Cash).
  const sendPayableToPayroll = cfg.enabled && !notReceived && !paidInCash;

  return {
    engine: 'layover-lego',
    start,
    end,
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
    // 16.12 quantity field mirrors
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
