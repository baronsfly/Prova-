/**
 * MC-01 Fase 3 — Credit Hours / Credit Rules / Company Night assignment.
 * Called only on Entry write (or explicit Copy). Readers use stored values.
 * Settings alone never mass-rewrite Entries.
 * Prefer official §3 fundamentals via deps.fundamentalMins when provided.
 */

const ABSENCE=new Set(['Day Off','Sick Leave','Annual Leave','Other Leave']);
const GROUND=['Ground Training','Office Duty','Management','Other Duty'];
export const CREDIT_COMPONENT_UNITS=Object.freeze([
  'creditHours','distance','sectors','duties','days','points','custom'
]);
export const LAYOVER_DEDUCTION_BASES=Object.freeze([
  'dutyDuration','scheduledBlock','actualBlock','airTime'
]);

function roleBox(){return {basis:'',fixed:''}}
function dutyBox(){return {basis:'',percent:'',fixed:''}}
function emptyCompanyNightWindow(){
  return {
    enabled:false,
    name:'',
    percent:'',
    from:'',
    to:'',
    applicationRule:'',
    includeReturnSector:false,
    premiumScope:'individualSector',
    returnBase:'sameBase',
    returnType:'directReturn',
    scope:'',
    countries:'',
    airports:'',
    tzRef:'utcOffset',
    utcOffset:0
  };
}
function emptyCompanyNight(){
  return {
    ...emptyCompanyNightWindow(),
    windows:[]
  };
}

function emptyCreditHoursSettings(){
  return {
    flight:{basis:'',rounding:false,direction:'',minutes:''},
    companyNight:emptyCompanyNight(),
    additional:{enabled:false,percent:'',scope:'',countries:'',airports:'',timeRestriction:false,from:'',until:''},
    simulator:{pilot:roleBox(),instructor:roleBox(),examiner:roleBox()},
    positioning:{basis:'',rounding:false,direction:'',minutes:'',fixed:''},
    standby:{home:dutyBox(),airport:dutyBox()},
    ground:Object.fromEntries(GROUND.map(name=>[name,dutyBox()])),
    /** §9 multi-credit rules (independent components). */
    creditRules:[]
  };
}

function mergeBox(base,raw){
  const out={...base};
  if(!raw||typeof raw!=='object')return out;
  for(const key of Object.keys(base))if(Object.prototype.hasOwnProperty.call(raw,key))out[key]=raw[key];
  return out;
}

function migrateCompanyNight(raw){
  const base=emptyCompanyNight();
  if(raw?.companyNight&&typeof raw.companyNight==='object'){
    const night=mergeBox(base,raw.companyNight);
    const windows=Array.isArray(raw.companyNight.windows)
      ?raw.companyNight.windows.map(w=>mergeBox(emptyCompanyNightWindow(),w))
      :[];
    if(!windows.length&&(night.enabled||night.from||night.to||night.percent!=='')){
      windows.push(mergeBox(emptyCompanyNightWindow(),{
        enabled:night.enabled,
        percent:night.percent,
        from:night.from,
        to:night.to,
        applicationRule:night.applicationRule,
        includeReturnSector:night.includeReturnSector,
        premiumScope:night.premiumScope,
        returnBase:night.returnBase,
        returnType:night.returnType,
        scope:night.scope,
        countries:night.countries,
        airports:night.airports,
        tzRef:night.tzRef,
        utcOffset:night.utcOffset,
        name:night.name||''
      }));
    }
    night.windows=windows;
    return night;
  }
  const extra=raw?.additional;
  if(!extra||typeof extra!=='object')return base;
  const migrated=mergeBox(base,{
    enabled:!!extra.enabled,
    percent:extra.percent,
    from:extra.from,
    to:extra.until||extra.to,
    applicationRule:extra.timeRestriction?'departureWithin':'',
    includeReturnSector:false,
    scope:extra.scope,
    countries:extra.countries,
    airports:extra.airports,
    tzRef:'utcOffset',
    utcOffset:0
  });
  if(migrated.enabled||migrated.from||migrated.to){
    migrated.windows=[mergeBox(emptyCompanyNightWindow(),migrated)];
  }
  return migrated;
}

function migrateStandby(raw){
  const home=dutyBox(),airport=dutyBox();
  if(raw?.standby?.home||raw?.standby?.airport){
    return {
      home:mergeBox(home,raw.standby.home),
      airport:mergeBox(airport,raw.standby.airport)
    };
  }
  const legacy=mergeBox(dutyBox(),raw?.standby);
  if(legacy.basis)return {home:{...legacy},airport:{...legacy}};
  return {home,airport};
}

