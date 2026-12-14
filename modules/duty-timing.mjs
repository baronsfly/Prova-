/**
 * Configurable report / checkout offsets for Entry.
 * Flight · Simulator · Ground course · Positioning.
 * Values live in app settings; no company-specific hardcodes in call sites.
 */

const TYPES=Object.freeze(['Flight','Simulator','GroundCourse','Positioning']);

export function emptyDutyTiming(){
  return {
    Flight:{before:0,checkout:0},
    Simulator:{before:0,checkout:0},
    GroundCourse:{before:0,checkout:0},
    Positioning:{before:0,checkout:0}
  };
}

function clampMins(value){
  const n=Math.trunc(Number(value));
  if(!Number.isFinite(n))return 0;
  return Math.max(0,Math.min(24*60,n));
}

function normalizeRow(row){
  const src=row&&typeof row==='object'?row:{};
  const checkout=clampMins(
    src.checkout ?? src.checkoutMins ?? src.releaseAfter ?? src.after ?? src.afterMins
  );
  return {
    before:clampMins(src.before ?? src.reportBefore ?? src.beforeMins),
    checkout
  };
}

export function normalizeDutyTiming(raw){
  const out=emptyDutyTiming();
  const src=raw&&typeof raw==='object'?rowObject(raw):{};
  for(const type of TYPES){
    const key=type==='GroundCourse'?(src.GroundCourse||src['Ground Course']||src.GroundDuty||src['Ground Duty']):src[type];
    out[type]=normalizeRow(key);
  }
  return out;
}

function rowObject(raw){
  return raw&&typeof raw==='object'?raw:{};
}

/** Map Entry dutyType → settings row. Standby / OFF → null. */
export function dutyTimingKey(dutyType){
  const u=String(dutyType||'').trim().toUpperCase();
  if(u==='FLIGHT')return'Flight';
  if(u==='SIMULATOR'||u==='SIM')return'Simulator';
  if(u==='GROUND DUTY'||u==='GROUND COURSE'||u==='GROUND')return'GroundCourse';
  if(u==='POSITIONING'||u==='DHD'||u==='DHP')return'Positioning';
  return null;
}

function dutyTimingFor(dutyType,settings){
  const key=dutyTimingKey(dutyType);
  if(!key)return null;
  const all=normalizeDutyTiming(settings?.dutyTiming||settings);
  return all[key];
}

/** Minutes before schedOut for onDuty. */
export function reportBeforeMins(dutyType,settings){
  const row=dutyTimingFor(dutyType,settings);
  return row?row.before:0;
}

/** Minutes after schedIn for offDuty / checkout. */
export function checkoutAfterMins(dutyType,settings){
  const row=dutyTimingFor(dutyType,settings);
  return row?row.checkout:0;
}
