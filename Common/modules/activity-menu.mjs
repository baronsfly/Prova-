import {ACTIVITY_MENU,GROUND_DUTY_SUBTYPES,canonicalDutyType} from './activity-types.mjs';
export {ACTIVITY_MENU,GROUND_DUTY_SUBTYPES,DUTY_TYPE_ALIASES,canonicalDutyType,inferGroundDutyType,migrateActivityFields,isAbsenceType} from './activity-types.mjs';

/** SY-04: four Custom Activity Types — identity stable; label/code/color user-owned. Distinct from Custom time groups. */
export const CUSTOM_ACTIVITY_SLOTS=Object.freeze(['Custom1','Custom2','Custom3','Custom4']);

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

const DEFAULT_ACTIVITY_META=Object.freeze({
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

const DEFAULT_GROUND_SUBTYPE_META=Object.freeze({
  'Ground Training':Object.freeze({label:'Ground Training',code:'GRT',color:'#475569'}),
  'Office Duty':Object.freeze({label:'Office Duty',code:'OFC',color:'#334155'}),
  Management:Object.freeze({label:'Management',code:'MGT',color:'#1e293b'}),
  'Other Duty':Object.freeze({label:'Other Duty',code:'OTH',color:'#64748b'})
});

export function activityRule(value){
  const raw=value&&typeof value==='object'?(value.dutyType||value.type||''):value;
  const type=canonicalDutyType(raw,'Flight');
  return {type,...(ACTIVITY_RULES[type]||{editor:'entry',credit:'stored',trip:'duty',totals:'other',rosterEditLocked:true})};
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
  for(const id of CUSTOM_ACTIVITY_SLOTS){
    const src=stored[id]&&typeof stored[id]==='object'?stored[id]:{};
    out[id]={
      id,
      label:String(src.label||id).trim()||id,
      code:String(src.code||'').trim(),
      color:String(src.color||'').trim()
    };
  }
  // Preserve unknown activity-type meta from newer clients (forward-compat).
  for(const [key,value] of Object.entries(stored||{})){
    if(key==='groundSubtypes'||out[key]||!value||typeof value!=='object'||Array.isArray(value))continue;
    if(!('label' in value||'code' in value||'color' in value))continue;
    out[key]={
      id:key,
      label:String(value.label||key).trim()||key,
      code:String(value.code||'').trim(),
      color:String(value.color||'').trim()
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
