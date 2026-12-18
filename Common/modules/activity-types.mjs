/** DB-02: nine fixed types + four Custom slots = 13. Custom ids are stable (Custom1–4). */
export const CUSTOM_ACTIVITY_SLOTS=Object.freeze(['Custom1','Custom2','Custom3','Custom4']);

export const ACTIVITY_MENU=Object.freeze([
  'Flight',
  'Simulator',
  'Standby',
  'Positioning',
  'Ground Duty',
  'Day Off',
  'Sick Leave',
  'Annual Leave',
  'Other Leave',
  ...CUSTOM_ACTIVITY_SLOTS
]);

export const GROUND_DUTY_SUBTYPES=Object.freeze([
  'Ground Training',
  'Office Duty',
  'Management',
  'Other Duty'
]);

const ABSENCE_TYPES=Object.freeze([
  'Day Off',
  'Sick Leave',
  'Annual Leave',
  'Other Leave'
]);

/** Canonical aliases: every legacy stored value maps to a menu type. */
export const DUTY_TYPE_ALIASES=Object.freeze({
  'FLIGHT':'Flight',
  'SIM':'Simulator',
  'SIMULATOR':'Simulator',
  'RT':'Simulator',
  'STBY':'Standby',
  'STANDBY':'Standby',
  'HSBY':'Standby',
  'DHD':'Positioning',
  'DHP':'Positioning',
  'POSITIONING':'Positioning',
  'DEADHEAD':'Positioning',
  'GROUND COURSE':'Ground Duty',
  'GROUND TRAINING':'Ground Duty',
  'GROUND TRAINING/COURSE':'Ground Duty',
  'GRT':'Ground Duty',
  'GROUND DUTY':'Ground Duty',
  'OFFICE DUTY':'Ground Duty',
  'OTHER DUTY':'Ground Duty',
  'MANAGEMENT':'Ground Duty',
  'FLIGHT DUTY':'Ground Duty',
  'DUTY':'Ground Duty',
  'DAY OFF':'Day Off',
  'DAYOFF':'Day Off',
  'OFF':'Day Off',
  'SICK LEAVE':'Sick Leave',
  'ANNUAL LEAVE':'Annual Leave',
  'OTHER LEAVE':'Other Leave',
  'CUSTOM1':'Custom1',
  'CUSTOM 1':'Custom1',
  'CUSTOM2':'Custom2',
  'CUSTOM 2':'Custom2',
  'CUSTOM3':'Custom3',
  'CUSTOM 3':'Custom3',
  'CUSTOM4':'Custom4',
  'CUSTOM 4':'Custom4'
});

function upperKey(value){
  return String(value??'').trim().toUpperCase().replace(/\s+/g,' ');
}

export function isCustomActivityType(value){
  return CUSTOM_ACTIVITY_SLOTS.includes(String(value??'').trim());
}

export function canonicalDutyType(value,fallback='Flight'){
  const raw=String(value??'').trim();
  if(!raw)return fallback;
  if(isCustomActivityType(raw))return raw;
  return DUTY_TYPE_ALIASES[upperKey(raw)]||raw;
}

/** Infer Ground Duty subtype from legacy type / course markers without dropping data. */
export function inferGroundDutyType(row={}){
  const explicit=String(row.groundDutyType||'').trim();
  if(GROUND_DUTY_SUBTYPES.includes(explicit))return explicit;
  const raw=upperKey(row.dutyType||row.type||'');
  if(raw==='OFFICE DUTY'||raw==='DUTY')return'Office Duty';
  if(raw==='MANAGEMENT')return'Management';
  if(raw==='OTHER DUTY'||raw==='FLIGHT DUTY')return'Other Duty';
  if(raw==='GROUND COURSE'||raw==='GROUND TRAINING'||raw==='GROUND TRAINING/COURSE'||raw==='GRT'||raw==='GROUND DUTY'){
    const course=upperKey(row.courseType||'');
    const trainer=upperKey(row.trainerType||row.aerolineTrainerType||'');
    if(course==='SOD'||trainer==='SOD')return'Office Duty';
    return'Ground Training';
  }
  const course=upperKey(row.courseType||'');
  if(course==='SOD')return'Office Duty';
  if(GROUND_DUTY_SUBTYPES.includes(String(row.courseType||'').trim()))return String(row.courseType).trim();
  return'Ground Training';
}

/**
 * Map a stored activity to menu fields. Does not delete legacy fields.
 * Returns patch: {dutyType, groundDutyType?} — callers merge onto the row.
 */
export function migrateActivityFields(row={}){
  const rawType=row.dutyType||row.type||'';
  const dutyType=canonicalDutyType(rawType,'Flight');
  if(dutyType!=='Ground Duty')return {dutyType};
  return {dutyType,groundDutyType:inferGroundDutyType(row)};
}

export function isAbsenceType(value){
  return ABSENCE_TYPES.includes(canonicalDutyType(value,''));
}