function normalizeCreditRule(raw){
  if(!raw||typeof raw!=='object')return null;
  const unit=CREDIT_COMPONENT_UNITS.includes(raw.unit)?raw.unit:(raw.creditUnit||'creditHours');
  return {
    id:String(raw.id||''),
    enabled:raw.enabled!==false,
    activity:String(raw.activity||''),
    unit,
    customName:String(raw.customName||raw.name||''),
    customUnit:String(raw.customUnit||''),
    basis:String(raw.basis||raw.calculationBasis||''),
    fixed:raw.fixed??raw.fixedValue??'',
    percent:raw.percent??raw.percentage??'',
    rounding:!!raw.rounding,
    direction:String(raw.direction||''),
    minutes:raw.minutes??'',
    manualOverride:raw.manualOverride!==false
  };
}

export function creditHoursSettingsFrom(raw){
  const base=emptyCreditHoursSettings();
  if(!raw||typeof raw!=='object')return base;
  const ground={};
  for(const name of GROUND)ground[name]=mergeBox(base.ground[name],raw.ground?.[name]);
  const companyNight=migrateCompanyNight(raw);
  const creditRules=Array.isArray(raw.creditRules)
    ?raw.creditRules.map(normalizeCreditRule).filter(Boolean)
    :[];
  return {
    flight:mergeBox(base.flight,raw.flight),
    companyNight,
    additional:mergeBox(base.additional,raw.additional),
    simulator:{
      pilot:mergeBox(base.simulator.pilot,raw.simulator?.pilot),
      instructor:mergeBox(base.simulator.instructor,raw.simulator?.instructor),
      examiner:mergeBox(base.simulator.examiner,raw.simulator?.examiner)
    },
    positioning:mergeBox(base.positioning,raw.positioning),
    standby:migrateStandby(raw),
    ground,
    creditRules
  };
}

function clockMinute(value){
  const match=String(value??'').trim().match(/^(\d{1,2}):(\d{2})$/);
  if(!match)return null;
  const hour=Number(match[1]),minute=Number(match[2]);
  if(!Number.isInteger(hour)||!Number.isInteger(minute)||hour>23||minute>59)return null;
  return hour*60+minute;
}

/** Inclusive start, exclusive end (§10 Confini). Span length for ≥4h check. */
function departureWindowMinutes(from,until){
  const start=clockMinute(from),end=clockMinute(until);
  if(start==null||end==null)return null;
  if(start===end)return 0;
  if(end>start)return end-start;
  return (1440-start)+end;
}

/** Start inclusive, end exclusive (§10). */
function inClockWindow(minute,from,until){
  const start=clockMinute(from),end=clockMinute(until);
  if(minute==null||start==null||end==null)return false;
  if(start===end)return false;
  if(start<end)return minute>=start&&minute<end;
  return minute>=start||minute<end;
}

function spansClockWindow(startClock,endClock,from,until,timeSpanMins){
  const start=clockMinute(startClock),end=clockMinute(endClock);
  if(start==null||end==null)return false;
  if(inClockWindow(start,from,until)||inClockWindow(end,from,until))return true;
  const span=timeSpanMins?.(startClock,endClock);
  if(!Number.isFinite(span)||span<=0)return false;
  const step=Math.max(1,Math.min(30,Math.trunc(span/24)||15));
  for(let i=0;i<=span;i+=step){
    if(inClockWindow((start+i)%1440,from,until))return true;
  }
  return false;
}

/** Active Company Night windows (multi-window + legacy single). */
export function companyNightWindows(settings){
  const cfg=creditHoursSettingsFrom(settings);
  const night=cfg.companyNight||emptyCompanyNight();
  const list=Array.isArray(night.windows)&&night.windows.length
    ?night.windows
    :[(night.enabled||night.from||night.to)?night:null].filter(Boolean);
  return list.filter(w=>w&&(w.enabled||w.from||w.to||w.percent!==''));
}

export function creditWindowRejection(settings){
  const windows=companyNightWindows(settings);
  for(const night of windows){
    if(!night.enabled&&!night.from&&!night.to)continue;
    if(!night.enabled)continue;
    const rule=String(night.applicationRule||'');
    if(!rule&&!night.from&&!night.to)continue;
    if(!night.from&&!night.to)continue;
    const span=departureWindowMinutes(night.from,night.to);
    if(span==null||span<240)return 'Departure time window must be at least 4 hours.';
  }
  return '';
}

