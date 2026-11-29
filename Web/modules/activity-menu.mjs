/** NexA 17 activity menu — universal types, old→new mapping, display meta. */

export const ACTIVITY_MENU=Object.freeze([
  'Flight',
  'Simulator',
  'Standby',
  'Positioning',
  'Ground Duty',
  'Day Off',
  'Sick Leave',
  'Annual Leave',
  'Other Leave'
]);

export const GROUND_DUTY_SUBTYPES=Object.freeze([
  'Ground Training',
  'Office Duty',
  'Management',
  'Other Duty'
]);

export const ABSENCE_TYPES=Object.freeze([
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
  'OTHER LEAVE':'Other Leave'
});

export const ACTIVITY_RULES=Object.freeze({
  Flight:Object.freeze({editor:'flight',credit:'flight-schedule',trip:'duty',totals:'flight',rosterEditLocked:false}),
  Simulator:Object.freeze({editor:'entry',credit:'editable-sim',trip:'duty',totals:'simulator',rosterEditLocked:true}),
  Standby:Object.freeze({editor:'entry',credit:'stored',trip:'zero',totals:'other',rosterEditLocked:true}),
  // Positioning keeps former DHP structure (editable credit, trip from credit).
  Positioning:Object.freeze({editor:'entry',credit:'editable',trip:'credit',totals:'other',rosterEditLocked:true}),
  'Ground Duty':Object.freeze({editor:'entry',credit:'editable-ground',trip:'fixed-ground',totals:'other',rosterEditLocked:true}),
  'Sick Leave':Object.freeze({editor:'entry',credit:'zero',trip:'zero',totals:'other',rosterEditLocked:true}),
  'Annual Leave':Object.freeze({editor:'entry',credit:'zero',trip:'zero',totals:'other',rosterEditLocked:true}),
  'Other Leave':Object.freeze({editor:'entry',credit:'zero',trip:'zero',totals:'other',rosterEditLocked:true}),
  'Day Off':Object.freeze({editor:'entry',credit:'zero',trip:'zero',totals:'other',rosterEditLocked:true})
});

export const DEFAULT_ACTIVITY_META=Object.freeze({
  Flight:Object.freeze({label:'Flight',code:'FLT',color:'#2563eb'}),
  Simulator:Object.freeze({label:'Simulator',code:'SIM',color:'#7c3aed'}),
  Standby:Object.freeze({label:'Standby',code:'STBY',color:'#ea580c'}),
  Positioning:Object.freeze({label:'Positioning',code:'POS',color:'#0f766e'}),
  'Ground Duty':Object.freeze({label:'Ground Duty',code:'GND',color:'#475569'}),
  'Day Off':Object.freeze({label:'Day Off',code:'OFF',color:'#16a34a'}),
  'Sick Leave':Object.freeze({label:'Sick Leave',code:'SL',color:'#dc2626'}),
  'Annual Leave':Object.freeze({label:'Annual Leave',code:'AL',color:'#0891b2'}),
  'Other Leave':Object.freeze({label:'Other Leave',code:'OL',color:'#64748b'})
});

export const DEFAULT_GROUND_SUBTYPE_META=Object.freeze({
  'Ground Training':Object.freeze({label:'Ground Training',code:'GRT',color:'#475569'}),
  'Office Duty':Object.freeze({label:'Office Duty',code:'OFC',color:'#334155'}),
  Management:Object.freeze({label:'Management',code:'MGT',color:'#1e293b'}),
  'Other Duty':Object.freeze({label:'Other Duty',code:'OTH',color:'#64748b'})
});

function upperKey(value){
  return String(value??'').trim().toUpperCase().replace(/\s+/g,' ');
}

export function canonicalDutyType(value,fallback='Flight'){
  const raw=String(value??'').trim();
  if(!raw)return fallback;
  return DUTY_TYPE_ALIASES[upperKey(raw)]||raw;
}

export function activityRule(value){
  const raw=value&&typeof value==='object'?(value.dutyType||value.type||''):value;
  const type=canonicalDutyType(raw,'Flight');
  return {type,...(ACTIVITY_RULES[type]||{editor:'entry',credit:'stored',trip:'duty',totals:'other',rosterEditLocked:true})};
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

export function mergeActivityMeta(stored={}){
  const out={};
  for(const type of ACTIVITY_MENU){
    const base=DEFAULT_ACTIVITY_META[type]||{label:type,code:'',color:''};
    const src=stored[type]&&typeof stored[type]==='object'?stored[type]:{};
    out[type]={
      label:String(src.label||base.label||type).trim()||type,
      code:String(src.code||base.code||'').trim(),
      color:String(src.color||base.color||'').trim()
    };
  }
  const ground={};
  const groundSrc=stored.groundSubtypes&&typeof stored.groundSubtypes==='object'?stored.groundSubtypes:{};
  for(const sub of GROUND_DUTY_SUBTYPES){
    const base=DEFAULT_GROUND_SUBTYPE_META[sub];
    const src=groundSrc[sub]&&typeof groundSrc[sub]==='object'?groundSrc[sub]:{};
    ground[sub]={
      label:String(src.label||base.label||sub).trim()||sub,
      code:String(src.code||base.code||'').trim(),
      color:String(src.color||base.color||'').trim()
    };
  }
  out.groundSubtypes=ground;
  return out;
}

export function activityDisplayLabel(type,meta=null){
  const canonical=canonicalDutyType(type,type);
  const table=meta||DEFAULT_ACTIVITY_META;
  return table[canonical]?.label||canonical;
}

export function groundSubtypeDisplayLabel(subtype,meta=null){
  const table=(meta&&meta.groundSubtypes)||DEFAULT_GROUND_SUBTYPE_META;
  return table[subtype]?.label||subtype;
}

/** Old → new mapping table for reports / migration notes. */
export const LEGACY_TYPE_MAP=Object.freeze({
  Flight:'Flight',
  Simulator:'Simulator',
  STBY:'Standby',
  Standby:'Standby',
  HSBY:'Standby',
  DHP:'Positioning',
  DHD:'Positioning',
  'Ground Course':'Ground Duty (Ground Training)',
  'Office Duty':'Ground Duty (Office Duty)',
  Duty:'Ground Duty (Office Duty)',
  'Flight Duty':'Ground Duty (Other Duty)',
  Management:'Ground Duty (Management)',
  'Other Duty':'Ground Duty (Other Duty)',
  'Day OFF':'Day Off',
  'Day Off':'Day Off',
  'Sick Leave':'Sick Leave',
  'Annual Leave':'Annual Leave',
  'Other Leave':'Other Leave'
});
