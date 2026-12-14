/**
 * One Credit assignment. Called only when an entry is written.
 * Readers use the stored entry.credit and do not call this.
 */

const ABSENCE=new Set(['Day Off','Sick Leave','Annual Leave','Other Leave']);
const GROUND=['Ground Training','Office Duty','Management','Other Duty'];

function roleBox(){return {basis:'',fixed:''}}
function dutyBox(){return {basis:'',percent:'',fixed:''}}
function emptyCompanyNight(){
  return {
    enabled:false,
    percent:'',
    from:'',
    to:'',
    applicationRule:'',
    includeReturnSector:false,
    scope:'',
    countries:'',
    airports:'',
    tzRef:'utcOffset',
    utcOffset:0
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
    ground:Object.fromEntries(GROUND.map(name=>[name,dutyBox()]))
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
  if(raw?.companyNight&&typeof raw.companyNight==='object')return mergeBox(base,raw.companyNight);
  const extra=raw?.additional;
  if(!extra||typeof extra!=='object')return base;
  return mergeBox(base,{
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

export function creditHoursSettingsFrom(raw){
  const base=emptyCreditHoursSettings();
  if(!raw||typeof raw!=='object')return base;
  const ground={};
  for(const name of GROUND)ground[name]=mergeBox(base.ground[name],raw.ground?.[name]);
  const companyNight=migrateCompanyNight(raw);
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
    ground
  };
}

function clockMinute(value){
  const match=String(value??'').trim().match(/^(\d{1,2}):(\d{2})$/);
  if(!match)return null;
  const hour=Number(match[1]),minute=Number(match[2]);
  if(!Number.isInteger(hour)||!Number.isInteger(minute)||hour>23||minute>59)return null;
  return hour*60+minute;
}

function departureWindowMinutes(from,until){
  const start=clockMinute(from),end=clockMinute(until);
  if(start==null||end==null)return null;
  if(start===end)return 0;
  if(end>start)return end-start;
  return (1440-start)+end;
}

function inClockWindow(minute,from,until){
  const start=clockMinute(from),end=clockMinute(until);
  if(minute==null||start==null||end==null)return false;
  if(start===end)return minute===start;
  if(start<end)return minute>=start&&minute<=end;
  return minute>=start||minute<=end;
}

function spansClockWindow(startClock,endClock,from,until,timeSpanMins){
  const start=clockMinute(startClock),end=clockMinute(endClock);
  const winStart=clockMinute(from),winEnd=clockMinute(until);
  if(start==null||end==null||winStart==null||winEnd==null)return false;
  if(inClockWindow(start,from,until)||inClockWindow(end,from,until))return true;
  const span=timeSpanMins?.(startClock,endClock);
  if(!Number.isFinite(span)||span<=0)return false;
  let t=start;
  const step=Math.max(1,Math.min(30,Math.trunc(span/24)||15));
  for(let i=0;i<=span;i+=step){
    if(inClockWindow((start+i)%1440,from,until))return true;
  }
  return inClockWindow(end,from,until);
}

export function creditWindowRejection(settings){
  const night=creditHoursSettingsFrom(settings).companyNight;
  if(!night.enabled)return '';
  const rule=String(night.applicationRule||'');
  if(!rule&&!night.from&&!night.to)return '';
  if(!night.from&&!night.to)return '';
  const span=departureWindowMinutes(night.from,night.to);
  if(span==null||span<240)return 'Departure time window must be at least 4 hours.';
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
  if(id==='creditHours'||id==='credit')return'creditHours';
  return id;
}

function companyNightApplies(entry,night,deps,timeSpanMins){
  if(!night.enabled)return false;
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
  if(night.includeReturnSector){
    const home=String(deps.homeBase||'').toUpperCase();
    if(!home||arr!==home)return false;
  }
  const rule=String(night.applicationRule||'');
  if(!rule)return true;
  if(rule==='departureWithin')return inClockWindow(clockMinute(entry?.schedOut||entry?.out),night.from,night.to);
  if(rule==='arrivalWithin')return inClockWindow(clockMinute(entry?.schedIn||entry?.in),night.from,night.to);
  if(rule==='timeWithin'){
    return spansClockWindow(entry?.schedOut||entry?.out,entry?.schedIn||entry?.in,night.from,night.to,timeSpanMins);
  }
  return true;
}

function timeBasis(entry,basis,timeSpanMins){
  const id=normalizeFlightBasis(basis);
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
  return null;
}

function dutyBasis(entry,box,timeSpanMins){
  const basis=String(box?.basis||'');
  if(!basis)return {action:'keep'};
  if(basis==='fixed'){
    const fixed=fixedMinutes(box.fixed);
    return fixed==null?{action:'set',minutes:null}:{action:'set',minutes:fixed};
  }
  const duration=clockSpan(entry?.onDuty,entry?.offDuty,timeSpanMins);
  if(duration==null)return {action:'set',minutes:null};
  if(basis==='duration')return {action:'set',minutes:wholeMinutes(duration)};
  if(basis==='percentage'){
    const percent=Number(box.percent);
    if(!Number.isFinite(percent))return {action:'set',minutes:null};
    return {action:'set',minutes:wholeMinutes(duration*percent/100)};
  }
  return {action:'keep'};
}

function simulatorRole(entry,box,timeSpanMins){
  const basis=String(box?.basis||'');
  if(!basis)return null;
  if(basis==='fixed')return fixedMinutes(box.fixed);
  if(basis==='scheduled')return clockSpan(entry?.schedOut,entry?.schedIn,timeSpanMins);
  if(basis==='actual'){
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
    const base=timeBasis(entry,basis,timeSpanMins);
    if(base==null)return setMinutes(null);
    const rounded=applyRounding(base,cfg.flight);
    if(rounded==null)return setMinutes(null);
    const night=cfg.companyNight;
    const finalValue=companyNightApplies(entry,night,deps,timeSpanMins)?rounded*(1+Number(night.percent)/100):rounded;
    return setMinutes(finalValue);
  }
  if(type==='Positioning'){
    const basis=normalizeFlightBasis(cfg.positioning.basis)||String(cfg.positioning.basis||'');
    if(!basis)return {action:'keep'};
    if(basis==='fixed')return setMinutes(fixedMinutes(cfg.positioning.fixed));
    const base=timeBasis(entry,basis,timeSpanMins);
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
    return setMinutes(simulatorRole(entry,box,timeSpanMins));
  }
  if(type==='Standby'){
    const kind=standbyKindFromEntry(entry);
    if(!kind)return {action:'keep'};
    return dutyBasis(entry,cfg.standby[kind]||dutyBox(),timeSpanMins);
  }
  if(type==='Ground Duty'){
    const subtype=deps.groundSubtype?.(entry)||'Ground Training';
    return dutyBasis(entry,cfg.ground[subtype]||dutyBox(),timeSpanMins);
  }
  return {action:'keep'};
}