function wholeMinutes(value){
  if(!Number.isFinite(value))return null;
  return Math.round(value);
}

function fixedMinutes(value){
  if(value==null||String(value).trim()==='')return null;
  if(typeof value==='number'&&Number.isFinite(value)&&value>=0)return Math.round(value);
  return clockMinute(value);
}

function clockSpan(start,end,timeSpanMins){
  if(!start||!end)return null;
  const span=timeSpanMins(start,end);
  return Number.isFinite(span)?span:null;
}

function applyRounding(base,box){
  if(!box?.rounding)return base;
  const step=Number(box.minutes);
  if(!Number.isInteger(step)||step<=0)return null;
  if(box.direction!=='up'&&box.direction!=='down')return null;
  if(base%step===0)return base;
  return box.direction==='up'?Math.ceil(base/step)*step:Math.floor(base/step)*step;
}

function listCodes(value){
  return String(value||'').split(/[,;\s]+/).map(item=>item.trim().toUpperCase()).filter(Boolean);
}

function normalizeFlightBasis(basis){
  const id=String(basis||'');
  if(id==='scheduledTime'||id==='scheduledBlock')return'scheduledBlock';
  if(id==='blockTime'||id==='actualBlock')return'actualBlock';
  if(id==='airTime')return'airTime';
  if(id==='dutyDuration'||id==='totalDuty')return'dutyDuration';
  if(id==='creditHours'||id==='credit')return'creditHours';
  return id;
}

function companyNightWindowApplies(entry,night,deps,timeSpanMins){
  if(!night||night.enabled===false)return false;
  const percent=Number(night.percent);
  if(!Number.isFinite(percent))return false;
  const scope=String(night.scope||'');
  const dep=String(entry?.dep||'').toUpperCase();
  const arr=String(entry?.arr||'').toUpperCase();
  if(scope==='countries'){
    const country=String(deps.airportCountry?.(dep)||'').toUpperCase();
    if(!country||!listCodes(night.countries).includes(country))return false;
  }else if(scope==='airports'){
    if(!dep||!listCodes(night.airports).includes(dep))return false;
  }else if(scope&&scope!=='all')return false;
  if(night.includeReturnSector||night.premiumScope==='includeReturnSector'){
    const home=String(deps.homeBase||'').toUpperCase();
    if(!home||arr!==home)return false;
  }
  const rule=String(night.applicationRule||'');
  if(!rule)return true;
  if(rule==='departureWithin')return inClockWindow(clockMinute(entry?.schedOut||entry?.out),night.from,night.to);
  if(rule==='arrivalWithin')return inClockWindow(clockMinute(entry?.schedIn||entry?.in),night.from,night.to);
  if(rule==='timeWithin'||rule==='anyOverlap'){
    return spansClockWindow(entry?.schedOut||entry?.out,entry?.schedIn||entry?.in,night.from,night.to,timeSpanMins);
  }
  return true;
}

/** Highest Only among applicable Company Night windows (§10). */
function companyNightPremiumPercent(entry,settings,deps,timeSpanMins){
  let best=null;
  for(const night of companyNightWindows(settings)){
    if(!companyNightWindowApplies(entry,night,deps,timeSpanMins))continue;
    const percent=Number(night.percent);
    if(!Number.isFinite(percent))continue;
    if(best==null||percent>best)best=percent;
  }
  return best;
}

/**
 * Official basis minutes: prefer engine fundamentals (empty≠zero → null when absent).
 */
function timeBasis(entry,basis,deps){
  const id=normalizeFlightBasis(basis);
  const fundamental=deps.fundamentalMins;
  if(typeof fundamental==='function'){
    if(id==='scheduledBlock'){
      const v=fundamental(entry,'schedBlock');
      return v==null||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
    }
    if(id==='actualBlock'){
      const v=fundamental(entry,'block');
      return v==null||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
    }
    if(id==='airTime'){
      const v=fundamental(entry,'airTime');
      return v==null||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
    }
    if(id==='dutyDuration'){
      const v=fundamental(entry,'dutyDuration');
      return v==null||v===''?null:(Number.isFinite(Number(v))?Number(v):null);
    }
  }
  const timeSpanMins=deps.timeSpanMins||(()=>null);
  if(id==='scheduledBlock')return clockSpan(entry?.schedOut,entry?.schedIn,timeSpanMins);
  if(id==='actualBlock'){
    const flown=clockSpan(entry?.out,entry?.in,timeSpanMins);
    if(flown!=null)return flown;
    if(entry&&Object.prototype.hasOwnProperty.call(entry,'block')&&entry.block!=null&&entry.block!==''){
      const stored=Number(entry.block);
      return Number.isFinite(stored)&&stored>=0?stored:null;
    }
    return null;
  }
  if(id==='airTime')return clockSpan(entry?.off,entry?.on,timeSpanMins);
  if(id==='dutyDuration')return clockSpan(entry?.onDuty,entry?.offDuty,timeSpanMins);
  return null;
}

function dutyBasis(entry,box,deps){
  const basis=String(box?.basis||'');
  if(!basis)return {action:'keep'};
  if(basis==='fixed'){
    const fixed=fixedMinutes(box.fixed);
    return fixed==null?{action:'set',minutes:null}:{action:'set',minutes:fixed};
  }
  const duration=timeBasis(entry,'dutyDuration',deps);
  if(duration==null)return {action:'set',minutes:null};
  if(basis==='duration')return {action:'set',minutes:wholeMinutes(duration)};
  if(basis==='percentage'){
    const percent=Number(box.percent);
    if(!Number.isFinite(percent))return {action:'set',minutes:null};
    return {action:'set',minutes:wholeMinutes(duration*percent/100)};
  }
  return {action:'keep'};
}

function simulatorRole(entry,box,deps){
  const basis=String(box?.basis||'');
  if(!basis)return null;
  if(basis==='fixed')return fixedMinutes(box.fixed);
  if(basis==='scheduled')return timeBasis(entry,'scheduledBlock',deps);
  if(basis==='actual'){
    if(typeof deps.fundamentalMins==='function'){
      const v=deps.fundamentalMins(entry,'simulatorTime');
      if(v==null||v==='')return null;
      return Number.isFinite(Number(v))?Number(v):null;
    }
    if(!entry||!Object.prototype.hasOwnProperty.call(entry,'simulatorTime')||entry.simulatorTime==null||entry.simulatorTime==='')return null;
    const stored=typeof entry.simulatorTime==='number'?entry.simulatorTime:clockMinute(entry.simulatorTime);
    return stored==null?null:stored;
  }
  return null;
}

function setMinutes(minutes){
  return {action:'set',minutes:minutes==null?null:wholeMinutes(minutes)};
}

export function standbyKindFromEntry(entry){
  const remarks=String(entry?.remarks||'').toUpperCase();
  if(/\bHSBY\b/.test(remarks)||remarks.includes('HOME STANDBY'))return'home';
  if(/\bAIRPORT STANDBY\b/.test(remarks))return'airport';
  if(/\bSTBY\b/.test(remarks))return'airport';
  return '';
}

/** True when Credit Hours Settings has a calculation basis for this activity (not Morocco-only). */
export function hasConfiguredCreditBasis(entry,settings,deps={}){
  const cfg=creditHoursSettingsFrom(settings);
  const type=deps.canonicalDutyType?.(entry?.dutyType||'')||entry?.dutyType||'';
  if(ABSENCE.has(type))return false;
  if(type==='Flight')return !!normalizeFlightBasis(cfg.flight.basis)&&normalizeFlightBasis(cfg.flight.basis)!=='creditHours';
  if(type==='Positioning')return !!String(cfg.positioning.basis||'');
  if(type==='Simulator'){
    const box=entry?.simExaminer===true?cfg.simulator.examiner:entry?.simInstructor===true?cfg.simulator.instructor:cfg.simulator.pilot;
    return !!String(box?.basis||'')||(entry?.simInstructor===true&&entry?.simExaminer===true);
  }
  if(type==='Standby'){
    const kind=standbyKindFromEntry(entry);
    return !!(kind&&String(cfg.standby[kind]?.basis||''));
  }
  if(type==='Ground Duty'){
    const subtype=deps.groundSubtype?.(entry)||'Ground Training';
    return !!String(cfg.ground[subtype]?.basis||'');
  }
  return false;
}

export function assignActivityCredit(entry,settings,deps={}){
  const cfg=creditHoursSettingsFrom(settings);
  const type=deps.canonicalDutyType?.(entry?.dutyType||'')||entry?.dutyType||'';
  const timeSpanMins=deps.timeSpanMins||(()=>null);
  if(ABSENCE.has(type))return {action:'keep'};
  if(type==='Flight'){
    const rejection=creditWindowRejection(cfg);
    if(rejection)return {action:'reject',message:rejection};
    const basis=normalizeFlightBasis(cfg.flight.basis);
    if(!basis)return {action:'keep'};
    if(basis==='creditHours')return {action:'keep'};
    const base=timeBasis(entry,basis,deps);
    if(base==null)return setMinutes(null);
    const rounded=applyRounding(base,cfg.flight);
    if(rounded==null)return setMinutes(null);
    const premium=companyNightPremiumPercent(entry,cfg,deps,timeSpanMins);
    const finalValue=premium==null?rounded:rounded*(1+premium/100);
    return setMinutes(finalValue);
  }
  if(type==='Positioning'){
    const basis=normalizeFlightBasis(cfg.positioning.basis)||String(cfg.positioning.basis||'');
    if(!basis)return {action:'keep'};
    if(basis==='fixed')return setMinutes(fixedMinutes(cfg.positioning.fixed));
    const base=timeBasis(entry,basis,deps);
    if(base==null)return setMinutes(null);
    return setMinutes(applyRounding(base,cfg.positioning));
  }
  if(type==='Simulator'){
    const roles=cfg.simulator;
    if(entry?.simInstructor===true&&entry?.simExaminer===true){
      const instructor=String(roles.instructor.basis)==='fixed'?fixedMinutes(roles.instructor.fixed):null;
      const examiner=String(roles.examiner.basis)==='fixed'?fixedMinutes(roles.examiner.fixed):null;
      if(instructor==null||examiner==null)return setMinutes(null);
      return setMinutes(instructor+examiner);
    }
    const box=entry?.simExaminer===true?roles.examiner:entry?.simInstructor===true?roles.instructor:roles.pilot;
    if(!String(box.basis||''))return {action:'keep'};
    return setMinutes(simulatorRole(entry,box,deps));
  }
  if(type==='Standby'){
    const kind=standbyKindFromEntry(entry);
    if(!kind)return {action:'keep'};
    return dutyBasis(entry,cfg.standby[kind]||dutyBox(),deps);
  }
  if(type==='Ground Duty'){
    const subtype=deps.groundSubtype?.(entry)||'Ground Training';
    return dutyBasis(entry,cfg.ground[subtype]||dutyBox(),deps);
  }
  return {action:'keep'};
}

/**
 * §9 multi-credit: evaluate independent components for one Entry.
 * Missing bases stay null (empty≠zero). Does not rewrite Entry by itself.
 */
export function evaluateCreditComponents(entry,settings,deps={}){
  const cfg=creditHoursSettingsFrom(settings);
  const type=deps.canonicalDutyType?.(entry?.dutyType||'')||entry?.dutyType||'';
  const components=[];
  const hoursDecision=assignActivityCredit(entry,cfg,deps);
  if(hoursDecision.action==='set'){
    components.push({
      unit:'creditHours',
      enabled:true,
      value:hoursDecision.minutes,
      source:'creditHoursSettings'
    });
  }else if(hoursDecision.action==='reject'){
    return {action:'reject',message:hoursDecision.message,components:[]};
  }
  for(const rule of cfg.creditRules||[]){
    if(!rule.enabled)continue;
    if(rule.activity&&rule.activity!==type&&rule.activity!=='*')continue;
    if(rule.unit==='creditHours')continue; // primary path above
    let value=null;
    const basis=normalizeFlightBasis(rule.basis)||String(rule.basis||'');
    if(basis==='fixed'||basis==='fixedValue'){
      if(rule.unit==='creditHours')value=fixedMinutes(rule.fixed);
      else{
        const n=Number(rule.fixed);
        value=Number.isFinite(n)?n:null;
      }
    }else if(basis==='percentage'){
      const base=timeBasis(entry,rule.basis==='percentage'?'scheduledBlock':basis,deps);
      const percent=Number(rule.percent);
      if(base!=null&&Number.isFinite(percent))value=wholeMinutes(base*percent/100);
    }else if(basis==='count'||basis==='perSector'||basis==='sector'){
      value=1;
    }else if(basis==='perDuty'||basis==='duty'){
      value=1;
    }else if(basis==='perDay'||basis==='day'){
      value=1;
    }else if(basis){
      const base=timeBasis(entry,basis,deps);
      if(base!=null){
        const rounded=applyRounding(base,rule);
        value=rounded;
      }
    }
    components.push({
      id:rule.id,
      unit:rule.unit,
      customName:rule.customName,
      customUnit:rule.customUnit,
      enabled:true,
      value,
      source:'creditRule'
    });
  }
  return {action:'ok',components};
}
